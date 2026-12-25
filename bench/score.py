"""Share of words Tesseract reads correctly in each folder of images. The first folder holds truth.json.

    python3 bench/score.py bench/out/photos bench/out/clean
"""
import json,subprocess,sys,os,re
from concurrent.futures import ThreadPoolExecutor
def ocr(f,psm='3'): return subprocess.run(['tesseract',f,'-','--psm',psm,'--dpi','300'],capture_output=True,text=True,env={**os.environ,'OMP_THREAD_LIMIT':'1'}).stdout
def norm(t): return re.findall(r"[a-z0-9]+",t.lower())
def wer(a,b):
    d=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        p=d[0]; d[0]=i
        for j,y in enumerate(b,1): c=min(d[j]+1,d[j-1]+1,p+(x!=y)); p=d[j]; d[j]=c
    return d[-1]/max(1,len(a))
dirs=sys.argv[1:]; T=json.load(open(dirs[0]+'/truth.json'))
with ThreadPoolExecutor(2) as ex: res=list(ex.map(lambda a:(a[0],a[1],ocr(f'{a[0]}/{a[1]["name"]}.jpg')),[(d,t) for t in T for d in dirs]))
tot={d:0 for d in dirs}; row={}
for d,t,o in res: e=min(1,wer(norm(t['text']),norm(o))); tot[d]+=e; row.setdefault(t['name'],[]).append(f'{100*(1-e):.1f}')
for n,r in row.items(): print(n.ljust(20),*[x.rjust(7) for x in r])
print('mean words right'.ljust(20),*[f'{100*(1-tot[d]/len(T)):.1f}'.rjust(7) for d in dirs])
