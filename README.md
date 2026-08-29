# SheetOS

A small preemptive operating system whose CPU and kernel execute inside Google Sheets.

No Apps Script runs the machine. `CORE!B8` is the machine: iterative calculation feeds its previous packed state into a formula bytecode interpreter, executes one instruction, and writes the next state.

[Run SheetOS online](https://docs.google.com/spreadsheets/d/184JWz8AjGgu6X6uv5mov-WMurFrvhwUcK1ADBnkApcA/copy). Google creates an editable copy in your Drive.

## What is real in v0.4

- two-pass Sheets32 assembler and unified instruction ROM
- fetch, decode, execute feedback loop
- registers, PC, stack pointer and writable data memory
- user and kernel modes with privileged-instruction faults
- syscall trap, kernel vectors and `IRET`
- packed process control blocks
- three-instruction timer quantum
- context save/restore and round-robin preemption
- `fork`, process exit and protection faults
- syscall-backed terminal output
- live CPU, process, memory, ROM, source and kernel views

Try these in `TERMINAL!B5`:

```text
help
boot
uname -a
ps
./hello
./fib
./getpid
./forktest
./memtest
./priv
demo
```

`demo` starts two independently scheduled user programs. The timer interrupts them, the kernel saves their contexts, and their writes interleave in the terminal. `./forktest` creates a second PCB and runs both parent and child. `./priv` traps an illegal privileged instruction.

If calculation is disabled, use **File → Settings → Calculation → Iterative calculation: On**, set maximum iterations to `1000`, and threshold to `0.0001`.

## DOOM

The old spreadsheet scene was not DOOM and has been removed. v0.4 does not claim to run DOOM. A real port needs the next layers: a C/LLVM target for Sheets32, a framebuffer device, an input device, a larger paged address space, and a freely distributable game-data path. Those are now possible to build on top of the real VM instead of faking their output.

## Build

```sh
node sheet.mjs test
node sheet.mjs build SheetOS.xlsx
```

The project intentionally stays small: the assembler, simulator, workbook builder, instruction set, kernel and programs live in `sheet.mjs`.

The execution model was inspired by [Freak in the Sheets](https://devpost.com/software/freak-in-the-sheets-7jl542) and its [published VM/assembler sources](https://github.com/kognise/freak-in-the-sheets). SheetOS adds the kernel boundary: traps, processes, preemption, scheduling and syscalls.
