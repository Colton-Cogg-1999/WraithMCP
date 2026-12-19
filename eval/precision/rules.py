"""Reassemble validation rules from the three frozen draws and their source/target evidence."""
import csv,json,collections
from pathlib import Path
root=Path(__file__).parent
def rule(x,r):
 d=x.get('details',{});m=x['message']
 if x['code']=='missing_plural_category':
  if 'base' in d:return 'i18next suffix coverage'
  if 'variable' in d:return 'ICU categories'
  if 'required' in d:return 'Map categories'
  if 'Missing ICU' in m:return 'Missing ICU expression'
  if 'vue-i18n pipe' in m:return 'Vue collapsed plural'
  return 'Plural map replaced by scalar'
 if x['code']!='placeholder_mismatch':return x['code']
 if 'extra' in d:return 'Vue pipe names' if r['has_pipe']=='1' else 'Placeholder names'
 if 'expectedType' in d:return 'ICU argument type'
 if 'expected' in d:return 'Occurrence count'
 if 'branch' in d:return 'Vue branch omissions'
 if 'variant' in d:return 'Variant omissions' if 'missing' in d else 'Variant additions'
 if 'Stray' in m:return 'Vue stray pipe'
 if 'Linked message' in m:return 'Vue linked references'
 assert 'i18next nest' in m,m
 return 'i18next nesting'
a=collections.defaultdict(collections.Counter)
for i in range(1,4):
 for x,r in zip(json.load(open(root/f'draw{i}.json'))['sample'],csv.DictReader(open(root/f'review{i}.csv')),strict=True):
  assert x['id']==r['id']
  a[rule(x,r)][r['verdict']]+=1
with open(root/'rules.csv','w') as f:
 w=csv.writer(f,lineterminator='\n')
 w.writerow(['Rule','Reviewed','Real','False','Unsure','False share','Default'])
 for k,v in sorted(a.items()):
  rate=v['false alarm']/v.total()
  w.writerow([k,v.total(),v['real bug'],v['false alarm'],v['unsure'],f'{rate:.2%}','warning' if rate>.05 or not v['real bug'] else 'error'])
