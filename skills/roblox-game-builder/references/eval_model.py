#!/usr/bin/env python3
"""
eval_model.py — independent, dependency-free formula ORACLE for a balancing.xlsx.

openpyxl stores no cached formula results, so an agent "recompute" is circular (it re-derives
a cell from the same formula text + same intent). This evaluates the formula GRAPH
deterministically from the INPUT cells — a separate engine, not the builder's claim — and
prints the verdict cells' computed values (or every formula with --show-all). No LibreOffice,
no pip. Pair with check_model.py (structure) for a real, non-circular Step-2 gate.

Usage:  py eval_model.py <balancing.xlsx> [--show-all]
Subset handled: + - * / ( ), cell refs (incl. $abs and 'Sheet'!Cell cross-sheet),
comparisons (< > <= >= = <>), & concatenation (numbers auto-coerced, like Excel), and
IF/AND/OR/NOT/MAX/MIN/ROUND/ABS/INT/SUM/LEN/TEXT. Prints WARN (and exits 1) for any formula
it cannot evaluate — gaps are visible, not silent. Output is forced UTF-8 (Windows-safe).
"""
import re
import sys

try:
    sys.stdout.reconfigure(encoding="utf-8")  # so unicode verdict strings don't crash cp1252 consoles
except Exception:
    pass

try:
    import openpyxl
except ImportError:
    print("openpyxl not available — run with `py`, not plain `python`.")
    sys.exit(2)

REF = re.compile(r"(?:(?P<sheet>'[^']+'|[A-Za-z_][A-Za-z0-9_]*)!)?\$?(?P<col>[A-Z]{1,3})\$?(?P<row>[0-9]+)")


def _xs(x):
    """Excel-style string coercion of a value."""
    if isinstance(x, CV):
        x = x.v
    if isinstance(x, float) and x.is_integer():
        x = int(x)
    return str(x)


class CV:
    """Cell value wrapper: arithmetic stays numeric; `&`/`+` with a string concatenates
    (coercing numbers to text, as Excel does). Comparisons return plain bools."""
    __slots__ = ("v",)

    def __init__(self, v):
        self.v = v.v if isinstance(v, CV) else v

    @staticmethod
    def _n(o):
        return o.v if isinstance(o, CV) else o

    def __add__(s, o):
        a, b = s.v, CV._n(o)
        return _xs(a) + _xs(b) if (isinstance(a, str) or isinstance(b, str)) else CV(a + b)

    def __radd__(s, o):
        a, b = CV._n(o), s.v
        return _xs(a) + _xs(b) if (isinstance(a, str) or isinstance(b, str)) else CV(a + b)

    def __sub__(s, o): return CV(s.v - CV._n(o))
    def __rsub__(s, o): return CV(CV._n(o) - s.v)
    def __mul__(s, o): return CV(s.v * CV._n(o))
    def __rmul__(s, o): return CV(CV._n(o) * s.v)
    def __truediv__(s, o): return CV(s.v / CV._n(o))
    def __rtruediv__(s, o): return CV(CV._n(o) / s.v)
    def __neg__(s): return CV(-s.v)
    def __abs__(s): return CV(abs(s.v))
    def __round__(s, n=0): return CV(round(s.v, n))
    def __float__(s): return float(s.v)
    def __int__(s): return int(s.v)
    def __lt__(s, o): return s.v < CV._n(o)
    def __le__(s, o): return s.v <= CV._n(o)
    def __gt__(s, o): return s.v > CV._n(o)
    def __ge__(s, o): return s.v >= CV._n(o)
    def __eq__(s, o): return s.v == CV._n(o)
    def __ne__(s, o): return s.v != CV._n(o)
    def __bool__(s): return bool(s.v)
    def __repr__(s): return repr(s.v)


def _text(v, fmt):
    try:
        f = float(v)
    except (TypeError, ValueError):
        return _xs(v)
    if fmt == "0":
        return str(int(round(f)))
    if fmt.startswith("0.") and set(fmt[2:]) <= {"0"}:
        return "%.*f" % (len(fmt) - 2, f)
    return _xs(v)


def _sum(*a):
    return CV(sum((x.v if isinstance(x, CV) else x) for x in a))


NS = {
    "IF": lambda c, a, b=False: a if c else b,
    "AND": lambda *a: all(a), "OR": lambda *a: any(a), "NOT": lambda x: not x,
    "MAX": max, "MIN": min, "ROUND": round, "ABS": abs, "INT": int,
    "SUM": _sum, "LEN": lambda x: len(_xs(x)), "TEXT": _text, "CV": CV,
    "TRUE": True, "FALSE": False, "__builtins__": {},
}


class Model:
    def __init__(self, path):
        self.wb = openpyxl.load_workbook(path, data_only=False)
        self.cache = {}
        self.busy = set()

    def raw(self, sheet, coord):
        try:
            return self.wb[sheet][coord].value
        except Exception:
            return None

    def evaluate(self, sheet, coord):
        key = (sheet, coord)
        if key in self.cache:
            return self.cache[key]
        if key in self.busy:
            raise ValueError("circular ref at %s!%s" % (sheet, coord))
        v = self.raw(sheet, coord)
        if not (isinstance(v, str) and v.startswith("=")):
            self.cache[key] = v
            return v
        self.busy.add(key)
        try:
            out = self._compute(v[1:], sheet)
        finally:
            self.busy.discard(key)
        self.cache[key] = out
        return out

    def _compute(self, expr, sheet):
        lits = []

        def stash(m):
            lits.append(m.group(0)[1:-1])
            return "\x00%d\x00" % (len(lits) - 1)

        s = re.sub(r'"[^"]*"', stash, expr)

        def sub(m):
            sh = m.group("sheet")
            sh = (sh[1:-1] if sh.startswith("'") else sh) if sh else sheet
            return "CV(%r)" % (self.evaluate(sh, m.group("col") + m.group("row")),)

        s = REF.sub(sub, s)
        s = s.replace("<>", "!=").replace("&", "+")
        s = re.sub(r"(?<![<>=!])=(?!=)", "==", s)
        s = re.sub(r"\x00(\d+)\x00", lambda m: repr(lits[int(m.group(1))]), s)
        out = eval(s, dict(NS))
        return out.v if isinstance(out, CV) else out


def run(path, show_all=False):
    m = Model(path)
    print("=== formula oracle: %s ===" % path)
    bad = 0
    for ws in m.wb.worksheets:
        printed = False
        for row in ws.iter_rows():
            for c in row:
                v = c.value
                if not (isinstance(v, str) and v.startswith("=")):
                    continue
                try:
                    val = m.evaluate(ws.title, c.coordinate)
                    verdict = "IF(" in v.upper()
                    if show_all or verdict:
                        if not printed:
                            print("  --- %s" % ws.title)
                            printed = True
                        out = round(val, 4) if isinstance(val, float) else val
                        print("    %s %s = %r" % ("verdict" if verdict else "       ", c.coordinate, out))
                except Exception as e:
                    bad += 1
                    print("    WARN %s!%s (%s): %s" % (ws.title, c.coordinate, v, e))
    print("  OK — oracle evaluated every formula" if bad == 0 else "  %d formula(s) WARN" % bad)
    return 1 if bad else 0


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        print("usage: py eval_model.py <balancing.xlsx> [--show-all]")
        sys.exit(2)
    sys.exit(run(args[0], show_all="--show-all" in sys.argv))
