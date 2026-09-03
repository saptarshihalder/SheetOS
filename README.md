# SheetOS

A bounded Unix-like operating system and a real DOOM engine whose execution state lives in Google Sheets formulas.

No Apps Script executes anything. The spreadsheet is the computer.

## v1.0

`UCORE!B2` is the Unix kernel feedback cell. One iterative-calculation pass is one scheduler tick. It stores eight packed PCBs, round-robin state, the mutable SFS image, pipe rings, credentials, counters and transaction acknowledgements. Terminal commands become processes and are selected by the scheduler before they can change the filesystem or terminal.

`CORE!B8` is the lower Sheets32 machine: a protected instruction decoder with user/kernel mode, traps, timer interrupts, context switching and writable memory. The reference implementation in `os.mjs` expands that contract to 16 registers, 256-byte MMU pages and copy-on-write mappings.

`WVM!B2` executes the checked-in 311,507-byte wasmdoom binary as 67,512 decoded WebAssembly instructions across 703 functions. Its 39.2 MiB byte-addressable memory is packed into a native checkpoint plus 512 circular write-back banks. A DOOM process receives 384 real WebAssembly micro-operations only when the Unix scheduler issues its next token.

This is intentionally a bounded Unix v1, not POSIX certification: eight processes, fixed inode/open-file/pipe tables, static userland and no TCP, threads or dynamic linker.

## Use it

In `TERMINAL`, edit `B5`, then toggle the `EXEC` checkbox in `B3`. Either checkbox direction executes the new line.

```text
help
uname -a
ps
ls /
echo hello > /tmp/x
cat /tmp/x
cat /etc/passwd | grep user | wc
mkdir /tmp/d
cp /tmp/x /tmp/d/y
demo
doom &
```

`demo` creates two persistent runnable processes. Their `AAAAA` and `BBBBB` writes interleave because timer selection alternates their PCBs. Pipelines use independently scheduled processes joined by bounded kernel pipe rings with EOF, blocking and wakeups.

For DOOM, run `doom &`, open `DOOM`, then choose `ENTER`, arrow keys, `CTRL`, `SPACE` or `ESC` from `INPUT`. The process is deliberately spectacularly slow.

Set **File -> Settings -> Calculation -> Iterative calculation** to on, maximum iterations `10`, threshold `0.0001`.

## Kernel

- process states: free, ready, running, sleeping, I/O wait and zombie
- preemptive round robin, PID 1, sleep/wakeup, CPU accounting and signals
- user/kernel mode and privileged-instruction protection faults
- 16-register Sheets32 ISA, syscall/page-fault/timer vectors
- per-process page tables, `brk`, `mmap`, `fork` and copy-on-write
- `execve`, `waitpid`, process groups and inherited descriptors
- per-process descriptor tables and shared open-file descriptions
- bounded pipes, `dup2`, EOF, backpressure and `SIGPIPE`
- UID/GID 0 and 1000, mode checks, `umask`, `chmod` and `chown`

## Storage and userland

SFS has a superblock contract, inode and block allocation, directories, hard links, multi-block files, atomic mutations, rollback recovery and `fsck`. VFS mounts live `procfs` and device nodes for `console`, `null`, `zero` and `random`.

The shell supports quotes, escapes, `<`, `>`, `>>`, pipelines, `&`, `;`, foreground waits and background jobs. Static userland includes `help`, `uname`, `id`, `whoami`, `pwd`, `ls`, `cat`, `echo`, `printf`, `touch`, `mkdir`, `rm`, `cp`, `mv`, `chmod`, `stat`, `ps`, `kill`, `sleep`, `grep`, `sort`, `wc`, `head`, `df`, `free`, `uptime`, `fsck`, `dmesg`, `jobs` and `doom`.

## Workbook

- `TERMINAL`, `CPU`, `TASKS`, `MEMORY`: user and machine views
- `UCORE`, `DISK`, `PIPES`, `KERNEL`: Unix state and ABI
- `CORE`, `ROM`, `SOURCE`: lower Sheets32 instruction machine
- `DOOM`: input and the real 320x200 framebuffer sampled to 80x50
- `WVM`, `WASM`, `TYPE`, `TABLE`, `CODE`: wasm32 decoder and machine
- `RAM`, `IMAGE`: packed write-back memory and native checkpoint
- `FS`, `LICENSE`, `README`: package map, hashes and in-sheet documentation

## Verification

- 102 reference-kernel assertions plus 25 legacy CPU/assembler checks
- transaction packing/checksums and bank acknowledgement ordering
- preemption, MMU protection, COW, fork/exec/wait and signal delivery
- SFS mutation, journal rollback, links and `fsck`
- file descriptions, proc/dev nodes, pipes, shell parsing and scheduled pipelines
- versioned `SXE1` wasm process ABI and syscall/yield reasons
- binary SHA-256 checks for the GPL engine and shareware IWAD
- CI rejects every `*.gs` file

## Build

```sh
npm i wabt
node os.mjs test
node sheet.mjs test
node --max-old-space-size=4096 sheet.mjs build SheetOS.xlsx
```

The source stays small on purpose: `sheet.mjs` builds the workbook and lower CPU, `os.mjs` is the Unix contract/reference kernel/formula compiler, and `wasm.mjs` is the WebAssembly decoder/interpreter/formula compiler.

The execution model was inspired by [Freak in the Sheets](https://devpost.com/software/freak-in-the-sheets-7jl542) and its [published source](https://github.com/kognise/freak-in-the-sheets). The DOOM engine is [wasmdoom](https://github.com/theMagicalKarp/wasmdoom) at commit `dd321b50b89b5085698cfbf2ff01b2f741da8206`. The workbook includes only the redistributable DOOM v1.9 shareware Episode 1 IWAD.
