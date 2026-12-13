# The benchmark never imports the dataset or exposes a proof file to Lean.
set -eu
git config --global --add safe.directory '*'
if [[ -n "${PROOFSWARM_CHECKSUMS:-}" ]]; then
  (cd /pinned && sha256sum --check --status - <<< "$PROOFSWARM_CHECKSUMS")
fi
test "$(git -C /template rev-parse HEAD)" = "$1"
test "$(git -C /template/.lake/packages/mathlib rev-parse HEAD)" = "$2"
test "$(cat /template/lean-toolchain)" = "$3"
test -f /template/.lake/packages/mathlib/.lake/build/lib/lean/Mathlib.olean
test "$(lean --version | cut -d, -f1)" = "Lean (version ${3##*:v}"
export LEAN_PATH=/template/.lake/packages/mathlib/.lake/build/lib/lean
for path in /template/.lake/packages/*/.lake/build/lib/lean; do
  LEAN_PATH="$LEAN_PATH:$path"
done
cat > Helper.lean
exec lean --json -DautoImplicit=false -DrelaxedAutoImplicit=false Helper.lean
