"""Create a verified offline resource ZIP for a workplace without GitHub LFS access."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import zipfile

import fetch_resources

ROOT = Path(__file__).resolve().parents[1]


def main():
    subprocess.run([sys.executable, str(ROOT / 'scripts/fetch_resources.py'), '--verify-only'], check=True)
    manifest = json.loads((ROOT / 'resources.manifest.json').read_text(encoding='utf-8'))
    target = ROOT / 'dist' / (manifest['release'] + '-windows-x64-offline.zip')
    target.parent.mkdir(exist_ok=True)
    license_file = ROOT / 'avatar-basic/vendor/licenses/NaturalVoiceSAPIAdapter-LICENSE.txt'
    if not license_file.exists():
        raise RuntimeError('Restore the adapter license before creating an offline bundle')
    with zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
        for item in manifest['files']:
            source = fetch_resources.destination(item['path'])
            archive.write(source, source.relative_to(ROOT).as_posix())
        for license_path in sorted(license_file.parent.glob('*.txt')):
            archive.write(license_path, license_path.relative_to(ROOT).as_posix())
        archive.write(ROOT / 'resources.manifest.json', 'avatar-basic/vendor/resources.manifest.json')
    with target.open('rb') as stream:
        checksum = hashlib.file_digest(stream, 'sha256').hexdigest()
    target.with_suffix('.zip.sha256.txt').write_text(checksum + '  ' + target.name + '\n', encoding='ascii')
    print('OFFLINE BUNDLE:', target, target.stat().st_size, 'bytes; SHA256:', checksum)


if __name__ == '__main__':
    main()
