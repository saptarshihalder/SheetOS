# SheetOS

A preemptive Unix-ish operating system that runs inside Google Sheets.

No Apps Script executes the machine. Cells are the machine.

[Get the current workbook](https://github.com/saptarshihalder/sheetOS-1/blob/main/SheetOS.xlsx).

[Run SheetOS online](https://docs.google.com/spreadsheets/d/184JWz8AjGgu6X6uv5mov-WMurFrvhwUcK1ADBnkApcA/copy). Google makes an editable copy in your Drive; the public master stays read-only.

The workbook has a Sheets32 instruction trace, user/kernel mode, timer interrupts, context switches, packed PCBs, an ELF-ish loader, syscall ABI, virtual disk, filesystem view, pipes, a terminal and task stats calculated from scheduler ticks.

Open `SheetOS.xlsx` in Google Sheets, edit `TERMINAL!B5`, then inspect `CPU`, `TASKS`, `MEMORY`, `DISK`, `FS`, `KERNEL` and `ROM`.

Try:

```text
./hello
uname -a
ls
cat notes.txt
ps
demo
./priv
cat /proc/cpuinfo
cat /proc/meminfo
cat users.txt | grep kevin | sort
```

`demo` runs two user processes. The timer saves and restores them every 20 instructions. Their writes arrive as `AAAAABBBBBAAAAA...` because those are real scheduled slices.

The pipeline only runs the headless machine checks:

```sh
node sheet.mjs test
```

Builds need the spreadsheet artifact runtime:

```sh
node sheet.mjs build SheetOS.xlsx
```

v0.1 is deliberately small. The trace is unrolled to 256 clocks so the imported workbook works without permissions, extensions or server code.
