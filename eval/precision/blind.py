"""python3 blind.py PATH_TO_DIST_INDEX_JS POLYGO_CHECKOUT"""
import csv, json, sys, subprocess
from pathlib import Path
from collections import Counter
root=Path(sys.argv[2])/'bench/killtest'
for lang in ('de','bg'):
    keys=json.loads((root/f'{lang}.key.json').read_text())['rows']
    with (root/f'{lang}.csv').open() as f:
        pairs=list(csv.DictReader(f))
    votes=Counter()
    for row in pairs:
        arm=keys[row['id']]['context_is']
        row['context']=row[arm]
        row['plain']=row['AB'.replace(arm,'')]
        vote=row['better (A/B/tie)'].strip()
        votes['context' if vote==arm else 'plain' if vote in ('A','B') else vote or 'blank']+=1
    print(lang,len(pairs),votes,flush=True)
    subprocess.run(['node','-e',"""
const api=require(process.argv[1]); api.ensureBootstrapped();
const pairs=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
for(const arm of ['context','plain'])console.log(arm,'flagged IDs',pairs.filter(row=>
  api.validateTranslationString(row.source,row[arm],process.argv[2],['apple-printf','single-brace']).length
).map(row=>row.id));
""",str(Path(sys.argv[1]).resolve()),lang],input=json.dumps(pairs),text=True,check=True)
