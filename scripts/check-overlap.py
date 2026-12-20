"""Compare tracked text with external inputs. Only paths are printed on a match."""
from pathlib import Path
import argparse
import io
import os
import tempfile
import re
import subprocess
import zipfile
import xml.etree.ElementTree as ET

parser = argparse.ArgumentParser()
parser.add_argument('--cache', type=Path, action='append')
parser.add_argument('--extra', type=Path, action='append', default=[])
args = parser.parse_args()
roots = args.cache or [Path('eval/cache'), Path('eval/corpora')]
files = subprocess.check_output(['git', 'ls-files', '-z', 'eval/', 'audit*/**', 'dev/**', 'tests/', 'docs/']).decode().split('\0')
# Index overlapping 64-byte blocks at 32-byte intervals. A copied run of 96
# normalized bytes contains at least one complete block regardless of alignment.
def texts(p, mode):
    data = p.read_bytes()
    if p.suffix.lower() == '.docx' and zipfile.is_zipfile(io.BytesIO(data)):
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            for name in z.namelist():
                if name.startswith('word/') and name.endswith('.xml'):
                    # Test suites can include malformed XML or DTD input.
                    try:
                        raw = z.read(name)
                    except (zipfile.BadZipFile, RuntimeError, NotImplementedError):
                        if mode == 'index':
                            raise
                        print("Unreadable upstream archive member", p, name)
                        continue
                    try:
                        if b"<!DOCTYPE" in raw:
                            raise ET.ParseError("DTD")
                        yield ' '.join(ET.fromstring(raw).itertext()).encode()
                    except ET.ParseError:
                        yield re.sub(rb"<[^>]*>", b" ", raw)
    elif b'\0' not in data[:8192]:
        yield data


def feed(p, mode):
    if p.is_symlink() or not p.is_file():
        return
    for t in texts(p, mode):
        t = re.sub(rb'\s+', b' ', t).lower()
        if mode == 'index':
            # Differentiate document scaffolding, source citations and common
            # syntax from actual prose. Keep quoted strings in source code.
            t = re.sub(rb'https?://[^\s"<>]+|<[^<>]{1,500}>|[-=]{12,}', b' ', t)
            t = re.sub(rb'import [^;]{1,120} from ["\'][\w@./:-]+["\'];?', b' ', t)
            t = re.sub(rb'nplurals=\d+; plural=[^;]+;|mime-version: 1\.0', b' ', t)
            t = re.sub(rb'content-type: text/plain; charset=utf-8|content-transfer-encoding: 8bit', b' ', t)
        if len(t) >= 96:
            child.stdin.write(f'{mode} {len(t)} {str(p)!r}\n'.encode() + t)


with tempfile.TemporaryDirectory() as tmp:
    exe = Path(tmp) / 'overlap'
    subprocess.run(['g++', '-std=c++17', '-O3', 'scripts/overlap.cpp', '-o', exe], check=True)
    with subprocess.Popen([exe], stdin=subprocess.PIPE) as child:
        for name in filter(None, files):
            feed(Path(name), 'index')
        for mode, paths in [('index', args.extra), ('scan', roots)]:
            for path in paths:
                if path.is_file():
                    feed(path, mode)
                    continue
                for d, dirs, names in os.walk(path):
                    dirs[:] = [x for x in dirs if x not in ('.git', 'node_modules')]
                    for name in names:
                        feed(Path(d) / name, mode)
        child.stdin.close()
        raise SystemExit(child.wait())
