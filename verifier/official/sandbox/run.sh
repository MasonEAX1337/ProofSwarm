#!/bin/bash
set -eu
if [[ "$1" = "--version" ]]; then
  lean --version
  exit
fi
export OMA_FC=/tmp/fc OMA_FC_TEMPLATE=/template OMA_FC_SHARED_SOURCES=1
mkdir -p fc/.lake proofs statements
ln -s /template/.git /template/FormalConjectures{,Util,ForMathlib} fc/
ln -s /template/.lake/packages fc/.lake/
ln -s /pinned/{reductions,data,tools} .
git config --global --add safe.directory '*'
file="proofs/$1.lean"
cat > "$file"
set +e
bash tools/check.sh "$file" verdict.json
rc=$?
cat verdict.json
exit "$rc"
