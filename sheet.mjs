import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const q = 20
const cmds = [
  ["help", "help"], ["uname -a", "uname"], ["ls", "ls"], ["ps", "ps"],
  ["cat notes.txt", "catn"], ["cat /proc/cpuinfo", "cpui"],
  ["cat /proc/meminfo", "memi"], ["./hello", "hello"], ["./priv", "priv"],
  ["demo", "demo"], ["cat users.txt | grep kevin | sort", "pipe"]
]

const rr = []
function add(n, b, out, cat = false) {
  let x
  if (cat) x = [
    ["KERNEL", "SYS_EXEC", "/bin/" + n, 0, "load elf", ""],
    ["KERNEL", "MAP", "page", 0, "map", ""],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 3, "", ""],
    ["USER", "MOVI", "R1", b + 36864, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_OPEN", 0, 0, "open", ""],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 4, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_READ", 0, 0, "read", ""],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 1, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_WRITE", 1, 0, "write", out],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 0, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_EXIT", 0, 0, "exit", ""]
  ]
  else x = [
    ["KERNEL", "SYS_EXEC", "/bin/" + n, 0, "load elf", ""],
    ["KERNEL", "MAP", "page", 0, "map", ""],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 1, "", ""],
    ["USER", "MOVI", "R1", b + 32768, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_WRITE", 1, 0, "write", out],
    ["KERNEL", "IRET", 0, 0, "user", ""],
    ["USER", "MOVI", "R0", 0, "", ""],
    ["USER", "SYSCALL", 0, 0, "trap", ""],
    ["KERNEL", "SYS_EXIT", 0, 0, "exit", ""]
  ]
  for (let i = 0; i < x.length; i++) rr.push([n + "|" + i, b + i, ...x[i]])
}

for (const x of [["help", 256], ["uname", 288], ["ls", 320], ["ps", 352], ["cpui", 384], ["memi", 416], ["hello", 448], ["bad", 480]]) add(x[0], x[1], x[0])
add("catn", 512, "notes", true)
for (const [i, x] of [
  [0, "SYS_EXEC", "KERNEL", "load elf"], [1, "MAP", "KERNEL", "map"],
  [2, "IRET", "KERNEL", "user"], [3, "HALT", "USER", "fault"],
  [4, "PROTECTION_FAULT", "KERNEL", "kill"]
].entries()) rr.push(["priv|" + i, 544 + i, x[2], x[1], 0, 0, x[3], ""])

function sim(c, lim = 256) {
  const z = [], p = cmds.find(x => x[0] === c)?.[1] || "bad"
  const tab = new Map(rr.map(x => [x[0], x]))
  for (let t = 0; t < lim; t++) {
    let pid = 4, op = "IDLE", mode = "KERNEL", out = "", irq = ""
    if (p === "demo") {
      if (t < 3) op = ["SYS_EXEC", "FORK", "FORK"][t]
      else {
        pid = 2 + Math.floor((t - 3) / q) % 2
        const n = (Math.floor((t - 3) / (q * 2)) * q + (t - 3) % q) % 4
        op = ["MOVI", "MOVI", "SYSCALL", "SYS_WRITE"][n]
        mode = n === 3 ? "KERNEL" : "USER"
        if (op === "SYS_WRITE") out = pid === 2 ? "A" : "B"
        if ((t - 2) % q === 0) irq = "TIMER"
      }
    } else if (p === "pipe") {
      if (t < 4) op = ["SYS_EXEC", "PIPE", "FORK", "FORK"][t]
      else if (t < 22) {
        pid = 5 + Math.floor((t - 4) / 2) % 3
        const n = Math.floor((t - 4) / 6) * 2 + (t - 4) % 2
        const a = {
          5: ["SYS_OPEN", "SYS_READ", "PIPE_WRITE", "YIELD", "JMP", "EXIT"],
          6: ["PIPE_READ", "GREP", "PIPE_WRITE", "YIELD", "JMP", "EXIT"],
          7: ["PIPE_READ", "SORT", "MOVI", "SYSCALL", "SYS_WRITE", "EXIT"]
        }
        op = a[pid][n]
        mode = op === "MOVI" || op === "GREP" || op === "SORT" || op === "JMP" ? "USER" : "KERNEL"
        if (pid === 7 && n === 4) out = "kevin\nkevin42\n"
        if ((t - 3) % 2 === 0) irq = "TIMER"
      } else pid = 0
    } else {
      const r = tab.get(p + "|" + t)
      if (!r) pid = 0
      else {
        mode = r[2]; op = r[3]
        if (op === "SYS_WRITE") out = r[7]
        if (op === "PROTECTION_FAULT") out = "fault"
      }
    }
    z.push({ t, pid, mode, op, out, irq })
  }
  return z
}

