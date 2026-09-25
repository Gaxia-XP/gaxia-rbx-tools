#!/usr/bin/env python3
"""
check_model.py — deterministic structural grader for a roblox-game-builder balancing.xlsx.

Closes the "fake the spreadsheet" loophole: an agent CANNOT pass with prose, a task
checklist, or a workbook of trivial `=B1` copies. Run it as the Step-2 exit gate and
paste its PASS output. A self-attested "I recomputed and it matches" is NOT sufficient —
openpyxl can't evaluate formulas, so recompute only catches transcription; THIS catches
fake structure. Run both.

Usage:  py check_model.py <path-to-balancing.xlsx>
Exit 0 = PASS, 1 = FAIL, 2 = usage/load error. Prints per-sheet counts + reasons.
Requires openpyxl (the `py` interpreter has it; plain `python` may not).
"""
import re
import sys

try:
    import openpyxl
except ImportError:
    print("openpyxl not available — run with the `py` interpreter, not plain `python`.")
    sys.exit(2)

OP = re.compile(r"[+\-*/]")                                  # arithmetic operator
FUNC = re.compile(r"[A-Z]+\(")                               # a function call e.g. IF( SUM(
CROSS = re.compile(r"(?:'[^']+'|[A-Za-z0-9_]+)!\$?[A-Z]+\$?\d+")  # =Sheet!Cell cross-sheet ref
SINGLE = re.compile(r"^=\s*\$?[A-Z]+\$?\d+\s*$")            # bare same-sheet single-cell copy =B1


def analyze(path):
    wb = openpyxl.load_workbook(path, data_only=False)
    sheets = {}
    for ws in wb.worksheets:
        f = trivial = cross = verdict = 0
        for row in ws.iter_rows():
            for c in row:
                v = c.value
                if isinstance(v, str) and v.startswith("="):
                    f += 1
                    if CROSS.search(v):
                        cross += 1
                    elif SINGLE.match(v) or (not OP.search(v) and not FUNC.search(v)):
                        trivial += 1            # no math, no function, not a cross-link
                    if "IF(" in v.upper():
                        verdict += 1
        sheets[ws.title] = dict(formulas=f, trivial=trivial, cross=cross, verdict=verdict)
    return sheets


def grade(path):
    sheets = analyze(path)
    names = list(sheets.keys())
    tf = sum(s["formulas"] for s in sheets.values())
    tc = sum(s["cross"] for s in sheets.values())
    tt = sum(s["trivial"] for s in sheets.values())
    tv = sum(s["verdict"] for s in sheets.values())
    prog = next((n for n in names if "prog" in n.lower()), None)
    prog_cross = sheets.get(prog, {}).get("cross", 0) if prog else 0

    fails = []
    if len(sheets) < 4:
        fails.append("need >=4 sheets, found %d (%s)" % (len(sheets), names))
    if tf < 12:
        fails.append("need >=12 formula cells, found %d (a real model, not a few)" % tf)
    if tc < 2:
        fails.append("need >=2 cross-sheet links (=Sheet!Cell); found %d -- sheets aren't wired" % tc)
    if prog and prog_cross < 1:
        fails.append("progression sheet '%s' has 0 cross-sheet links -- earn/session must pull from Economy" % prog)
    if tv < 1:
        fails.append("need >=1 IF()-based verdict cell (PASS/RE-TUNE)")
    if tf and tt / tf > 0.5:
        fails.append("%d/%d formulas are trivial (=B1 copies, no math) -- this is a fake model" % (tt, tf))

    print("=== balancing.xlsx structural grade: %s ===" % path)
    for n, s in sheets.items():
        print("  %-22s formulas=%-3d cross-sheet=%-2d trivial=%-2d verdict(IF)=%d"
              % (n[:22], s["formulas"], s["cross"], s["trivial"], s["verdict"]))
    print("  TOTAL formulas=%d cross-sheet=%d trivial=%d verdict=%d" % (tf, tc, tt, tv))
    if fails:
        print("\nFAIL:")
        for x in fails:
            print("  - " + x)
        return 1
    print("\nPASS -- real, wired, non-trivial model.")
    return 0


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("usage: py check_model.py <balancing.xlsx>")
        sys.exit(2)
    try:
        sys.exit(grade(sys.argv[1]))
    except Exception as e:  # noqa: BLE001 — a load/parse failure IS a fail
        print("FAIL: could not open/grade %s: %s" % (sys.argv[1], e))
        sys.exit(1)
