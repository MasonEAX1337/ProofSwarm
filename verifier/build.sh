#!/bin/sh
set -eu
here=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
cd "$here/.."
if [ "$(uname -s)" = Darwin ]; then
  docker build -f "$here/linux/Dockerfile" --target std -t proofswarm-lean:4.19.0 "$here"
else
  lean="${LEAN_BIN:-lean}"
  if [ -z "${LEAN_BIN:-}" ] && [ -x "$HOME/.local/lean-4.19.0-linux/bin/lean" ]; then
    lean="$HOME/.local/lean-4.19.0-linux/bin/lean"
  fi
  export ELAN_TOOLCHAIN=leanprover/lean4:v4.19.0
  "$lean" --version | grep -F 'Lean (version 4.19.0,'
  prefix=$("$lean" --print-prefix)
  docker build --build-arg PROOFSWARM_DEBIAN_REGISTRY -t proofswarm-lean:4.19.0 -f "$here/Dockerfile" "$prefix"
fi
docker run --rm --network none --read-only -i proofswarm-lean:4.19.0 < lean/Replay.lean
