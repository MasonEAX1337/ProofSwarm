# Internal subgoal worker, in the same restricted image as the final checker.
# Only a pinned direct import and fixed revision IDs arrive as arguments.
set -eu
git config --global --add safe.directory '*'
if [[ -n "${PROOFSWARM_CHECKSUMS:-}" ]]; then
  (cd /pinned && sha256sum --check --status - <<< "$PROOFSWARM_CHECKSUMS")
fi
test "$(git -C /template rev-parse HEAD)" = "$2"
test "$(git -C /template/.lake/packages/mathlib rev-parse HEAD)" = "$3"
test "$(cat /template/lean-toolchain)" = "$4"
mkdir -p fc/.lake
ln -s /template/.git /template/FormalConjectures{,Util,ForMathlib} fc/
ln -s /template/.lake/packages fc/.lake/
find /template -mindepth 1 -maxdepth 1 ! -type d -exec cp -a -t fc -- {} +
cp -a /template/.lake/build fc/.lake/build
cd fc
cat > Helper.lean
lake build "$1" > /tmp/build.log 2>&1 || { tail -c 1500 /tmp/build.log >&2; exit 2; }
exec lake env lean --json -DautoImplicit=false -DrelaxedAutoImplicit=false Helper.lean
