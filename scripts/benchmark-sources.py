"""Fetch pinned benchmark inputs without executing code from the checkouts."""
import argparse
import concurrent.futures
import hashlib
import json
from pathlib import Path
import re
import subprocess

root = Path(__file__).resolve().parents[1]
data = json.loads((root / 'eval/bench/sources.json').read_text())
cache = root / 'eval/cache/frameworks'
parser = argparse.ArgumentParser()
parser.add_argument('--repo', action='append')
args = parser.parse_args()


def fetch(project):
    repo, sha = project['repo'], project['commit']
    if not re.fullmatch(r'[\w.-]+/[\w.-]+', repo) or '..' in repo or not re.fullmatch('[a-f0-9]{40}', sha):
        raise ValueError(repo)
    dest = cache / repo / sha
    dest.mkdir(parents=True, exist_ok=True)

    def git(*args):
        return subprocess.check_output(['git', '-C', dest, *args], text=True).strip()

    if not (dest / '.git').exists():
        git('init', '-q')
    if subprocess.run(['git', '-C', dest, 'rev-parse', '--verify', '-q', 'HEAD'], stdout=subprocess.DEVNULL).returncode:
        git('fetch', '-q', '--depth=1', 'https://github.com/' + repo + '.git', sha)
        git('checkout', '-q', '--detach', sha)
    if git('rev-parse', 'HEAD') != sha or git('status', '--porcelain'):
        raise ValueError('Unexpected checkout ' + str(dest))
    for doc in data['documents']:
        if doc['repo'] != repo:
            continue
        content = subprocess.check_output(['git', '-C', dest, 'show', sha + ':' + doc['path']])
        if hashlib.sha256(content).hexdigest() != doc['sha256']:
            raise ValueError(doc['file'])
        output = root / 'eval/corpora/real-docs' / Path(doc['file']).name
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_bytes(content)
    print(repo, sha, flush=True)


projects = [p for p in data['projects'] if not args.repo or p['repo'] in args.repo]
if not projects or set(args.repo or []) - {p['repo'] for p in projects}:
    parser.error('Use a repository in eval/bench/sources.json')
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    list(pool.map(fetch, projects))
