#!/usr/bin/env bash
# Compare two cold boots on the same QEMU. Run after building the current
# guest and outputs/count.so. Keep the old tree out of the working copy.
set -euo pipefail
cd "$(dirname "$0")/.."
baseline=3453d404ddf4d8e31fad284afd87f6ac745adc32
export SHEET_CC="${SHEET_CC:-$PWD/outputs/zig-x86_64-linux-0.14.1/zig}"
dir=$(mktemp -d "$PWD/outputs/baseline.XXXXXXXX")
trap 'rm -rf -- "$dir"' EXIT
git archive "$baseline" | tar -x -C "$dir"
mkdir -p "$dir/outputs" "$dir/tools"
cp outputs/count.so "$dir/outputs/"
cp play.mjs frame.mjs elf.mjs "$dir/"
cp tools/profile.mjs "$dir/tools/"
(
  cd "$dir"
  # Give both versions the same timing switch. Leave old rendering, memory,
  # locking, framebuffer delivery and the kernel as they were.
  sed -i '/#include "doom\/doomstat.h"/a #include "doom/d_loop.h"' sys/port.c
  sed -i 's/trace=1;/trace=1;if(!strcmp(argv[i],"-step"))singletics=true;/' sys/port.c
  sed -i 's/if (gamestate != wipegamestate)/if (gamestate != wipegamestate \&\& !M_CheckParm("-step"))/' sys/doom/d_main.c
  node build.mjs doom
  node build.mjs build
  node play.mjs count
)
cp "$dir/outputs/rv/profile.json" outputs/rv/baseline.json
node play.mjs count
node <<'JS'
const assert = require('node:assert/strict')
const old = require('./outputs/rv/baseline.json')
const current = require('./outputs/rv/profile.json')
assert.equal(old.command,current.command)
assert.equal(old.rows.length,13)
for (const key of ['ticks','rgbaSha256']) {
  assert.deepEqual(current.rows.map(r=>r[key]),old.rows.map(r=>r[key]),key)
}
function delta(before,after) {
  return {before, after, 'reduction (%)':(100*(1-after/before)).toFixed(1)}
}
console.log('Matched all 13 frame hashes and tick counts')
console.table({
  shell:delta(old.shell.total,current.shell.total),
  launch:delta(old.rows[0].instructions,current.rows[0].instructions),
  later:delta(old.mean,current.mean)
})
JS
