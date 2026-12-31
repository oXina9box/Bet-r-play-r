"""Check tracked and untracked working files."""
from pathlib import Path
import subprocess, re, sys
files = set(subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard','-z']).decode(errors='surrogateescape').split('\0')) - {''}
needed = ['scripts/direction.py','AGENTS.md','README.md','docs/operator-manual.md','docs/clickup.md','docs/blood.md','.githooks/pre-push',
          'scripts/gates.sh','scripts/project-checks.sh','scripts/policy.py','scripts/mirror.sh',
          'tests/non-negotiables/contract.py','tests/non-negotiables/blood_runtime.py',
          '.github/pull_request_template.md']
needed += [f'.agents/skills/{x}/SKILL.md' for x in
           'clickup-hygiene git-worktree dev-to-staging staging-to-production cos-escalation'.split()]
needed += [f'.github/workflows/{x}.yml' for x in ['gates','branch-policy','mirror-to-gitlab']]
for name in needed:
    p=Path(name)
    if name not in files or p.is_symlink() or not p.is_file() or not p.read_bytes().strip():
        sys.exit('Missing or invalid control: '+name)
if len(Path('AGENTS.md').read_text().splitlines())>30:
    sys.exit('AGENTS.md exceeds 30 lines')
bad = re.compile(r'(?i)(?:REQ-.*|ADD-.*|HANDOFF|exceptions)\.md|.*\.(?:pem|key|p12|pfx)|id_(?:rsa|ed25519)')
secret = re.compile(rb"""-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----|gh[pousr]_[\w]{20,}|github_pat_[\w]{30,}|glpat-[\w-]{16,}|AKIA[A-Z0-9]{16}|(?i:(?:password|api_key|access_token)\s*[:=]\s*["']?[a-z0-9_+/.-]{8,})""")
# Vendored Tesseract.js wasm-loader bundles embed base64/WASM blobs whose random
# bytes trip credential entropy rules; allowlist only those exact vendored assets.
vendored_allow = re.compile(r'^web/vendor/tesseract/.*\.wasm\.js$')
for name in sorted(files):
    p=Path(name)
    n=p.name.lower()
    if bad.fullmatch(n) or 'reports' in name.lower().split('/') or (n!='.env.example' and (n=='.env' or n.startswith('.env.'))):
        sys.exit('Private or restricted path: '+name)
    if p.is_symlink() or p.is_dir(): continue
    if vendored_allow.match(name) or secret.search(p.read_bytes()) is None: continue
    sys.exit('Possible credential in '+name+' (value withheld)')
print('Repository contract passed')
