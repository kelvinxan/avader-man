"""Windows CPU TTS demo. Python standard library only; bind to loopback."""
import argparse
import atexit
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import threading
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, parse_qs
import wave
import zipfile
import chapters
import management
import article_qa
import local_asr
import characters
import speech_rules

ROOT = Path(__file__).resolve().parent
DATA = ROOT / 'data'
AUDIO = DATA / 'audio'
MEDIA = DATA / 'media'
LOCK = threading.Lock()
VOICES = []
ASR = local_asr.Recognizer(ROOT)
atexit.register(ASR.close)
ID = re.compile(r'^[a-f0-9]{64}$')


def powershell(*args):
    result = subprocess.run(
        ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
         '-File', str(ROOT / 'speech.ps1'), *args],
        capture_output=True, timeout=180, creationflags=subprocess.CREATE_NO_WINDOW)
    if result.returncode:
        raise RuntimeError('Windows 语音生成失败，请检查音色或缩短文本。')
    return result.stdout.decode('utf-8-sig').strip()


def read_record(key):
    if not ID.fullmatch(key):
        raise ValueError('无效音频编号')
    meta = AUDIO / (key + '.json')
    if not meta.exists() or not (AUDIO / (key + '.wav')).exists():
        return None
    try:
        record = json.loads(meta.read_text(encoding='utf-8'))
        required = ('id', 'text', 'voice', 'rate', 'duration', 'created_at', 'audio_url')
        if not isinstance(record, dict) or not all(k in record for k in required) or record['id'] != key:
            return None
        with wave.open(str(AUDIO / (key + '.wav'))) as stream:
            if stream.getnframes() <= 0:
                return None
    except (ValueError, OSError, EOFError, wave.Error):
        return None
    record['file_path'] = str(AUDIO / (key + '.wav'))
    return record


