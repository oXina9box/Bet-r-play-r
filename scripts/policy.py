import re, sys, subprocess, os
source,target,title,body,base,head=sys.argv[1:]
def require(ok,msg):
    if not ok: sys.exit(msg)
task=re.fullmatch(r'(task|rollback)/(CU-[a-zA-Z0-9]+)-[a-z0-9]+(?:-[a-z0-9]+)*',source)
promotion=(source,target) in [('dev','staging'),('staging','production')]
require(promotion or (task and (target=='dev' if task[1]=='task' else target in ('staging','production'))),'Invalid branch path')
ids=set(re.findall(r'\bCU-[a-zA-Z0-9]+\b',title))
require(ids and ids<=set(re.findall(r'\bCU-[a-zA-Z0-9]+\b',body)),'Missing task reference')
if task:
    require(ids=={task[2]},'Wrong task ID')
    logs=subprocess.check_output(['git','log','--format=%B%x00',base+'..'+head],text=True).split('\0')
    require(any(x.strip() for x in logs),'No commits')
    for msg in logs:
        if msg.strip(): require(re.search(r'\b'+task[2]+r'\b',msg),'Commit missing task ID')
removed=subprocess.check_output(['git','diff','--no-renames','--diff-filter=D','--name-only',base+'...'+head,'--','tests/non-negotiables'])
require(not removed,'Protected test removed')
print('Branch and references passed')
