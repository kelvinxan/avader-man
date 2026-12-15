"""Runs from Setup's temp directory using the installed embedded Python."""
import ast
from datetime import datetime
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile


def version(text):
    match = re.fullmatch(r'4\.0\.0-dev\.(\d+)', text)
    if not match:
        raise RuntimeError('Only compatible 4.0 development installations can use this update.')
    return int(match[1])


def check(root, metadata):
    if list(sys.version_info[:3]) != metadata['baseline']['python']:
        raise RuntimeError('Python runtime differs from baseline. Install the dev.8 full package first.')
    tree = ast.parse((root / 'management.py').read_text(encoding='utf-8'))
    installed = next(ast.literal_eval(n.value) for n in tree.body
                     if isinstance(n, ast.Assign) and any(isinstance(t, ast.Name) and t.id == 'VERSION' for t in n.targets))
    if not version(metadata['baseline']['version']) <= version(installed) <= version(metadata['version']):
        raise RuntimeError('Installed version is outside the supported range; use dev.8 baseline or a newer update.')
    for name in ('natural-TTS SAPI.exe', 'deployment.ps1', 'unins000.exe'):
        if not (root / name).is_file():
            raise RuntimeError('Not a complete installed baseline: missing ' + name)
    # Pass the path through the environment, never interpolate it into shell code.
    command = "$ErrorActionPreference='Stop'; $r=$env:NATURAL_TTS_UPDATE_ROOT; $p=@(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and (($_.ExecutablePath -eq (Join-Path $r 'natural-TTS SAPI.exe')) -or ($_.Name -match '^pythonw?\\.exe$' -and $_.CommandLine -and $_.CommandLine.Contains((Join-Path $r 'server.py')))) }); if($p.Count){exit 2}"
    result = subprocess.run(['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', command],
                            env={**os.environ, 'NATURAL_TTS_UPDATE_ROOT': str(root)},
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0), timeout=30,
                            capture_output=True)
    if result.returncode:
        raise RuntimeError('Exit the studio from its tray menu before updating. Unable to confirm that it is stopped.')
    for item in metadata['resources']:
        path = root / 'vendor' / item['path']
        if not path.is_file() or path.stat().st_size != item['size']:
            raise RuntimeError('Baseline resource mismatch: ' + item['path'] + '. Reinstall the full baseline.')
        with path.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != item['sha256']:
                raise RuntimeError('Baseline resource mismatch: ' + item['path'] + '. Reinstall the full baseline.')


def backup(root, metadata):
    folder = root / 'update-backups'
    folder.mkdir(exist_ok=True)
    output = folder / ('before-' + metadata['version'] + '-' + datetime.now().strftime('%Y%m%d-%H%M%S-%f') + '.zip')
    with zipfile.ZipFile(output, 'w', zipfile.ZIP_DEFLATED) as archive:
        for name in metadata['files']:
            path = root / name
            if path.is_file():
                archive.write(path, name)
    return output


def main():
    root, manifest, error_file = map(Path, sys.argv[1:])
    try:
        metadata = json.loads(manifest.read_text(encoding='utf-8'))
        check(root, metadata)
        backup(root, metadata)
    except Exception as error:
        error_file.write_text(str(error), encoding='utf-8')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
