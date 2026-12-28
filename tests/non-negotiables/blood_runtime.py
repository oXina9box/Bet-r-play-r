"""Guard the Blood cutover boundary without inspecting runtime data."""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
RULES = {"BIG", "SMALL", "PLAYER", "BANKER", "Martingale", "recovery", "nextBet"}
REQUIRED_DIRS = {
    "apps", "libs", "tools", "web", "tests", "scripts", ".hallmark", ".tastemaker",
}
RUNTIME_DIRS = {"data", "live results"}


def fail(message):
    sys.exit(message)


def main():
    for name in ("workspace.blood", "package.lock"):
        path = ROOT / name
        if path.is_symlink() or not path.is_file() or not path.stat().st_size:
            fail(f"Missing or invalid Blood control: {name}")
    for name in REQUIRED_DIRS:
        path = ROOT / name
        if path.is_symlink() or not path.is_dir():
            fail(f"Missing or invalid root-layout directory: {name}")
    for name in RUNTIME_DIRS:
        path = ROOT / name
        if path.is_symlink() or (path.exists() and not path.is_dir()):
            fail(f"Invalid runtime directory path: {name}")
    ignored = (ROOT / ".gitignore").read_text(encoding="utf-8").splitlines()
    if not RUNTIME_DIRS <= {line.rstrip("/") for line in ignored}:
        fail("Runtime data directories must remain ignored by Git")
    for name in ("design.md", "tokens.css"):
        path = ROOT / name
        if path.is_symlink() or not path.is_file():
            fail(f"Missing root design artifact: {name}")
    for parent in (ROOT / "apps", ROOT / "libs"):
        if any(p.is_file() and p.suffix == ".js" for p in parent.rglob("*.js")):
            fail(f"JavaScript is not allowed under {parent.relative_to(ROOT)}")
    bridge = ROOT / "web/bridge.js"
    if not bridge.is_file():
        fail("Missing web/bridge.js")
    source = bridge.read_text(encoding="utf-8")
    found = sorted(rule for rule in RULES if rule.casefold() in source.casefold())
    if found:
        fail("Browser bridge contains game-rule identifiers: " + ", ".join(found))
    print("Blood runtime contract passed")


if __name__ == "__main__":
    main()
