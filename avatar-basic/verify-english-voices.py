"""Smoke-test the five offline English voices through the running application."""
import array
import json
import math
from pathlib import Path
import time
import urllib.request
import wave

BASE = 'http://127.0.0.1:18765'
TEXT = ("Hello! Welcome back. I'm your digital companion. Please review the project update "
        "and let me know what you think. The next meeting starts at three thirty in the afternoon.")


def get(path):
    with urllib.request.urlopen(BASE + path, timeout=10) as response:
        return json.load(response)


def generate(name):
    request = urllib.request.Request(BASE + '/api/generate',
        data=json.dumps(dict(text=TEXT, voice='Microsoft ' + name, rate=0)).encode(),
        headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=180) as response:
        return json.load(response)


def main():
    config = get('/api/config')
    assert config['voices'][0]['name'] == 'Microsoft Aria'
    old_ids = {record['id'] for record in get('/api/history')}
    results = []
    for name in ('Aria', 'Jenny', 'Guy', 'Sonia', 'Ryan'):
        start = time.perf_counter()
        record = generate(name)
        elapsed = time.perf_counter() - start
        cached = generate(name)
        assert cached['cached'] and cached['id'] == record['id']
        assert get(record['metadata_url'])['voice'] == 'Microsoft ' + name
        with wave.open(record['file_path']) as audio:
            assert audio.getsampwidth() == 2 and audio.getnchannels() == 1
            samples = array.array('h', audio.readframes(audio.getnframes()))
            rms = math.sqrt(sum(sample * sample for sample in samples) / len(samples))
            assert rms > 50 and record['duration'] > 1
            sample_rate = audio.getframerate()
        request = urllib.request.Request(BASE + record['audio_url'], headers={'Range': 'bytes=0-43'})
        with urllib.request.urlopen(request) as response:
            assert response.status == 206 and response.read(4) == b'RIFF'
        assert Path(record['file_path']).with_suffix('.json').is_file()
        results.append(dict(record, synthesis_seconds=round(elapsed, 3), sample_rate=sample_rate,
                            waveform_rms=round(rms), cache_verified=True))
        print(f'{name}: WAV {record["duration"]}s, synthesis {elapsed:.2f}s, RMS {rms:.0f}, cache OK', flush=True)
    assert old_ids.issubset({record['id'] for record in get('/api/history')})
    destination = Path(__file__).resolve().parent / 'verification' / 'english-five-results.json'
    destination.parent.mkdir(exist_ok=True)
    destination.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    print('PASS: five English voices, WAV+JSON persistence, non-silent audio, cache, Range playback and original history.')


if __name__ == '__main__':
    main()
