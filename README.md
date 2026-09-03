# SheetOS

A preemptive operating system and a real DOOM engine running inside Google Sheets.

No Apps Script executes anything. The spreadsheet is the computer.

[Boot an editable online copy](https://docs.google.com/spreadsheets/d/1_MsF1MPjYGFzW7A5x2qgigCx2hwsgCFlxndicw1--UI/copy)

## v0.6

`CORE!B8` is a sheets32 feedback CPU. Google Sheets iterative calculation feeds the packed machine state back into the formula, one instruction at a time. It has user/kernel mode, traps, timer interrupts, packed PCBs, context switches, preemptive scheduling, writable memory, syscalls, `fork`, a terminal and live hardware views.

`WVM!B2` is a second feedback CPU. It executes the actual 311,507-byte wasmdoom binary as 67,512 decoded WebAssembly instructions across 703 functions. Its 39.2 MiB byte-addressable memory is packed into checkpoint pages plus 512 circular write-back banks. The DOOM tab reads the engine's real 320x200 framebuffer and renders an 80x50 monitor.

The workbook starts from a byte-for-byte verified post-boot checkpoint so it does not spend 41.7 million spreadsheet micro-operations initializing the engine. Every input and game tick after that is interpreted by formulas from the embedded executable.

This is a real formula-executed preemptive microkernel and VM prototype, not a complete Unix. The shell command table, filesystem writes, pipes, address spaces and process ABI are still deliberately small.

## Shell

Edit `TERMINAL!B5`. Reset `RUN` to `0`, then `1`, when repeating a command.

```text
help
boot
uname -a
ps
ls
cat /proc/cpuinfo
cat /proc/meminfo
demo
pipe demo
./hello
./fib
./getpid
./forktest
./memtest
./priv
pkg install doom
doom
```

`demo` starts two independently scheduled user programs. Timer interrupts save their contexts and their writes interleave. `./forktest` creates another PCB. `./priv` traps an illegal privileged instruction.

## DOOM

Open `DOOM` and:

1. click the `POWER` checkbox;
2. choose `ENTER`, `UP`, `DOWN`, `LEFT`, `RIGHT`, `CTRL`, `SPACE`, or `ESC` from `INPUT`;
3. click the `STEP` checkbox repeatedly.

Every STEP toggle commits one 384-micro-operation quantum, preserving the live PC, call stack, locals and RAM overlay. Keep clicking until the queued `keydown -> wasmdoom_tick -> keyup` sequence finishes and `FRAMES` advances. It is intentionally, spectacularly slow.

Use **File -> Settings -> Calculation**, turn iterative calculation on, set maximum iterations to `10`, and threshold to `0.0001`.

## What is in the workbook

- `TERMINAL`, `CPU`, `TASKS`, `MEMORY`: machine views
- `CORE`, `ROM`, `SOURCE`, `KERNEL`: sheets32 CPU and OS
- `FS`: executable, device, proc and package inodes
- `DOOM`: controls and framebuffer
- `WVM`, `WASM`, `TYPE`, `TABLE`, `CODE`: wasm32 machine
- `RAM`, `IMAGE`: packed write-back memory and boot image
- `LICENSE`: hashes, source revisions and notices

## Verification

- sheets32: 25 kernel/assembler/process regression checks
- wasmdoom: the reference interpreter and native WebAssembly produce the same framebuffer checksum and event count after five ticks
- checkpoint: the bytes exported into `IMAGE` hash to the same SHA-256 as native engine memory
- workbook: 19 sheets, 67,512 instructions, 703 functions, 512 RAM banks, 4,000 framebuffer formulas
- CI rejects every `*.gs` file

## Build

The committed workbook and binaries are ready to use. Rebuilding needs Node.js, `wabt`, and the workbook runtime used by `sheet.mjs`.

```sh
npm i wabt
node sheet.mjs test
node --max-old-space-size=4096 sheet.mjs build SheetOS.xlsx
```

The project stays deliberately small: `sheet.mjs` contains the OS and workbook builder; `wasm.mjs` contains the WebAssembly decoder, reference interpreter and formula-machine compiler.

The execution model was inspired by [Freak in the Sheets](https://devpost.com/software/freak-in-the-sheets-7jl542) and its [published sources](https://github.com/kognise/freak-in-the-sheets). The DOOM engine is [wasmdoom](https://github.com/theMagicalKarp/wasmdoom) at commit `dd321b50b89b5085698cfbf2ff01b2f741da8206`. The public workbook includes only the DOOM v1.9 shareware Episode 1 IWAD, not registered/commercial game data.
