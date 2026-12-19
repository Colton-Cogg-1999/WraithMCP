"""Run with python3 draw.py ROUND POOL. POOL contains numbered check JSON outputs."""
from pathlib import Path
import json,hashlib,sys,collections
here=Path(__file__).resolve().parent
cases=json.loads((here/'../bench/catalogs.json').read_text())
rnd=int(sys.argv[1])
seed='Wraith-20261219-precision-v1-round-'+str(rnd)
def digest(s):return hashlib.sha256(s.encode()).hexdigest()
def identity(n,x):
 return digest(json.dumps([n,x.get('locale'),x.get('key'),x.get('file'),x['code'],x['message']],ensure_ascii=False))
used=set((here/'historical.txt').read_text().splitlines())
for i in range(1,rnd):
 used.update(r['id'] for r in json.loads((here/f'draw{i}.json').read_text())['sample'])
strata={};pop={}
excluded=set((here/'prior-keys.txt').read_text().splitlines()) if rnd>=4 else set()
def unseen(n,r):
 return digest(json.dumps([cases[n-1]['repo'],r.get('locale'),r.get('key')],ensure_ascii=False)) not in excluded
for n in (range(1,31) if rnd>=4 else [2,3,8,16,19,22,23,25,26,27,28]):
 data=json.loads((Path(sys.argv[2])/f'{n}.json').read_text())
 if data['r']['outcome']!='FAIL':continue
 pool=data['errors'];pop[n]=len(pool)
 assert all(r['severity']=='error' for r in pool)
 strata[n]=[(identity(n,r),j,r) for j,r in enumerate(pool) if identity(n,r) not in used and unseen(n,r)]
# Proportional allocation with cap and one guaranteed draw per nonempty stratum
assert sum(min(len(a),40) for a in strata.values())>=200, {n:len(a) for n,a in strata.items()}
take={n:int(bool(a)) for n,a in strata.items()}
while sum(take.values())<200:
 n=max((k for k,a in strata.items() if take[k]<min(40,len(a))),key=lambda k:len(strata[k])/(take[k]+1))
 take[n]+=1
rows=[]
for n,a in strata.items():
 for uid,j,x in sorted(a,key=lambda item:digest(seed+item[0]+str(item[1])))[:take[n]]:
  rows.append(dict(repo=n,index=j,id=uid,**x))
assert len(rows)==len({x['id'] for x in rows})==200
res=dict(seed=seed,total=pop,eligible={n:len(a) for n,a in strata.items()},allocation=take,sample=rows)
with (here/f'draw{rnd}.json').open('x') as f:json.dump(res,f,ensure_ascii=False,indent=2);f.write('\n')
print(seed,pop,res['eligible'],take)
