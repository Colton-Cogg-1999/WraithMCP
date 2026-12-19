"""Compute descriptive Wilson and simultaneous stratified finite-population intervals."""
import csv,json,math
from pathlib import Path
from collections import Counter
root=Path(__file__).resolve().parent

def interval(N,n,x,alpha):
    # Invert the two one-sided exact hypergeometric tests in each stratum.
    if N==n:return x,x
    def lower(x):
        lo,hi=x,N-n+x
        while lo<hi:
            mid=(lo+hi)//2
            tail=sum(math.comb(mid,j)*math.comb(N-mid,n-j) for j in range(x,n+1))/math.comb(N,n)
            if tail>=alpha/2:hi=mid
            else:lo=mid+1
        return lo
    return lower(x),N-lower(n-x)

seen=set();keys=set()
for rnd in (1,2,3,4):
    draw=json.loads((root/f'draw{rnd}.json').read_text())
    with (root/f'review{rnd}.csv').open() as f:rows=list(csv.DictReader(f))
    ids=[r['id'] for r in rows]
    assert len(set(ids))==len(ids)==200 and not seen.intersection(ids)
    assert ids==[x['id'] for x in draw['sample']]
    assert all(r['verdict'] in ('false alarm','real bug','unsure') and r['reason'] and r['source'] and r['target'] for r in rows)
    seen.update(ids)
    current={(r['repo'],r['locale'],r['key'])for r in rows}
    c=Counter(r['verdict'] for r in rows)
    p=c['false alarm']/200
    z=1.95996398454
    radius=z*math.sqrt(p*(1-p)/200+z*z/(4*200**2))
    wilson=[(p+z*z/400+s*radius)/(1+z*z/200)for s in (-1,1)]
    total=sum(draw['eligible'].values())
    strata=[(k,n) for k,n in draw['allocation'].items() if n]
    assert max(n for k,n in strata)<=40
    estimates=[]
    for include_unsure in (False,True):
        lo=hi=hat=0
        for k,n in strata:
            N=draw['eligible'][k]
            x=sum(r['verdict']=='false alarm' or (include_unsure and r['verdict']=='unsure')
                  for r,d in zip(rows,draw['sample']) if str(d['repo'])==k)
            l,h=interval(N,n,x,.05/len(strata))
            lo+=l;hi+=h;hat+=x*N/n
        estimates.append([100*t/total for t in (hat,lo,hi)])
    print(rnd,sum(draw['total'].values()),total,c,'raw %',100*p,'Wilson',*[round(100*v,2) for v in wilson],
          'weighted % and 95% bounds',[[round(v,2)for v in triple]for triple in estimates],
          'same key as earlier, different diagnostic',len(keys&current))
    keys.update(current)
# Sensitivity to different diagnostics on the same translation.
previous=set()
for rnd in (1,2,3,4):
    with (root/f'review{rnd}.csv').open() as f: rows=list(csv.DictReader(f))
    def key(r):return r['repo'],r['locale'],r['key']
    fresh=[r for r in rows if key(r) not in previous]
    previous.update(key(r) for r in rows)
    print(rnd,'excluding prior locale/key pairs',len(fresh),Counter(r['verdict'] for r in fresh))
