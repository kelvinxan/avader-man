"""Restore the exact GitHub LFS resource revision required by this code checkout."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def run(args, **kwargs):
    subprocess.run(args, check=True, **kwargs)


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def manifest_digest(path):
    # Git checkouts may use CRLF; canonicalize manifest text only, never model bytes.
    return hashlib.sha256(path.read_bytes().replace(b'\r\n', b'\n')).hexdigest()


def destination(relative):
    if relative.startswith('voices/'):
        suffix, base = relative[7:], ROOT / 'avatar-basic/vendor/voices'
    elif relative.startswith('runtimes/windows-x64/'):
        suffix, base = relative[len('runtimes/windows-x64/'):], ROOT / 'avatar-basic/vendor/natural-voice/x64'
    elif relative.startswith('runtimes/whisper-cpp-x64/'):
        suffix, base = relative[len('runtimes/whisper-cpp-x64/'):], ROOT / 'avatar-basic/vendor/whisper-cpp/x64'
    elif relative.startswith('asr/'):
        suffix, base = relative[4:], ROOT / 'avatar-basic/vendor/asr'
    else:
        raise ValueError('Unsupported resource path: ' + relative)
    target = (base / suffix).resolve()
    if not target.is_relative_to(base.resolve()):
        raise ValueError('Resource path outside vendor')
    return target


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify-only', action='store_true', help='Check installed resources without network access')
    parser.add_argument('--cache', type=Path, help='Reuse a previously downloaded GitHub resource cache')
    args = parser.parse_args()
    lock = json.loads((ROOT / 'resources.lock.json').read_text(encoding='utf-8'))
    manifest_path = ROOT / 'resources.manifest.json'
    if manifest_digest(manifest_path) != lock['manifest_sha256']:
        raise RuntimeError('Resource manifest does not match the lock file')
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    if not args.verify_only:
        run(['git', 'lfs', 'version'])
        cache = args.cache.resolve() if args.cache else ROOT / 'build/resource-cache'
        env = dict(os.environ, GIT_LFS_SKIP_SMUDGE='1', GIT_TERMINAL_PROMPT='0')
        if not (cache / '.git').exists():
            if cache.exists():
                raise RuntimeError('Cache folder exists but is not a Git repository; move it aside first')
            cache.parent.mkdir(exist_ok=True)
            run(['git', 'clone', '--no-checkout', '--single-branch', '--branch', lock['branch'], lock['repository'], str(cache)], env=env)
        origin = subprocess.check_output(['git', '-C', str(cache), 'remote', 'get-url', 'origin'], text=True).strip()
        if origin != lock['repository']:
            raise RuntimeError('Resource cache has an unexpected remote')
        run(['git', '-C', str(cache), 'lfs', 'install', '--local'])
        run(['git', '-C', str(cache), 'fetch', 'origin', lock['branch']], env=env)
        run(['git', '-C', str(cache), 'checkout', '--detach', lock['commit']], env=env)
        if manifest_digest(cache / 'manifest.json') != lock['manifest_sha256']:
            raise RuntimeError('Downloaded manifest mismatch')
        print('Downloading pinned LFS resources; existing objects are reused.', flush=True)
        run(['git', '-C', str(cache), '-c', 'lfs.activitytimeout=60',
             '-c', 'lfs.concurrenttransfers=4', 'lfs', 'fetch', 'origin', lock['commit']])
        run(['git', '-C', str(cache), 'lfs', 'checkout'])
        for item in manifest['files']:
            source = (cache / item['path']).resolve()
            if not source.is_relative_to(cache.resolve()) or source.stat().st_size != item['size'] or digest(source) != item['sha256']:
                raise RuntimeError('Downloaded resource verification failed: ' + item['path'])
        for item in manifest['files']:
            target = destination(item['path'])
            target.parent.mkdir(parents=True, exist_ok=True)
            if not target.exists() or digest(target) != item['sha256']:
                pending = target.with_suffix(target.suffix + '.download')
                shutil.copyfile(cache / item['path'], pending)
                pending.replace(target)
        licenses = ROOT / 'avatar-basic/vendor/licenses'
        licenses.mkdir(exist_ok=True)
        for path in (cache / 'licenses').glob('*.txt'):
            shutil.copyfile(path, licenses / path.name)
    errors = []
    for item in manifest['files']:
        target = destination(item['path'])
        if not target.exists() or target.stat().st_size != item['size'] or digest(target) != item['sha256']:
            errors.append(item['path'])
    if errors:
        raise RuntimeError('Missing or modified resources:\n' + '\n'.join(errors))
    print(f'PASS: {len(manifest["files"])} resources verified; pinned commit {lock["commit"]}')
    print('Next on Windows: run avatar-basic/setup-natural-voices.ps1 in an administrator PowerShell, then avatar-basic/启动.bat')


if __name__ == '__main__':
    main()
