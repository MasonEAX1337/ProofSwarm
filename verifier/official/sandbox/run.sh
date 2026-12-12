#!/bin/bash
set -eu
git config --global --add safe.directory '*'
if [[ -n "${PROOFSWARM_CHECKSUMS:-}" ]]; then
  # Docker Desktop has its own copy of the pinned files. Check the bytes the
  # worker will actually use, independently of the dashboard's local snapshot.
  (cd /pinned && sha256sum --check --status - <<< "$PROOFSWARM_CHECKSUMS")
  test "$(git -C /template rev-parse HEAD)" = "$PROOFSWARM_FC"
  test "$(git -C /template/.lake/packages/mathlib rev-parse HEAD)" = "$PROOFSWARM_MATHLIB"
  test -f /template/.lake/build/lib/lean/FormalConjecturesUtil.olean
fi
if [[ "$1" = "--version" ]]; then
  lean --version
  exit
fi
export OMA_FC=/tmp/fc OMA_FC_TEMPLATE=/template OMA_FC_SHARED_SOURCES=1
mkdir -p fc/.lake proofs statements
ln -s /template/.git /template/FormalConjectures{,Util,ForMathlib} fc/
ln -s /template/.lake/packages fc/.lake/
ln -s /pinned/{reductions,data,tools} .
file="proofs/$1.lean"
cat > "$file"
set +e
bash tools/check.sh "$file" verdict.json
rc=$?
cat verdict.json
exit "$rc"
