"""Compare a private review against the committed diff. Run from repository root."""
import json, subprocess, sys
def git(*args):
    return subprocess.check_output(['git',*args])
def check(ok):
    if not ok: raise ValueError
def strings(xs):
    return isinstance(xs,list) and all(type(x)==str and x.strip() for x in xs)
def main():
    base=sys.argv[1]
    sha=git('rev-parse','HEAD').decode().strip()
    start=git('rev-parse','--verify','--end-of-options',base+'^{commit}').decode().strip()
    doc=json.load(sys.stdin)
    check(doc['head']==sha and doc['base']==start and not git('status','--porcelain'))
    changed=set(git('diff','--no-renames','--name-only','-z',start+'...'+sha).decode().split('\0'))-{''}
    ids=doc['approved']
    check(changed and strings(ids) and ids and len(ids)==len(set(ids)))
    seen=set()
    mapped=set()
    passed=0
    for r in doc['reviews']:
        check(r['id'] in ids and r['id'] not in seen)
        seen.add(r['id'])
        check(strings(r['paths']) and r['paths'] and set(r['paths'])<=changed)
        mapped.update(r['paths'])
        check(strings([r['reviewer'],r['evidence']]) and r['status'] in ['pass','partial','fail'])
        passed+=r['status']=='pass'
    check(strings(doc['drift']))
    print(json.dumps(dict(head=sha,passed=passed,total=len(ids),missing=sorted(set(ids)-seen),
        unmapped=sorted(changed-mapped),drift=doc['drift'],
        rework=[r['id'] for r in doc['reviews'] if r['status']!='pass'])))
    return int(passed!=len(ids) or changed!=mapped or bool(doc['drift']))
if __name__=='__main__':
    try: sys.exit(main())
    except (IndexError,KeyError,TypeError,ValueError,subprocess.CalledProcessError):
        sys.exit('Blocked: check revisions, clean tree and review data.')
