#!/usr/bin/env python3
"""mut.py <source-file> <old> <new> <test-file...>
Apply one text replacement to the source (must match exactly once), run the test files with one worker, then restore the source with git."""
import subprocess, sys, os
APP=os.path.join(subprocess.check_output(['git','rev-parse','--show-toplevel'],text=True).strip(),'ss-assist-app')
src, old, new, *tests = sys.argv[1:]
p=os.path.join(APP,src)
if subprocess.run(['git','diff','--quiet','HEAD','--',p],cwd=APP).returncode: sys.exit('MUTATION NOT APPLIED: the source has uncommitted changes, and the restore would remove them')
s=open(p).read()
n=s.count(old)
if n!=1:
    print(f"MUTATION NOT APPLIED: {n} matches"); sys.exit(2)
open(p,'w').write(s.replace(old,new))
try:
    r=subprocess.run(['fish','-c','nvm use 22 >/dev/null; and pnpm vitest run --maxWorkers=1 '+' '.join(tests)],cwd=APP,capture_output=True,text=True,timeout=900)
    out=r.stdout+r.stderr
    import re
    fails=re.findall(r'^\s*(?:FAIL|×)\s+(.*)$',out,re.M)
    summ=[l for l in out.split('\n') if re.search(r'Test Files|^\s*Tests\s|Duration',l)]
    print('\n'.join(summ))
    seen=[]
    for f in fails:
        f=f.strip()[:200]
        if f not in seen: seen.append(f)
    print(f"{len(seen)} failing entries:"); print('\n'.join(seen[:int(os.environ.get('MUT_SHOW','12'))]))
    if not seen and 'passed' not in out: print(out[-1500:])
finally:
    subprocess.run(['git','checkout','--',p],cwd=APP)
    d=subprocess.run(['git','status','--porcelain'],cwd=APP,capture_output=True,text=True).stdout
    print('restored; git status:', d.strip() or 'clean')
