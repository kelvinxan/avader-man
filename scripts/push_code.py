"""Push existing approved code branches to both remotes; never push resouce or force."""
from pathlib import Path
import subprocess
import configure_remotes

ROOT = Path(__file__).resolve().parents[1]
configure_remotes.main()
refs = []
for branch in configure_remotes.BRANCHES:
    if subprocess.run(['git', 'show-ref', '--verify', '--quiet', 'refs/heads/' + branch], cwd=ROOT).returncode == 0:
        refs.append(f'refs/heads/{branch}:refs/heads/{branch}')
for remote in configure_remotes.REMOTES:
    subprocess.run(['git', 'push', '--atomic', remote, *refs], cwd=ROOT, check=True)
print('Code synced to GitHub and Gitee. Resource branch was not pushed.')
