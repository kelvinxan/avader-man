"""Download the pinned installer toolchain. Compiler install is explicit and Windows-only."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
TOOLS = ROOT / 'build-tools'
URLS = {
    'python-3.14.0-embed-amd64.zip': 'https://www.python.org/ftp/python/3.14.0/python-3.14.0-embed-amd64.zip',
    'innosetup-6.7.4.exe': 'https://github.com/jrsoftware/issrc/releases/download/is-6_7_4/innosetup-6.7.4.exe',
}
HASHES = {
    'python-3.14.0-embed-amd64.zip': '8d4d3590c10449d78aa4375f534e6d5f3027d67fdc362dd1a882279db6f90fdf',
    'innosetup-6.7.4.exe': 'a549929319f9120716677c685535ca4671e4b937b5fdc87e2585f32d8eb30e8c',
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--install-compiler', action='store_true')
    args = parser.parse_args()
    TOOLS.mkdir(exist_ok=True)
    for name, url in URLS.items():
        target = TOOLS / name
        if not target.exists():
            pending = target.with_suffix(target.suffix + '.download')
            with urllib.request.urlopen(url, timeout=120) as response, pending.open('wb') as output:
                while chunk := response.read(1024 * 1024):
                    output.write(chunk)
            pending.replace(target)
        with target.open('rb') as stream:
            actual = hashlib.file_digest(stream, 'sha256').hexdigest()
        if actual != HASHES[name]:
            raise RuntimeError('Toolchain checksum mismatch: ' + str(target))
        print(name, actual)
    if args.install_compiler:
        setup = TOOLS / 'innosetup-6.7.4.exe'
        escaped = str(setup).replace("'", "''")
        script = "$sig=Get-AuthenticodeSignature -LiteralPath '" + escaped + "'; if($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Pyrsys') { exit 1 }"
        subprocess.run(['powershell.exe', '-NoProfile', '-Command', script], check=True)
        subprocess.run([str(setup), '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/SP-', '/CURRENTUSER', '/DIR=' + str(TOOLS / 'inno')], check=True)
    print('Build: python packaging/build_installer.py (Windows x64, registered voices and .NET Framework compiler required)')


if __name__ == '__main__':
    main()