def generate(payload):
    text = payload.get('text')
    if not isinstance(text, str) or not text.strip() or len(text) > 3000:
        raise ValueError('请输入 1–3000 字符的文本')
    text = text.strip()
    voice = payload.get('voice', VOICES[0]['name'])
    if voice not in [v['name'] for v in VOICES]:
        raise ValueError('请选择已安装的音色')
    speech_rules.validate_voice_text(text, voice)
    rate = payload.get('rate', 0)
    if type(rate) is not int or not -5 <= rate <= 5:
        raise ValueError('语速必须是 -5 到 5 的整数')
    config = dict(text=text, voice=voice, rate=rate, engine='windows-sapi-v1')
    key = hashlib.sha256(json.dumps(config, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    with LOCK:
        record = read_record(key)
        if record:
            return dict(record, cached=True)
        output = AUDIO / (key + '.wav')
        # Request data is a JSON file, never interpolated into a shell command.
        with tempfile.TemporaryDirectory(prefix='avatar-tts-') as temp:
            request = Path(temp) / 'request.json'
            wav = Path(temp) / 'output.wav'
            request.write_text(json.dumps(dict(config, output=str(wav)), ensure_ascii=False), encoding='utf-8')
            powershell('-RequestFile', str(request))
            with wave.open(str(wav)) as stream:
                duration = stream.getnframes() / stream.getframerate()
            if duration <= 0:
                raise RuntimeError('语音引擎生成了空音频')
            # Copy via same-directory temporary file, then atomic replace.
            staged = AUDIO / (key + '.pending')
            staged.write_bytes(wav.read_bytes())
            os.replace(staged, output)
        record = dict(config, id=key, created_at=datetime.now(timezone.utc).isoformat(),
                      duration=round(duration, 2), bytes=output.stat().st_size,
                      audio_url='/audio/' + key + '.wav', metadata_url='/api/audio/' + key,
                      file_path=str(output))
        meta = AUDIO / (key + '.json')
        staged_meta = AUDIO / (key + '.json.pending')
        staged_meta.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding='utf-8')
        os.replace(staged_meta, meta)
        return dict(record, cached=False)


def media_state():
    result = {}
    for state in ('idle', 'speaking'):
        files = sorted(MEDIA.glob(state + '.*'), key=lambda p: p.stat().st_mtime, reverse=True)
        files = [p for p in files if p.suffix in ('.webm', '.mp4')]
        result[state] = '/media/' + files[0].name if files else None
    return result


class Handler(BaseHTTPRequestHandler):
    def json(self, status, data):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def file(self, path, download=False):
        if not path.is_file():
            return self.json(404, {'error': '文件不存在'})
        size = path.stat().st_size
        start, end, partial = 0, size - 1, False
        requested = self.headers.get('Range')
        if requested:
            match = re.fullmatch(r'bytes=(\d*)-(\d*)', requested)
            if not match or not any(match.groups()):
                self.send_error(416)
                return
            left, right = match.groups()
            if left:
                start = int(left)
                end = min(int(right), end) if right else end
            else:
                start = max(0, size - int(right))
            if start > end or start >= size:
                self.send_response(416)
                self.send_header('Content-Range', f'bytes */{size}')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            partial = True
        self.send_response(206 if partial else 200)
        content_types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
                         '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
                         '.json': 'application/json; charset=utf-8', '.wav': 'audio/wav',
                         '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png',
                         '.gif': 'image/gif', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.csv': 'text/csv; charset=utf-8',
                         '.zip': 'application/zip'}
        self.send_header('Content-Type', content_types.get(path.suffix, 'application/octet-stream'))
        self.send_header('Content-Length', str(end - start + 1))
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if partial:
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        if download:
            self.send_header('Content-Disposition', f'attachment; filename="{path.name}"')
        self.end_headers()
        with path.open('rb') as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining:
                chunk = f.read(min(65536, remaining))
                if not chunk:
                    break
                self.wfile.write(chunk)
                remaining -= len(chunk)

    def do_GET(self):
        url = urlsplit(self.path)
        path = url.path
        if path == '/api/characters':
            try:
                return self.json(200, characters.load(ROOT, parse_qs(url.query).get('id',[''])[0]))
            except ValueError as error:
                return self.json(400, {'error':str(error)})
        character_file = re.fullmatch(r'/characters/([a-f0-9]{64})/((?:idle|speaking)_\d{4}\.(?:png|gif|mp4|webm)|poster\.png)', path)
        if character_file:
            return self.file(ROOT / 'data/characters' / character_file[1] / character_file[2])
        if path == '/api/qa/status':
            return self.json(200, ASR.status())
        if path == '/qa':
            return self.file(ROOT / 'static/qa.html')
        if path == '/api/management':
            return self.json(200, management.diagnostics())
        if path == '/api/jobs':
            return self.json(200, management.list_jobs()[0])
        if path == '/api/job':
            key = parse_qs(url.query).get('id',[''])[0]
            if not re.fullmatch(r'[a-f0-9]{32}',key):
                return self.json(400, {'error':'任务编号无效'})
            try:
                return self.json(200, json.loads((management.JOBS / (key+'.json')).read_text(encoding='utf-8')))
            except (OSError, ValueError):
                return self.json(404, {'error':'任务记录不存在或损坏'})
        if path == '/api/projects':
            projects, _ = management.projects()
            return self.json(200, [dict(id=p['id'], title=p['title'], revision=p['revision']) for p in projects if not p.get('archived')])
        if path == '/api/project':
            try:
                return self.json(200, chapters.decorate(chapters.load(parse_qs(url.query).get('id', [''])[0])))
            except ValueError as error:
                return self.json(400, {'error': str(error)})
        if path == '/player':
            try:
                content = chapters.player_html(chapters.load(parse_qs(url.query).get('id', [''])[0]))
                body = content.encode('utf-8')
                self.send_response(200)
                self.send_header('Content-Type', 'text/html; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            except ValueError as error:
                return self.json(400, {'error': str(error)})
        match = re.fullmatch(r'/(assets|exports)/([a-f0-9]{32,64}\.(png|jpg|webp|zip))', path)
        if match:
            folder = chapters.ASSETS if match[1] == 'assets' else chapters.EXPORTS
            return self.file(folder / match[2], match[1] == 'exports')
        if path == '/api/config':
            return self.json(200, dict(voices=VOICES, media=media_state(), audio_directory=str(AUDIO), **management.branding()))
        if path == '/api/history':
            records = []
            for p in AUDIO.glob('*.json'):
                try:
                    record = read_record(p.stem)
                    if record:
                        records.append(record)
                except (ValueError, OSError):
                    continue
            records.sort(key=lambda r: r['created_at'], reverse=True)
            return self.json(200, records)
        if path.startswith('/api/audio/'):
            try:
                record = read_record(path.rsplit('/', 1)[1])
                return self.json(200 if record else 404, record or {'error': '音频不存在'})
            except ValueError as e:
                return self.json(400, {'error': str(e)})
        match = re.fullmatch(r'/audio/([a-f0-9]{64})\.(wav|json)', path)
        if match:
            return self.file(AUDIO / (match[1] + '.' + match[2]), 'download' in parse_qs(url.query, keep_blank_values=True))
        match = re.fullmatch(r'/media/(idle|speaking)\.(webm|mp4)', path)
        if match:
            return self.file(MEDIA / (match[1] + '.' + match[2]))
        pages = {'/': 'story.html', '/studio-v1': 'index.html', '/story.js': 'story.js', '/story.css': 'story.css',
                 '/template.csv': 'template.csv', '/app.js': 'app.js', '/style.css': 'style.css', '/avatar.svg': 'avatar.svg',
                 '/qa.js': 'qa.js', '/qa.css': 'qa.css', '/mic-worklet.js': 'mic-worklet.js',
                 '/character-player.js':'character-player.js', '/character-import.js':'character-import.js', '/workspace.js':'workspace.js', '/sequence-import.js':'sequence-import.js'}
        if path in pages:
            return self.file(ROOT / 'static' / pages[path])
        return self.json(404, {'error': '页面不存在'})

    def do_POST(self):
        # Only same-origin JSON/explicit media uploads may mutate local files.
        origin = self.headers.get('Origin')
        if origin and origin != 'http://' + self.headers.get('Host', ''):
            return self.json(403, {'error': '不允许跨站请求'})
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if length <= 0 or length > 32 * 1024 * 1024:
                raise ValueError('请求为空或超过 32MB')
            url = urlsplit(self.path)
            if url.path == '/api/characters':
                content = self.rfile.read(length)
                try:
                    if self.headers.get_content_type() == 'application/zip':
                        result = characters.import_zip(ROOT, content, parse_qs(url.query).get('mode',[''])[0])
                    elif self.headers.get_content_type() == 'application/json':
                        result = characters.import_json(ROOT, json.loads(content))
                    else:
                        raise ValueError('需要ZIP或JSON人物素材')
                except (KeyError, TypeError, AttributeError, zipfile.BadZipFile) as error:
                    raise ValueError('人物清单或素材结构无效') from error
                return self.json(200, result)
            if url.path == '/api/qa/transcribe':
                if self.headers.get_content_type() != 'audio/wav' or length > local_asr.MAX_BYTES:
                    raise ValueError('需要最多 30 秒的 PCM WAV 录音')
                data = self.rfile.read(length)
                if len(data) != length:
                    raise ValueError('录音上传不完整')
                return self.json(200, ASR.transcribe(data, self.headers.get('X-Request-ID')))
            if url.path in ('/api/qa', '/api/qa/cancel'):
                if self.headers.get_content_type() != 'application/json' or length > 30000:
                    raise ValueError('需要 JSON 问答请求')
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError('请求必须为 JSON 对象')
                if url.path.endswith('/cancel'):
                    ASR.cancel(payload.get('request_id', ''))
                    return self.json(200, dict(cancelled=True))
                return self.json(200, article_qa.action(payload, chapters))
            if url.path == '/api/story':
                if self.headers.get_content_type() != 'application/json':
                    raise ValueError('需要 JSON 请求')
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError('请求必须为 JSON 对象')
                actions = ('app_settings', 'unarchive', 'job_create', 'job_cancel', 'job_retry', 'speech_checkpoint')
                return self.json(200, management.action(payload) if payload.get('action') in actions else chapters.action(payload))
            if url.path == '/api/generate':
                if self.headers.get_content_type() != 'application/json' or length > 30000:
                    raise ValueError('需要 JSON 格式的文本请求')
                payload = json.loads(self.rfile.read(length))
                if not isinstance(payload, dict):
                    raise ValueError('请求必须为 JSON 对象')
                return self.json(200, generate(payload))
            if url.path == '/api/media':
                query = parse_qs(url.query)
                state = query.get('state', [''])[0]
                ext = query.get('ext', [''])[0]
                if state not in ('idle', 'speaking') or ext not in ('webm', 'mp4'):
                    raise ValueError('只支持待机 / 说话的 WebM 或 MP4')
                data = self.rfile.read(length)
                if len(data) != length:
                    raise ValueError('文件未完整上传')
                if (ext == 'webm' and not data.startswith(b'\x1aE\xdf\xa3')) or (ext == 'mp4' and data[4:8] != b'ftyp'):
                    raise ValueError('文件不是有效的 WebM / MP4 容器')
                with LOCK:
                    target = MEDIA / (state + '.' + ext)
                    pending = MEDIA / (state + '.pending')
                    pending.write_bytes(data)
                    os.replace(pending, target)
                return self.json(200, media_state())
            return self.json(404, {'error': '接口不存在'})
        except (ValueError, UnicodeDecodeError) as e:
            self.json(400, {'error': str(e)})
        except subprocess.TimeoutExpired:
            self.json(504, {'error': '语音生成超时，请缩短文本后重试'})
        except RuntimeError as e:
            self.json(503, {'error': str(e)})
        except Exception as e:
            print(type(e).__name__, str(e), flush=True)
            self.json(500, {'error': '生成或保存失败，请查看 server.log 后重试'})


class LocalHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def main():
    global VOICES
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=18765)
    args = parser.parse_args()
    AUDIO.mkdir(parents=True, exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    VOICES = json.loads(powershell())
    if not VOICES:
        raise RuntimeError('未找到 Windows TTS 音色，请先安装系统语音包。')
    preferred = {f'Microsoft {name}': index for index, name in enumerate(
        ('Aria', 'Jenny', 'Guy', 'Sonia', 'Ryan', 'Xiaoxiao', 'Yunxi'))}
    VOICES.sort(key=lambda v: (preferred.get(v['name'], 7), not v['culture'].startswith('en')))
    chapters.configure(ROOT, generate, read_record)
    management.configure(ROOT, chapters, generate)
    server = LocalHTTPServer(('127.0.0.1', args.port), Handler)
    print(f'Avatar Basic: http://127.0.0.1:{args.port}\nAudio: {AUDIO}', flush=True)
    server.serve_forever()


if __name__ == '__main__':
    main()
