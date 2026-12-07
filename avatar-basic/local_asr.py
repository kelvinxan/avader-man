"""Offline whisper.cpp CLI adapter. No microphone recordings are retained."""
import io
import json
from pathlib import Path
import re
import subprocess
import tempfile
import threading
import time
import wave

MAX_BYTES = 16000 * 2 * 30 + 4096


def validate_wav(data):
    if not data or len(data) > MAX_BYTES:
        raise ValueError('录音为空或超过 30 秒限制')
    try:
        with wave.open(io.BytesIO(data)) as stream:
            if (stream.getnchannels(), stream.getsampwidth(), stream.getframerate(), stream.getcomptype()) != (1, 2, 16000, 'NONE'):
                raise ValueError('录音需要 16 kHz、单声道、16-bit PCM WAV')
            frames = stream.getnframes()
            if not 3200 <= frames <= 480000:
                raise ValueError('请录制 0.2–30 秒的提问')
            samples = stream.readframes(frames)
            if len(samples) != frames * 2:
                raise ValueError('录音数据不完整')
            if not any(samples):
                raise ValueError('未检测到声音，请检查麦克风')
            return frames / 16000
    except (wave.Error, EOFError) as error:
        raise ValueError('无效 WAV 录音') from error


class Recognizer:
    def __init__(self, root):
        self.root = Path(root)
        self.exe = self.root / 'vendor/whisper-cpp/x64/whisper-cli.exe'
        self.model = self.root / 'vendor/asr/ggml-tiny.en-q5_1.bin'
        self.lock = threading.Lock()
        self.guard = threading.Lock()
        self.active = {}
        self.cancelled = {}
        self.processes = {}
        self.closed = False

    def close(self):
        with self.guard:
            self.closed = True
            for event in self.active.values():
                event.set()
            processes = list(self.processes.values())
        for process in processes:
            if process.poll() is None:
                try:
                    process.kill()
                    process.wait(timeout=2)
                except (OSError, subprocess.TimeoutExpired):
                    pass

    def status(self):
        return dict(available=self.exe.is_file() and self.model.is_file(), engine='whisper.cpp',
                    model=self.model.name, language='en', mode='cpu-cli-prototype',
                    notice='技术样机每次识别加载模型；低配性能和真实口音尚待验收。')

    def cancel(self, request_id):
        if not isinstance(request_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{8,80}', request_id):
            raise ValueError('无效识别请求编号')
        with self.guard:
            self.cancelled = {key: at for key, at in self.cancelled.items() if time.monotonic() - at < 120}
            if len(self.cancelled) >= 128:
                self.cancelled.pop(next(iter(self.cancelled)))
            self.cancelled[request_id] = time.monotonic()
            event = self.active.get(request_id)
            if event:
                event.set()

    def transcribe(self, data, request_id):
        validate_wav(data)
        if not isinstance(request_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{8,80}', request_id):
            raise ValueError('无效识别请求编号')
        if not self.status()['available']:
            raise RuntimeError('本地识别模型尚未准备，请恢复 4.0 资源后重试；可先使用文字提问')
        if not self.lock.acquire(blocking=False):
            raise RuntimeError('识别器正忙，请等待或取消当前提问')
        event = threading.Event()
        with self.guard:
            self.active[request_id] = event
            if request_id in self.cancelled or self.closed:
                event.set()
        try:
            if event.is_set():
                raise RuntimeError('提问已取消')
            with tempfile.TemporaryDirectory(prefix='natural-tts-question-') as folder:
                folder = Path(folder)
                wav, output = folder / 'question.wav', folder / 'transcript'
                wav.write_bytes(data)
                command = [str(self.exe), '-m', str(self.model), '-f', str(wav), '-l', 'en',
                           '-t', '4', '-oj', '-of', str(output), '-nt', '-np', '-ng']
                started = time.monotonic()
                with self.guard:
                    if event.is_set():
                        raise RuntimeError('提问已取消')
                    process = subprocess.Popen(command, cwd=folder, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                               creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
                    self.processes[request_id] = process
                with process:
                    try:
                        while process.poll() is None:
                            if event.wait(.05):
                                raise RuntimeError('提问已取消')
                            if time.monotonic() - started > 60:
                                raise RuntimeError('本地识别超时，请缩短录音或使用文字提问')
                    finally:
                        if process.poll() is None:
                            process.kill()
                            process.wait()
                    if event.is_set():
                        raise RuntimeError('提问已取消')
                    if process.returncode:
                        raise RuntimeError('本地识别失败，请检查 CPU 兼容性和模型资源')
                result = json.loads(output.with_suffix('.json').read_text(encoding='utf-8'))
                text = ' '.join(item['text'].strip() for item in result['transcription']).strip()
                text = re.sub(r'\[[^\]]*\]', '', text).strip()
                if not text or len(text) > 500:
                    raise ValueError('未能识别出有效提问，请重录或改用文字')
                return dict(text=text, request_id=request_id, elapsed=round(time.monotonic() - started, 3),
                            **self.status())
        finally:
            with self.guard:
                self.active.pop(request_id, None)
                self.processes.pop(request_id, None)
            self.lock.release()
