"""Apply the release allowlist to all 800 existing, frozen adjudications."""
import csv, json, collections
from pathlib import Path
root=Path(__file__).parent
allowed=['Placeholder names','i18next suffix coverage','Map categories','ICU categories','Occurrence count','inline_tag_mismatch','Plural map replaced by scalar','Malformed braces']
def classify(x,r):
 d=x.get('details',{});m=x['message']
 if x['code']=='missing_plural_category':
  if 'base' in d:return 'i18next suffix coverage'
  if 'variable' in d:return 'ICU categories'
  if 'required' in d or 'nplurals' in d:return 'Map categories'
  if 'Source key is a plural map' in m:return 'Plural map replaced by scalar'
  return 'Other plural structure'
 if x['code']!='placeholder_mismatch':return x['code']
 if 'field' in d:return 'Malformed braces'
 if 'extra' in d:
  if x['repo']==8 and r['has_pipe']=='1':return 'Vue pipe names'
  if x['repo'] in (2,3,16) and x['key'].endswith(('_zero','_one','_two','_few','_many','_other')) and not d['extra'] and d['missing']==['count']:return 'Plural number'
  return 'Placeholder names'
 if 'expected' in d:return 'Occurrence count'
 return 'Other placeholder validation'
rows=[]
for i in range(1,5):
 with (root/f'review{i}.csv').open() as f:
  for x,r in zip(json.loads((root/f'draw{i}.json').read_text())['sample'],csv.DictReader(f),strict=True):
   assert x['id']==r['id']
   rule=classify(x,r)
   rows.append(dict(round=i,row=r['row'],id=x['id'],rule=rule,gate='error' if rule in allowed else 'warning',verdict=r['verdict'],repo=r['repo'],key=r['key'],locale=r['locale'],source=r['source'],target=r['target'],reason=r['reason']))
assert len(rows)==len({r['id'] for r in rows})==800
with (root/'core.csv').open('w') as f:
 w=csv.DictWriter(f,rows[0],lineterminator='\n');w.writeheader();w.writerows(rows)
for group in [*allowed,'All errors','All warnings']:
 a=collections.Counter(r['verdict']for r in rows if (r['gate']=='error' if group=='All errors' else r['gate']=='warning' if group=='All warnings' else r['rule']==group))
 print(group,a.total(),a['real bug'],a['false alarm'],a['unsure'],f"{a['false alarm']/a.total():.2%}",f"{(a['false alarm']+a['unsure'])/a.total():.2%}")
