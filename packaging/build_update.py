"""Build a cumulative code-only update for the frozen dev.8 full installer."""
import ast
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'avatar-basic'
MODULES = ('server.py', 'chapters.py', 'management.py', 'article_search.py',
           'article_qa.py', 'local_asr.py', 'characters.py', 'speech_rules.py')


def main():
    tree = ast.parse((APP / 'management.py').read_text(encoding='utf-8'))
    version = next(ast.literal_eval(n.value) for n in tree.body
                   if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'VERSION' for t in n.targets))
    baseline = json.loads((ROOT / 'packaging/update-baseline.json').read_text(encoding='utf-8'))
    resources = json.loads((ROOT / 'resources.manifest.json').read_text(encoding='utf-8'))
    if hashlib.sha256((ROOT / 'resources.manifest.json').read_bytes().replace(b'\r\n', b'\n')).hexdigest() != baseline['resource_manifest_sha256']:
        raise RuntimeError('Resources changed: establish a new full baseline first.')
    payload = ROOT / 'build' / ('update-payload-' + str(time.time_ns()))
    payload.mkdir(parents=True)
    for name in MODULES:
        shutil.copy2(APP / name, payload / name)
    shutil.copytree(APP / 'static', payload / 'static')
    paths = sorted(p.relative_to(payload).as_posix() for p in payload.rglob('*') if p.is_file())
    if any(not (p in MODULES or p.startswith('static/')) for p in paths):
        raise RuntimeError('Unexpected update payload')
    installed_resources = []
    for item in resources['files']:
        path = item['path'].replace('runtimes/windows-x64/', 'natural-voice/x64/').replace('runtimes/whisper-cpp-x64/', 'whisper-cpp/x64/')
        installed_resources.append({**item, 'path': path})
    metadata = dict(version=version, baseline=baseline, resources=installed_resources, files=paths)
    (payload.parent / (payload.name + '.json')).write_text(json.dumps(metadata, indent=2), encoding='utf-8')
    subprocess.run([str(ROOT / 'build-tools/inno/ISCC.exe'), '/DAppVersion=' + version,
                    '/DPayloadRoot=' + str(payload), '/DUpdateManifest=' + str(payload.parent / (payload.name + '.json')),
                    str(ROOT / 'packaging/update.iss')], check=True)
    output = ROOT / 'dist' / ('natural-TTS SAPI-' + version + '-win-x64-Update.exe')
    digest = hashlib.sha256(output.read_bytes()).hexdigest()
    output.with_suffix('.sha256.txt').write_text(digest + '  ' + output.name + '\n', encoding='ascii')
    print('UPDATE:', output, output.stat().st_size, 'bytes; SHA256:', digest)


if __name__ == '__main__':
    main()
