# SheetOS

A preemptive Unix-ish operating system that runs inside Google Sheets.

No Apps Script executes the machine. Cells are the machine.

[Get the current workbook](https://github.com/saptarshihalder/sheetOS-1/blob/main/SheetOS.xlsx).

[Run SheetOS online](https://docs.google.com/spreadsheets/d/184JWz8AjGgu6X6uv5mov-WMurFrvhwUcK1ADBnkApcA/copy). Google makes an editable copy in your Drive; the public master stays read-only.

The workbook has a Sheets32 instruction trace, user/kernel mode, timer interrupts, context switches, packed PCBs, an ELF-ish loader, a 24-call syscall ABI, copy-on-write fork, virtual memory, virtual disk, SFS1 filesystem, pipes, devices, `/proc`, signals, a terminal, task stats, a cell-backed Ethernet/IPv4/ICMP/TCP/HTTP stack and a 32x18 framebuffer.

Open `SheetOS.xlsx` in Google Sheets, edit `TERMINAL!B5`, then inspect `CPU`, `TASKS`, `MEMORY`, `DISK`, `FS`, `KERNEL`, `ROM`, `NET` and `VIDEO`.

Install and boot the tiny clean-room DOOM cell port:

```text
pkg install doom
doom
doom left
doom right
doom fire
```

`pkg install doom` follows the package manager through TCP, archive verification, inode write and chmod. `doom` loads `/bin/doom`, maps memory, opens `/dev/fb0`, writes 576 pixels and presents a frame. Open `VIDEO` to see it. The scene is original cell art; no proprietary WAD or game assets are bundled.

Try:

```text
./hello
./getpid
./forktest
./mmaptest
./sleep
kill 9
uname -a
id
uptime
free
df
ls
ls /bin
cat notes.txt
cat /etc/passwd
echo hello
ps
demo
./priv
cat /proc/cpuinfo
cat /proc/meminfo
cat users.txt | grep kevin | sort
ip addr
ping 10.0.0.2
curl http://10.0.0.2/
```

Start with `help`. `help commands`, `help syscalls`, `help isa` and `help fs` expose the full interface from inside the machine.

`demo` runs two user processes. The timer saves and restores them every 20 instructions. Their writes arrive as `AAAAABBBBBAAAAA...` because those are real scheduled slices.

The pipeline only runs the headless machine checks:

```sh
node sheet.mjs test
```

Builds need the spreadsheet artifact runtime:

```sh
node sheet.mjs build SheetOS.xlsx
```

v0.3 keeps the trace unrolled to 256 clocks so the imported workbook works without permissions, extensions or server code.
