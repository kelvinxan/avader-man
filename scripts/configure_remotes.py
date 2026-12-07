"""Idempotent dual-remote setup; default pushes contain code branches only."""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REMOTES = {'github': 'https://github.com/kelvinxan/avader-man.git', 'gitee': 'git@gitee.com:kelvinxan/avader-man.git'}
BRANCHES = ['main', 'archive/1.0', 'develop/2.0', 'develop/3.0', 'develop/4.0']


def main():
    for name, url in REMOTES.items():
        result = subprocess.run(['git', 'remote', 'get-url', name], cwd=ROOT, capture_output=True, text=True)
        if result.returncode:
            subprocess.run(['git', 'remote', 'add', name, url], cwd=ROOT, check=True)
        elif result.stdout.strip() != url:
            raise RuntimeError(f'{name} exists with a different URL; resolve it manually')
        subprocess.run(['git', 'config', '--unset-all', f'remote.{name}.push'], cwd=ROOT, capture_output=True)
        for branch in BRANCHES:
            ref = 'refs/heads/' + branch
            if subprocess.run(['git', 'show-ref', '--verify', '--quiet', ref], cwd=ROOT).returncode == 0:
                subprocess.run(['git', 'config', '--add', f'remote.{name}.push', f'{ref}:{ref}'], cwd=ROOT, check=True)
    subprocess.run(['git', 'config', 'lfs.https://gitee.com/kelvinxan/avader-man.git/info/lfs.locksverify', 'false'], cwd=ROOT, check=True)
    print('Code remotes configured. resouce is intentionally excluded from default pushes.')


if __name__ == '__main__':
    main()
