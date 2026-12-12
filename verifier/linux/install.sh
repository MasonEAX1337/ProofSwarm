#!/bin/sh
set -eu
version=$1
prefix=$2
arch=$(dpkg --print-architecture)
case "$version/$arch" in
  4.19.0/arm64) digest=f19136d56bc3a5dc9af21edc88e64256c192d3f42c3e872dbeb30e392d7ad206 ;;
  4.19.0/amd64) digest=6fe3ce97a58f44e2b3567d455b994eacec5bfe9ae7774f2a573444480ba813fe ;;
  4.33.1/arm64) digest=f7353a8b2a8741c84558523e450556f9a1c45e3cafcf54399ce68c6a24c55f07 ;;
  4.33.1/amd64) digest=890afd185370f85666025b883914ab4f4b339136f8c96167b69cfb62aecaf235 ;;
  *) echo "Unsupported Linux Lean release: $version/$arch" >&2; exit 1 ;;
esac
suffix=linux
if [ "$arch" = arm64 ]; then suffix=linux_aarch64; fi
if [ ! -d "$prefix" ]; then
  url="https://github.com/leanprover/lean4/releases/download/v$version/lean-$version-$suffix.tar.zst"
  tmp=$(mktemp -d "$prefix.tmp.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  curl -fsSL --retry 4 "$url" -o "$tmp/lean.tar.zst"
  echo "$digest  $tmp/lean.tar.zst" | sha256sum -c -
  tar --zstd -xf "$tmp/lean.tar.zst" -C "$tmp"
  mv "$tmp/lean-$version-$suffix" "$prefix"
fi
"$prefix/bin/lean" --version | grep -F "Lean (version $version,"
