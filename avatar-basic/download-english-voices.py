"""Fetch the compatible PC voice packs linked by the adapter project's wiki."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import hashlib
import json
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parent
PACKAGES = ROOT / 'vendor' / 'voice-packages'
VOICES = ROOT / 'vendor' / 'voices'
BASE = 'https://dl.nvdacn.com/NVDA-Addons/TTS/NaturalVoices/'
PACKS = {
    'Aria': ('en-US', 'MicrosoftWindows.Voice.en-US.Aria.1_1.0.8.0_x64__cw5n1h2txyewy.Msix'),
    'Jenny': ('en-US', 'MicrosoftWindows.Voice.en-US.Jenny.1_1.0.8.0_x64__cw5n1h2txyewy.Msix'),
    'Guy': ('en-US', 'MicrosoftWindows.Voice.en-US.Guy.1_1.0.5.0_x64__cw5n1h2txyewy.Msix'),
    'Sonia': ('en-GB', 'MicrosoftWindows.Voice.en-GB.Sonia.1_1.0.3.0_x64__cw5n1h2txyewy.Msix'),
    'Ryan': ('en-GB', 'MicrosoftWindows.Voice.en-GB.Ryan.1_1.0.3.0_x64__cw5n1h2txyewy.Msix'),
}


def fetch(name, config):
    locale, filename = config
    target = PACKAGES / filename
    url = BASE + filename
    if not target.exists() or not zipfile.is_zipfile(target):
        pending = target.with_suffix('.download')
        for attempt in range(3):
            try:
                print(f'{name}: downloading (attempt {attempt + 1})', flush=True)
                request = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
                with urllib.request.urlopen(request, timeout=60) as response, pending.open('wb') as output:
                    expected = int(response.headers.get('Content-Length', 0))
                    size, milestone = 0, 0
                    while chunk := response.read(256 * 1024):
                        output.write(chunk)
                        size += len(chunk)
                        if size // (16 * 1024 * 1024) > milestone:
                            milestone = size // (16 * 1024 * 1024)
                            print(f'{name}: {size // 1048576} MB' + (f' / {expected // 1048576} MB' if expected else ''), flush=True)
                    if expected and size != expected:
                        raise RuntimeError('Incomplete download')
                if not zipfile.is_zipfile(pending):
                    raise RuntimeError('The response is not an MSIX/ZIP archive')
                pending.replace(target)
                break
            except Exception:
                if attempt == 2:
                    raise
                time.sleep(2)
    destination = VOICES / f'{locale}-{name}Neural'
    destination.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target) as archive:
        bad = archive.testzip()
        if bad:
            raise RuntimeError(f'Corrupt archive member: {bad}')
        for member in archive.infolist():
            resolved = (destination / member.filename).resolve()
            if not resolved.is_relative_to(destination.resolve()):
                raise RuntimeError('Archive path outside voice folder')
        archive.extractall(destination)
    print(f'{name}: extracted into {destination.name}', flush=True)
    return dict(name=name, locale=locale, url=url, archive=str(target),
                sha256=hashlib.sha256(target.read_bytes()).hexdigest(), folder=str(destination),
                bytes=target.stat().st_size)


def main():
    PACKAGES.mkdir(parents=True, exist_ok=True)
    results = []
    failures = []
    with ThreadPoolExecutor(max_workers=5) as pool:
        jobs = {pool.submit(fetch, name, config): name for name, config in PACKS.items()}
        for job in as_completed(jobs):
            try:
                results.append(job.result())
            except Exception as error:
                failures.append(dict(name=jobs[job], error=str(error)))
                print(f'FAILED {jobs[job]}: {error}', flush=True)
    manifest = dict(source='https://github.com/gexgd0419/NaturalVoiceSAPIAdapter/wiki/Narrator-natural-voice-download-links',
                    voices=results, failures=failures)
    (PACKAGES / 'english-manifest.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    if failures:
        raise SystemExit(1)
    print('All five voice packs downloaded and extracted.', flush=True)


if __name__ == '__main__':
    main()
