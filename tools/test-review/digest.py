#!/usr/bin/env python3
"""digest.py <analysis.json> <path prefix> [--flags]  -> compact digest of each test under the path prefix"""
import json, sys, re, collections
a=json.load(open(sys.argv.pop(1)))
WEAK={'toBeDefined','toBeTruthy','toBeFalsy'}
def weak(e):
    if e['m'] in WEAK:
        if re.search(r'\b(get|find|getAll|findAll)(By|AllBy)\w+\(', e['arg']) and e['m']=='toBeTruthy': return False
        return True
    if e['m'] in ('toBeNull','toBeUndefined') and 'not' in e['chain']: return True
    if e['m']=='toThrow' and 'not' in e['chain']: return True
    return False
def flags(f,t):
    fl=[]
    ex=t['exps']
    if not ex:
        hs=[c for c in t['calls'] if c in f['helpers']]
        fl.append('HELPER:'+','.join(hs) if hs else 'NOEXP')
    elif all(weak(e) for e in ex): fl.append('WEAKONLY')
    for e in ex:
        if ('resolves' in e['chain'] or 'rejects' in e['chain']) and not e['awaited']: fl.append('UNAWAITED@%d'%e['l'])
        if e['m'] in ('toBe','toEqual') and re.fullmatch(r'[A-Z][A-Z0-9_]*(\.\w+)*', e['arg']) and re.fullmatch(r'"[^"]*"|`[^`]*`', e['margs'] or ''): fl.append('CONSTCOPY@%d'%e['l'])
        if e['arg'].strip()==(e['margs'] or '').strip() and e['arg']: fl.append('SAME@%d'%e['l'])
    if t['dyn']: fl.append('DYN')
    return fl
def summ(t):
    c=collections.Counter()
    for e in t['exps']:
        m=('not.' if 'not' in e['chain'] else '')+e['m']
        if e['m']=='toBeTruthy' and re.search(r'\b(get|find)(All)?By\w+\(', e['arg']): m='getBy✓'
        if e['m'] in('toBeNull',) and re.search(r'queryBy\w+\(', e['arg']): m='queryBy∅'
        c[m]+=1
    return ' '.join(f'{k}{"·"+str(v) if v>1 else ""}' for k,v in c.most_common())
pref=sys.argv[1]; only=len(sys.argv)>2
for f in a:
    if not f['file'].startswith(pref): continue
    n=sum(t['n'] for t in f['tests'])
    extra=[]
    if f['env']=='jsdom': extra.append('jsdom')
    if f['rawImports'] or f['globRaw']: extra.append('raw:'+','.join(x.split('/')[-1] for x in f['rawImports']))
    if f['viMock']: extra.append('vi.mock·%d'%f['viMock'])
    if f['realTimers']: extra.append('realTimer·%d'%f['realTimers'])
    if f['readFile']: extra.append('readFile')
    lines=[]
    for t in f['tests']:
        fl=flags(f,t)
        if only and not [x for x in fl if x!='DYN']: continue
        each=f" [each×{t['n']}{'?' if t['dyn'] else ''}]" if t['each'] or t['n']>1 else ''
        lines.append(f"{t['l']}{each} {t['title'][:110]} :: {summ(t)}{' !'+' !'.join(fl) if fl else ''}")
    if only and not lines: continue
    print(f"## {f['file']} ({f['lines']}L, {len(f['tests'])}t/{n}x) {' '.join(extra)}")
    print('\n'.join(lines))
