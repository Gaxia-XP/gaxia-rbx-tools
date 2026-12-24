"""Runs every test file in this folder: python scripts/tests/run_all.py
Sets PYTHONDONTWRITEBYTECODE so no __pycache__ lands in the skill folder (it syncs over Google Drive), and fails
if one appears anyway."""
import os
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
skill = here.parents[1]
env = dict(os.environ, PYTHONDONTWRITEBYTECODE="1", PYTHONIOENCODING="utf-8")
failed = []
for f in sorted(here.glob("test_*.py")):
    r = subprocess.run([sys.executable, str(f)], env=env)
    if r.returncode:
        failed.append(f.name)
caches = sorted(str(p) for p in skill.rglob("__pycache__"))
if caches:
    failed.append(f"__pycache__ written: {', '.join(caches)}")
print("ALL TESTS PASSED" if not failed else f"FAILED: {', '.join(failed)}")
sys.exit(1 if failed else 0)
