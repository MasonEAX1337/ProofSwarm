#!/bin/sh
set -eu
/install-lean 4.33.1 /app/.data/mathlib/lean
node verifier/official/run.ts setup
# curl creates private directories and the Mathlib cache has owner-only files.
# These public inputs must be readable by the unprivileged, read-only worker.
chmod -R a+rX .data/mathlib/fc .data/mathlib/oma