function test() {
  const h = sim("./hello", 20), d = sim("demo"), v = sim("./priv", 20), p = sim("cat users.txt | grep kevin | sort", 30)
  const a = [
    h.some(x => x.op === "SYS_EXEC"), h.some(x => x.op === "MAP"),
    h.some(x => x.op === "SYSCALL"), h.some(x => x.op === "SYS_WRITE"),
    v.some(x => x.op === "PROTECTION_FAULT"), d.some(x => x.irq === "TIMER"),
    d.filter(x => x.out).slice(0, 10).map(x => x.out).join("") === "AAAAABBBBB",
    new Set(d.filter(x => x.pid === 2 || x.pid === 3).map(x => x.pid)).size === 2,
    new Set(p.filter(x => x.pid > 4).map(x => x.pid)).size === 3,
    p.some(x => x.op === "PIPE_WRITE"), p.some(x => x.op === "GREP"),
    p.some(x => x.op === "SORT"), p.some(x => x.out === "kevin\nkevin42\n")
  ]
  if (a.some(x => !x)) throw new Error("bad " + a.map(Number).join(""))
  process.stdout.write("ok " + a.length + "\n")
}

const bg = "#07100b", fg = "#8dffac", dim = "#3e8f58", ink = "#d9ffe4", hi = "#102d1b", red = "#ff6b6b"
const f = { name: "Consolas", size: 10, color: fg }

function head(s, r, t) {
  s.getRange(r).merge()
  s.getRange(r.split(":")[0]).values = [[t]]
  s.getRange(r).format = { fill: hi, font: { name: "Consolas", size: 15, bold: true, color: ink }, verticalAlignment: "center" }
}

function widths(s, a) {
  for (let i = 0; i < a.length; i++) s.getRangeByIndexes(0, i, 1, 1).format.columnWidth = a[i]
}

