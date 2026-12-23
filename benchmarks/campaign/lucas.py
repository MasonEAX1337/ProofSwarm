"""Suggest Lucas witnesses for bounded structural leads. Lean rechecks all claims."""
import json
import sys

import sympy

if sympy.__version__ != "1.14.0":
    raise RuntimeError("Expected SymPy 1.14.0")

nodes = {}


def visit(p):
    if p < 1000 or p in nodes:
        return True
    if not sympy.isprime(p):
        return False
    factors = sorted(sympy.factorint(p - 1, multiple=True))
    if len(factors) > 64 or not all(visit(int(q)) for q in sorted(set(factors))):
        return False
    for a in range(2, 1000):
        if all(pow(a, (p - 1) // int(q), p) != 1 for q in sorted(set(factors))):
            nodes[p] = dict(p=str(p), a=str(a), factors=list(map(str, factors)))
            return len(nodes) <= 80
    return False


bases = json.load(sys.stdin)
ok = all(visit(int(p)) for p in bases)
print(json.dumps(list(nodes.values()) if ok else None))
