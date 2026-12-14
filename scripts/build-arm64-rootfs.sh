#!/usr/bin/env bash
set -Eeuo pipefail

# Build a minimal linux/arm64 core rootfs tarball for a distro.
# Usage:
#   scripts/build-arm64-rootfs.sh <distro>
#   scripts/build-arm64-rootfs.sh all
#   OUTPUT_DIR=output-rootfs scripts/build-arm64-rootfs.sh debian
# Output: $OUTPUT_DIR/<distro>-arm64-core.tar.gz  (default: output-rootfs/)

OUTPUT_DIR="${OUTPUT_DIR:-output-rootfs}"

ALL_DISTROS=(
  debian
  debian-sid
  ubuntu
  ubuntu-lts
  kali
  parrot
  blackarch
  arch
  manjaro
  void
  gentoo
  fedora
  almalinux
  rockylinux
  centos
  opensuse
  opensuse-leap
  oraclelinux
  amazonlinux
  alpine
  busybox
)

image_for() {
  case "$1" in
    debian)       echo "debian:bookworm-slim" ;;
    debian-sid)   echo "debian:sid-slim" ;;
    ubuntu)       echo "ubuntu:24.04" ;;
    ubuntu-lts)   echo "ubuntu:22.04" ;;
    kali)         echo "kalilinux/kali-rolling" ;;
    parrot)       echo "parrotsec/core" ;;
    blackarch)    echo "archlinux:base" ;;
    arch)         echo "menci/archlinuxarm:base" ;;
    manjaro)      echo "manjarolinux/base" ;;
    void)         echo "ghcr.io/void-linux/void-musl-full:latest" ;;
    gentoo)       echo "gentoo/stage3:arm64-openrc" ;;
    fedora)       echo "fedora:latest" ;;
    almalinux)    echo "almalinux:9-minimal" ;;
    rockylinux)   echo "rockylinux:9-minimal" ;;
    centos)       echo "quay.io/centos/centos:stream9-minimal" ;;
    opensuse)     echo "opensuse/tumbleweed:latest" ;;
    opensuse-leap) echo "opensuse/leap:15.6" ;;
    oraclelinux)  echo "oraclelinux:9-slim" ;;
    amazonlinux)  echo "amazonlinux:2023-minimal" ;;
    alpine)       echo "alpine:latest" ;;
    busybox)      echo "busybox:musl" ;;
    *) echo "unknown distro: $1" >&2; return 1 ;;
  esac
}

usage() {
  cat <<'EOF'
Usage: build-arm64-rootfs.sh <distro>|all

Distros:
  debian debian-sid ubuntu ubuntu-lts kali parrot blackarch arch manjaro
  void gentoo fedora almalinux rockylinux centos opensuse opensuse-leap
  oraclelinux amazonlinux alpine busybox

Env:
  OUTPUT_DIR   output directory (default: output-rootfs)
  ENGINE       container engine override: docker or podman
EOF
}

# Pick docker or podman.
ENGINE_NAME="${ENGINE:-}"
if [ -z "$ENGINE_NAME" ]; then
  if command -v docker >/dev/null 2>&1; then
    ENGINE_NAME="docker"
  elif command -v podman >/dev/null 2>&1; then
    ENGINE_NAME="podman"
  else
    echo "error: docker or podman not found in PATH" >&2
    exit 1
  fi
fi
case "$ENGINE_NAME" in
  docker|podman) ;;
  *)
    if command -v "$ENGINE_NAME" >/dev/null 2>&1; then
      ENGINE_BIN="$ENGINE_NAME"
      ENGINE_NAME="$(basename "$ENGINE_NAME")"
    else
      echo "error: unknown container engine: $ENGINE_NAME" >&2
      exit 1
    fi
    ;;
esac
ENGINE_BIN="${ENGINE_BIN:-$ENGINE_NAME}"

# Globals used by the EXIT trap. Locals are out of scope when an EXIT trap
# runs after a failure, so cleanup state must live in globals.
CURRENT_TMPDIR=""
CURRENT_CID=""

container_pull() {
  if [ "$ENGINE_NAME" = "docker" ]; then
    docker pull --platform linux/arm64 "$1"
  else
    podman pull --platform linux/arm64 "$1"
  fi
}

