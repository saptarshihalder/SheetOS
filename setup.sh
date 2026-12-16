#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v qemu-system-riscv64 >/dev/null; then
  sudo apt-get update -qq
  pkg=qemu-system-misc
  if apt-cache show qemu-system-riscv 2>/dev/null | grep '^Package: qemu-system-riscv$' >/dev/null; then pkg=qemu-system-riscv; fi
  sudo apt-get install -y --no-install-recommends "$pkg" curl xz-utils
fi
qemu-system-riscv64 --version
mkdir -p outputs
zig=outputs/zig-x86_64-linux-0.14.1
if [[ ! -x "$zig/zig" ]]; then
  curl --retry 4 --connect-timeout 20 --max-time 180 -fsSL "$(node -p "require('./pins.json').compiler.linux")" -o outputs/cc.tar.xz
  echo "$(node -p "require('./pins.json').compiler.linuxSha256")  outputs/cc.tar.xz" | sha256sum -c -
  tar -xJf outputs/cc.tar.xz -C outputs
fi
echo "1d7d43be501e67d927e415e0b8f3e29c3bf33075e859721816f652a526cac771  doom1.wad" | sha256sum -c -
node build.mjs doom
node build.mjs build
node oracle.mjs
node play.mjs