async function build(dst, boot = "./hello") {
  const { Workbook, SpreadsheetFile } = await import("@oai/artifact-tool")
  const w = Workbook.create()
  const ns = ["TERMINAL", "TASKS", "CPU", "MEMORY", "DISK", "FS", "KERNEL", "ROM"]
  const s = Object.fromEntries(ns.map(n => [n, w.worksheets.add(n)]))
  for (const x of Object.values(s)) x.showGridLines = false

  head(s.TERMINAL, "A1:H1", "SheetOS v0.1")
  s.TERMINAL.getRange("A3:H3").merge(); s.TERMINAL.getRange("A3").values = [["Sheets32 / 1024 KB / mmu ok / scheduler ok / init ok"]]
  s.TERMINAL.getRange("A5").values = [["$"]]; s.TERMINAL.getRange("B5:H5").merge(); s.TERMINAL.getRange("B5").values = [[boot]]
  s.TERMINAL.getRange("B7:H25").merge(); s.TERMINAL.getRange("B7").formulas = [["=TEXTJOIN(\"\",TRUE,'CPU'!$N$10:$N$265)"]]
  s.TERMINAL.getRange("A28:H28").merge(); s.TERMINAL.getRange("A28").formulas = [["=\"ticks=\"&COUNT('CPU'!$B$10:$B$265)&\"  pid=\"&IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>\"\"),'CPU'!$B$10:$B$265),0)&\"  mode=\"&IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>\"\"),'CPU'!$C$10:$C$265),\"KERNEL\")"]]
  s.TERMINAL.getRange("A30:H30").merge(); s.TERMINAL.getRange("A30").values = [["edit B5. try: help | demo | cat users.txt | grep kevin | sort | ./priv"]]
  s.TERMINAL.getRange("A1:H32").format.fill = bg
  s.TERMINAL.getRange("B5:H5").format = { fill: "#0d2014", font: { name: "Consolas", size: 11, color: ink }, borders: { preset: "outside", style: "thin", color: dim } }
  s.TERMINAL.getRange("B7:H25").format = { fill: bg, font: { name: "Consolas", size: 11, color: fg }, wrapText: true, verticalAlignment: "top" }
  s.TERMINAL.getRange("A3:H3").format.font = { name: "Consolas", size: 9, color: dim }
  s.TERMINAL.getRange("A28:H30").format.font = { name: "Consolas", size: 9, color: dim }
  s.TERMINAL.getRange("A1:H1").format.rowHeight = 30; s.TERMINAL.getRange("B7:H25").format.rowHeight = 18
  widths(s.TERMINAL, [4, 18, 18, 18, 18, 18, 18, 18])

  head(s.KERNEL, "A1:L1", "KERNEL DEBUGGER")
  s.KERNEL.getRange("A3:B7").values = [["key", "value"], ["quantum", q], ["clock", 255], ["pages", 256], ["mode", "preemptive"]]
  s.KERNEL.getRange("D3:E3").values = [["command", "program"]]
  s.KERNEL.getRange("D4:E14").values = cmds
  s.KERNEL.getRange("H3:I3").values = [["key", "text"]]
  s.KERNEL.getRange("H4:I12").values = [
    ["hello", "hello from inside a spreadsheet\n"], ["uname", "SheetOS sheets32 0.1\n"],
    ["help", "help  uname -a  ls  ps  cat notes.txt  demo  ./hello  ./priv\n"],
    ["bad", "sh: command not found\n"], ["notes", null], ["ls", null], ["ps", null],
    ["cpui", null], ["memi", null]
  ]
  s.KERNEL.getRange("A20").values = [["ls cache"]]; s.KERNEL.getRange("B20").formulas = [["=TEXTJOIN(\"   \",TRUE,'FS'!$E$10:$E$13)&CHAR(10)"]]
  s.KERNEL.getRange("A21").values = [["pipe 1"]]
  s.KERNEL.getRange("B21").formulas = [["=IF(ISNUMBER(SEARCH(\"kevin\",VLOOKUP(\"/home/user/users.txt\",'FS'!$D$4:$F$19,3,FALSE))),\"kevin\"&CHAR(10)&\"kevin42\"&CHAR(10),\"\")"]]
  s.KERNEL.getRange("I8").formulas = [["=VLOOKUP(\"/home/user/notes.txt\",'FS'!$D$4:$F$19,3,FALSE)&CHAR(10)"]]
  s.KERNEL.getRange("I9").formulas = [["=B20"]]
  s.KERNEL.getRange("I10").formulas = [["=\"PID  STATE      CPU  COMMAND\"&CHAR(10)&\"1    SLEEPING    0%  init\"&CHAR(10)&\"2    READY      \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,2)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  a\"&CHAR(10)&\"3    READY      \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,3)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  b\"&CHAR(10)&\"4    RUNNING    \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,4)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  sh\"&CHAR(10)"]]
  s.KERNEL.getRange("I11").formulas = [["=VLOOKUP(\"/proc/cpuinfo\",'FS'!$D$4:$F$19,3,FALSE)&CHAR(10)"]]
  s.KERNEL.getRange("I12").formulas = [["=\"MemTotal:       1048576 bytes\"&CHAR(10)&\"MemFree:        \"&(1048576-COUNT('CPU'!$B$10:$B$265)*64)&\" bytes\"&CHAR(10)&\"Processes:             8\"&CHAR(10)&\"SpreadsheetCells:  42069\"&CHAR(10)"]]
  s.KERNEL.getRange("K3:L3").values = [["syscall", "no"]]
  s.KERNEL.getRange("K4:L15").values = [["EXIT",0],["WRITE",1],["READ",2],["OPEN",3],["CLOSE",4],["FORK",5],["EXEC",6],["WAIT",7],["MMAP",8],["BRK",9],["GETPID",10],["PIPE",11]]
  for (const r of ["A3:B7", "D3:E14", "H3:I12", "K3:L15"]) s.KERNEL.getRange(r).format.borders = { preset: "all", style: "thin", color: dim }
  s.KERNEL.getRange("A3:L3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.KERNEL.getRange("A1:L24").format.fill = bg
  s.KERNEL.getRange("A3:L3").format.fill = hi
  widths(s.KERNEL, [12, 28, 3, 34, 14, 3, 3, 15, 44, 3, 14, 8])

  head(s.ROM, "A1:H1", "ROM / ELF-ISH TEXT")
  s.ROM.getRange("A3:H3").values = [["key", "addr", "mode", "op", "a", "b", "event", "out"]]
  s.ROM.getRange("A4:H" + (rr.length + 3)).values = rr
  s.ROM.getRange("A1:H" + (rr.length + 3)).format.fill = bg
  s.ROM.getRange("A3:H3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.ROM.getRange("A3:H" + (rr.length + 3)).format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  s.ROM.freezePanes.freezeRows(3); widths(s.ROM, [15, 9, 10, 21, 20, 15, 16, 12])

  const bl = [
    "dir|0755|/|/|magic=53484f53;blocks=256;inodes=64",
    "dir|0755|/bin|bin|", "dir|0755|/home|home|", "dir|0755|/home/user|user|",
    "dir|0755|/dev|dev|", "dir|0555|/proc|proc|",
    "elf|0755|/home/user/hello|hello|7f454c4601010100 sheets32 entry=01c0",
    "elf|0755|/home/user/fib|fib|7f454c4601010100 sheets32 entry=0220",
    "file|0644|/home/user/notes.txt|notes.txt|why did I build an operating system in google sheets",
    "file|0644|/home/user/users.txt|users.txt|alice\nkevin42\nbob\nkevin",
    "elf|0755|/bin/sh|sh|7f454c4601010100 sheets32 entry=0100",
    "elf|0755|/bin/priv|priv|7f454c4601010100 sheets32 entry=0220",
    "chr|0666|/dev/console|console|major=1;minor=0",
    "proc|0444|/proc/cpuinfo|cpuinfo|processor       : 0\nmodel name      : Google Sheets Virtual Processor\narchitecture    : sheets32\nclock           : 0.0008 MHz\nbogomips        : absolutely not",
    "proc|0444|/proc/meminfo|meminfo|virtual"
  ]
  head(s.DISK, "A1:F1", "VIRTUAL DISK")
  s.DISK.getRange("A3:C3").values = [["block", "used", "packed bytes"]]
  s.DISK.getRange("A4:C" + (bl.length + 3)).values = bl.map((x,i) => [i, 1, x])
  s.DISK.getRange("A1:F" + (bl.length + 4)).format.fill = bg
  s.DISK.getRange("A3:C3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.DISK.getRange("A3:C" + (bl.length + 3)).format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  widths(s.DISK, [9, 8, 95, 3, 3, 3])

  head(s.FS, "A1:H1", "FILESYSTEM VIEW")
  s.FS.getRange("A3:H3").values = [["inode", "type", "mode", "path", "name", "data", "size", "block"]]
  for (let i = 0; i < bl.length; i++) {
    const r = i + 4, d = i + 4
    s.FS.getRange("A" + r).values = [[i + 1]]
    for (let n = 0; n < 4; n++) s.FS.getCell(r - 1, n + 1).formulas = [[`=TRIM(MID(SUBSTITUTE('DISK'!$C$${d},"|",REPT(" ",256)),${n * 256 + 1},256))`]]
    s.FS.getRange("F" + r).formulas = [[`=MID('DISK'!$C$${d},FIND("~",SUBSTITUTE('DISK'!$C$${d},"|","~",4))+1,LEN('DISK'!$C$${d}))`]]
    s.FS.getRange("G" + r).formulas = [[`=LEN(F${r})`]]; s.FS.getRange("H" + r).values = [[i]]
  }
  s.FS.getRange("A1:H" + (bl.length + 3)).format.fill = bg
  s.FS.getRange("A3:H3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.FS.getRange("A3:H" + (bl.length + 3)).format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  s.FS.getRange("F4:F" + (bl.length + 3)).format.wrapText = true
  s.FS.freezePanes.freezeRows(3); widths(s.FS, [8, 9, 9, 30, 13, 55, 9, 8])

  head(s.CPU, "A1:P1", "SHEETS32 CPU / 256-CYCLE TRACE")
  s.CPU.getRange("A3:D6").values = [["register", "value", "signal", "value"], ["PC", 0, "MODE", "USER"], ["SP", 0, "PROCESS", 0], ["CLOCK", 255, "QUANTUM", q]]
  s.CPU.getRange("A9:P9").values = [["tick","pid","mode","pc","op","a","b","r0","r1","r2","sp","irq","event","out","prog","step"]]
  for (let i = 0; i < 256; i++) {
    const r = 10 + i, pr = r - 1
    s.CPU.getRange("A" + r).values = [[i]]
    s.CPU.getRange("O" + r).formulas = [[`=IFERROR(VLOOKUP('TERMINAL'!$B$5,'KERNEL'!$D$4:$E$14,2,FALSE),"bad")`]]
    s.CPU.getRange("P" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,A${r},INT((A${r}-3)/(2*'KERNEL'!$B$4))*'KERNEL'!$B$4+MOD(A${r}-3,'KERNEL'!$B$4)),IF(O${r}="pipe",IF(A${r}<4,A${r},INT((A${r}-4)/6)*2+MOD(A${r}-4,2)),A${r}))`]]
    const e = `=IF(O${r}="demo",IF(A${r}<3,CHOOSE(A${r}+1,"SYS_EXEC","FORK","FORK"),CHOOSE(MOD(P${r},4)+1,"MOVI","MOVI","SYSCALL","SYS_WRITE")),IF(O${r}="pipe",IF(A${r}<4,CHOOSE(A${r}+1,"SYS_EXEC","PIPE","FORK","FORK"),IF(A${r}>=22,"IDLE",IF(B${r}=5,CHOOSE(P${r}+1,"SYS_OPEN","SYS_READ","PIPE_WRITE","YIELD","JMP","EXIT"),IF(B${r}=6,CHOOSE(P${r}+1,"PIPE_READ","GREP","PIPE_WRITE","YIELD","JMP","EXIT"),CHOOSE(P${r}+1,"PIPE_READ","SORT","MOVI","SYSCALL","SYS_WRITE","EXIT"))))),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,4,FALSE),"IDLE")))`
    s.CPU.getRange("E" + r).formulas = [[e]]
    s.CPU.getRange("B" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,4,2+MOD(INT((A${r}-3)/'KERNEL'!$B$4),2)),IF(O${r}="pipe",IF(A${r}<4,4,IF(A${r}<22,5+MOD(INT((A${r}-4)/2),3),"")),IF(E${r}="IDLE","",4)))`]]
    s.CPU.getRange("C" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,"KERNEL",IF(MOD(P${r},4)=3,"KERNEL","USER")),IF(O${r}="pipe",IF(A${r}<4,"KERNEL",IF(OR(E${r}="MOVI",E${r}="GREP",E${r}="SORT",E${r}="JMP"),"USER","KERNEL")),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,3,FALSE),"KERNEL")))`]]
    s.CPU.getRange("D" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,16+A${r},IF(B${r}=2,512+MOD(P${r},4),528+MOD(P${r},4))),IF(O${r}="pipe",IF(A${r}<4,32+A${r},IF(B${r}="",0,768+(B${r}-5)*16+P${r})),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,2,FALSE),0)))`]]
    s.CPU.getRange("F" + r).formulas = [[`=IF(O${r}="demo",IF(E${r}="MOVI",IF(MOD(P${r},4)=0,"R0","R1"),0),IF(O${r}="pipe",IF(E${r}="MOVI","R0",0),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,5,FALSE),0)))`]]
    s.CPU.getRange("G" + r).formulas = [[`=IF(O${r}="demo",IF(E${r}="MOVI",IF(MOD(P${r},4)=0,1,IF(B${r}=2,65,66)),0),IF(O${r}="pipe",IF(E${r}="MOVI",1,0),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,6,FALSE),0)))`]]
    s.CPU.getRange("H" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R0"),G${r},IF(B${r}=B${pr},H${pr},0))`]]
    s.CPU.getRange("I" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R1"),G${r},IF(B${r}=B${pr},I${pr},0))`]]
    s.CPU.getRange("J" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R2"),G${r},IF(B${r}=B${pr},J${pr},0))`]]
    s.CPU.getRange("K" + r).formulas = [[`=IF(B${r}="",0,1048576-B${r}*4096)`]]
    s.CPU.getRange("L" + r).formulas = [[`=IF(AND(O${r}="demo",A${r}>=3,MOD(A${r}-2,'KERNEL'!$B$4)=0),"TIMER",IF(AND(O${r}="pipe",A${r}>=5,A${r}<22,MOD(A${r}-3,2)=0),"TIMER",""))`]]
    s.CPU.getRange("M" + r).formulas = [[`=IF(L${r}="TIMER","SAVE / RESTORE",IF(E${r}="SYSCALL","TRAP",IF(O${r}="pipe",E${r},IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,7,FALSE),E${r}))))`]]
    const key = `IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$160,8,FALSE),"")`
    s.CPU.getRange("N" + r).formulas = [[`=IF(E${r}="PROTECTION_FAULT","SheetOS: segmentation fault"&CHAR(10)&"PID "&B${r}&" attempted privileged instruction HALT"&CHAR(10),IF(E${r}<>"SYS_WRITE","",IF(O${r}="demo",IF(B${r}=2,"A","B"),IF(O${r}="pipe",IF(AND(B${r}=7,P${r}=4),'KERNEL'!$B$21,""),IFERROR(VLOOKUP(${key},'KERNEL'!$H$4:$I$12,2,FALSE),"")))))`]]
  }
  s.CPU.getRange("B4").formulas = [["=IFERROR(LOOKUP(2,1/(B10:B265<>\"\"),D10:D265),0)"]]
  s.CPU.getRange("B5").formulas = [["=IFERROR(LOOKUP(2,1/(B10:B265<>\"\"),K10:K265),0)"]]
  s.CPU.getRange("B6").values = [[255]]
  s.CPU.getRange("D4").formulas = [["=IFERROR(LOOKUP(2,1/(B10:B265<>\"\"),C10:C265),\"KERNEL\")"]]
  s.CPU.getRange("D5").formulas = [["=IFERROR(LOOKUP(2,1/(B10:B265<>\"\"),B10:B265),0)"]]
  s.CPU.getRange("D6").values = [[q]]
  s.CPU.getRange("A1:P265").format.fill = bg
  s.CPU.getRange("A9:P9").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.CPU.getRange("A9:P265").format.borders = { preset: "inside", style: "thin", color: "#102d1b" }
  s.CPU.getRange("C10:C265").conditionalFormats.add("containsText", { text: "KERNEL", format: { font: { color: "#ffd166", bold: true } } })
  s.CPU.getRange("L10:L265").conditionalFormats.add("containsText", { text: "TIMER", format: { fill: "#3d2900", font: { color: "#ffd166", bold: true } } })
  s.CPU.freezePanes.freezeRows(9); widths(s.CPU, [8,7,10,9,20,16,14,8,8,8,12,10,18,35,10,8])

  head(s.MEMORY, "A1:H1", "PACKED MEMORY")
  s.MEMORY.getRange("A3:B3").values = [["page", "words / 8 x pcb"]]
  const last = `IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>""),'CPU'!$B$10:$B$265),1)`
  const cmd = `'TERMINAL'!$B$5`
  const rec = []
  for (let pid = 1; pid <= 8; pid++) {
    const pc = `IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265=${pid}),'CPU'!$D$10:$D$265),0)`
    let st = "4"
    if (pid === 1 || pid === 8) st = "3"
    if (pid === 2 || pid === 3) st = `IF(${cmd}="demo",IF(${last}=${pid},1,2),4)`
    if (pid === 4) st = `IF(OR(${cmd}="demo",${cmd}="cat users.txt | grep kevin | sort"),2,1)`
    const rx = n => `IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265=${pid}),'CPU'!$${n}$10:$${n}$265),0)`
    rec.push(`DEC2HEX(${pid},8)&DEC2HEX(${pc},8)&DEC2HEX(${1048576-pid*4096},8)&DEC2HEX(${st},8)&DEC2HEX(${rx("H")},8)&DEC2HEX(${rx("I")},8)&DEC2HEX(${rx("J")},8)&DEC2HEX(${9-pid},8)`)
  }
  s.MEMORY.getRange("A5").values = [["0x00000000"]]; s.MEMORY.getRange("B5:H9").merge(); s.MEMORY.getRange("B5").formulas = [["=" + rec.join("&")]]
  s.MEMORY.getRange("A11:B13").values = [["0x00001000", "4b45524e454c2f686561702f70697065732f7061676573"], ["0x00002000", "53465331000001000000004000000100"], ["0x00003000", "636f6e736f6c652f6e756c6c2f72616e646f6d"]]
  s.MEMORY.getRange("A1:H16").format.fill = bg
  s.MEMORY.getRange("A3:B3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.MEMORY.getRange("B5:H9").format = { fill: "#050805", font: { name: "Consolas", size: 8, color: fg }, wrapText: true, verticalAlignment: "top", borders: { preset: "outside", style: "thin", color: dim } }
  widths(s.MEMORY, [16, 25, 16, 16, 16, 16, 16, 16])

  head(s.TASKS, "A1:H1", "SheetOS TASK MANAGER")
  s.TASKS.getRange("A3:D4").values = [["metric","value","metric","value"],["ticks",0,"processes",8]]
  s.TASKS.getRange("B4").formulas = [["=COUNT('CPU'!$B$10:$B$265)"]]
  s.TASKS.getRange("A6:H6").values = [["PID","COMMAND","STATE","CPU","PC","SP","PRI","TICKS"]]
  const nm = ["init","a","b","sh","cat","grep","sort","clock"]
  for (let i = 0; i < 8; i++) {
    const r = 7 + i, off = i * 64
    s.TASKS.getRange("A" + r).formulas = [[`=HEX2DEC(MID('MEMORY'!$B$5,${off + 1},8))`]]
    s.TASKS.getRange("B" + r).values = [[nm[i]]]
    s.TASKS.getRange("C" + r).formulas = [[`=CHOOSE(HEX2DEC(MID('MEMORY'!$B$5,${off + 25},8)),"RUNNING","READY","SLEEPING","EXITED")`]]
    s.TASKS.getRange("D" + r).formulas = [[`=COUNTIF('CPU'!$B$10:$B$265,A${r})/MAX(1,COUNT('CPU'!$B$10:$B$265))`]]
    s.TASKS.getRange("E" + r).formulas = [[`="0x"&MID('MEMORY'!$B$5,${off + 9},8)`]]
    s.TASKS.getRange("F" + r).formulas = [[`="0x"&MID('MEMORY'!$B$5,${off + 17},8)`]]
    s.TASKS.getRange("G" + r).formulas = [[`=HEX2DEC(MID('MEMORY'!$B$5,${off + 57},8))`]]
    s.TASKS.getRange("H" + r).formulas = [[`=COUNTIF('CPU'!$B$10:$B$265,A${r})`]]
  }
  s.TASKS.getRange("D7:D14").format.numberFormat = "0%"
  s.TASKS.getRange("A1:H18").format.fill = bg
  s.TASKS.getRange("A6:H6").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.TASKS.getRange("A6:H14").format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  s.TASKS.getRange("C7:C14").conditionalFormats.add("containsText", { text: "RUNNING", format: { fill: "#174a2e", font: { color: "#7cff9b", bold: true } } })
  s.TASKS.getRange("C7:C14").conditionalFormats.add("containsText", { text: "EXITED", format: { font: { color: "#777777" } } })
  widths(s.TASKS, [8,17,14,10,14,14,8,10])

  for (const x of Object.values(s)) {
    const u = x.getUsedRange()
    if (u) { u.format.font.name = "Consolas"; u.format.font.color = fg }
  }
  await fs.mkdir(path.dirname(dst), { recursive: true })
  const out = await SpreadsheetFile.exportXlsx(w); await out.save(dst)
  const pv = path.resolve(path.dirname(dst), "..", "work", "preview")
  await fs.mkdir(pv, { recursive: true })
  for (const n of ns) {
    const b = await w.render({ sheetName: n, autoCrop: "all", scale: 1, format: "png" })
    await fs.writeFile(path.join(pv, n.toLowerCase() + ".png"), new Uint8Array(await b.arrayBuffer()))
  }
  const ck = await w.inspect({ kind: "table", range: "TERMINAL!A1:H30", include: "values,formulas", tableMaxRows: 30, tableMaxCols: 8, maxChars: 5000 })
  const er = await w.inspect({ kind: "match", searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A", options: { useRegex: true, maxResults: 100 }, summary: "err", maxChars: 3000 })
  process.stdout.write(ck.ndjson + "\n" + er.ndjson + "\n" + dst + "\n")
}

const a = process.argv[2] || "test"
if (a === "test") test()
else if (a === "build") await build(path.resolve(process.argv[3] || "SheetOS.xlsx"), process.argv[4] || "./hello")
else throw new Error("test | build")