container_create() {
  if [ "$ENGINE_NAME" = "docker" ]; then
    docker create --platform linux/arm64 "$1" true
  else
    podman create --platform linux/arm64 "$1" true
  fi
}

container_export() {
  if [ "$ENGINE_NAME" = "docker" ]; then
    docker export "$1"
  else
    podman export "$1"
  fi
}

container_rm() {
  if [ "$ENGINE_NAME" = "docker" ]; then
    docker rm -f "$1" >/dev/null 2>&1 || true
  else
    podman rm -f "$1" >/dev/null 2>&1 || true
  fi
}

cleanup() {
  if [ -n "${CURRENT_CID:-}" ]; then
    container_rm "$CURRENT_CID"
    CURRENT_CID=""
  fi
  if [ -n "${CURRENT_TMPDIR:-}" ]; then
    rm -rf "$CURRENT_TMPDIR"
    CURRENT_TMPDIR=""
  fi
}
trap cleanup EXIT INT TERM

build_one() {
  local distro="$1"
  local image output tmpdir

  if ! command -v python3 >/dev/null 2>&1; then
    echo "error: python3 not found in PATH (needed to rewrite the exported tarball)" >&2
    return 1
  fi

  image="$(image_for "$distro")"
  mkdir -p "$OUTPUT_DIR"
  output="$OUTPUT_DIR/${distro}-arm64-core.tar.gz"
  tmpdir="$(mktemp -d)"
  CURRENT_TMPDIR="$tmpdir"
  CURRENT_CID=""

  # Rewrites the exported tar stream: replaces /etc/resolv.conf (file or
  # symlink) with a plain file containing 8.8.8.8 and 1.1.1.1, and copies
  # every other entry unchanged so ownership, modes (including setuid),
  # and device nodes from docker export are preserved exactly.
  cat > "$tmpdir/inject_resolv.py" <<'PY'
import io
import sys
import tarfile
import time

src, dst = sys.argv[1], sys.argv[2]
content = b"nameserver 8.8.8.8\nnameserver 1.1.1.1\n"
replaced = False


def resolv_info(name):
    info = tarfile.TarInfo(name)
    info.size = len(content)
    info.mode = 0o644
    info.mtime = int(time.time())
    info.uid = 0
    info.gid = 0
    info.uname = "root"
    info.gname = "root"
    info.type = tarfile.REGTYPE
    return info


with tarfile.open(src, "r|") as fin, tarfile.open(dst, "w|gz", compresslevel=6) as fout:
    for member in fin:
        name = member.name[2:] if member.name.startswith("./") else member.name
        if name == "etc/resolv.conf":
            if not replaced:
                fout.addfile(resolv_info(member.name), io.BytesIO(content))
                replaced = True
            continue
        if member.isreg():
            fout.addfile(member, fin.extractfile(member))
        else:
            fout.addfile(member)
    if not replaced:
        fout.addfile(resolv_info("./etc/resolv.conf"), io.BytesIO(content))
PY

  echo "==> $distro: $image (linux/arm64)"
  container_pull "$image"

  CURRENT_CID="$(container_create "$image")"
  echo "    container: $CURRENT_CID"

  # docker export / podman export the created container filesystem to a
  # tar file, then rewrite it as .tar.gz with resolv.conf injected. The
  # entries are never extracted to the local filesystem, so device nodes
  # and root ownership survive even when running as a non-root user.
  container_export "$CURRENT_CID" > "$tmpdir/rootfs.tar"
  python3 "$tmpdir/inject_resolv.py" "$tmpdir/rootfs.tar" "$output"

  cleanup

  echo "    wrote $output ($(stat -c%s "$output" 2>/dev/null || stat -f%z "$output") bytes)"
}

main() {
  if [ $# -ne 1 ]; then
    usage >&2
    exit 2
  fi
  case "$1" in
    -h|--help|help)
      usage
      exit 0
      ;;
    all)
      mkdir -p "$OUTPUT_DIR"
      for d in "${ALL_DISTROS[@]}"; do
        build_one "$d"
      done
      ;;
    *)
      # Validate before doing any heavy work.
      image_for "$1" >/dev/null
      build_one "$1"
      ;;
  esac
}

main "$@"
