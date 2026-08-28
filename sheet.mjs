import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const q = 20
const cmds = [
  ["help", "help"], ["help commands", "helpc"], ["help syscalls", "helps"],
  ["help isa", "helpi"], ["help fs", "helpf"], ["uname -a", "uname"],
  ["pwd", "pwd"], ["whoami", "who"], ["id", "id"], ["uptime", "uptime"],
  ["free", "free"], ["df", "df"], ["mount", "mount"], ["dmesg", "dmesg"],
  ["ps", "ps"], ["ls", "ls"], ["ls /bin", "lsb"], ["ls /home/user", "lsh"],
  ["cat /proc/cpuinfo", "cat"], ["cat /proc/meminfo", "cat"],
  ["cat /proc/uptime", "cat"], ["cat /etc/passwd", "cat"],
  ["cat notes.txt", "cat"], ["./hello", "hello"], ["./getpid", "getpid"],
  ["./forktest", "fork"], ["./mmaptest", "mmap"], ["./sleep", "sleep"],
  ["kill 9", "kill"], ["./priv", "priv"], ["demo", "demo"],
  ["cat users.txt | grep kevin | sort", "pipe"], ["ip addr", "ip"],
  ["ping 10.0.0.2", "ping"], ["curl http://10.0.0.2/", "curl"],
  ["pkg install doom", "pkg"], ["pkg list", "pkgl"], ["pkg info doom", "pkgi"],
  ["doom", "doom"], ["doom left", "doom"], ["doom right", "doom"], ["doom fire", "doom"]
]

const sys = [
  ["EXIT",0],["WRITE",1],["READ",2],["OPEN",3],["CLOSE",4],["FORK",5],
  ["EXEC",6],["WAIT",7],["MMAP",8],["BRK",9],["GETPID",10],["PIPE",11],
  ["SLEEP",12],["KILL",13],["SIGNAL",14],["SOCKET",15],["SEND",16],
  ["RECV",17],["DUP",18],["CHDIR",19],["IOCTL",20],["STAT",21],
  ["GETTIME",22],["REBOOT",23]
]

const bl = [
  "dir|0755|/|/|magic=53484f53;blocks=256;inodes=64",
  "dir|0755|/bin|bin|", "dir|0755|/home|home|", "dir|0755|/home/user|user|",
  "dir|0755|/dev|dev|", "dir|0555|/proc|proc|", "dir|0755|/etc|etc|", "dir|0755|/pkg|pkg|",
  "elf|0755|/bin/sh|sh|7f454c4601010100 sheets32 entry=0100",
  "elf|0755|/bin/hello|hello|7f454c4601010100 sheets32 entry=01c0",
  "elf|0755|/bin/getpid|getpid|7f454c4601010100 sheets32 entry=0200",
  "elf|0755|/bin/forktest|forktest|7f454c4601010100 sheets32 entry=0240",
  "elf|0755|/bin/mmaptest|mmaptest|7f454c4601010100 sheets32 entry=0280",
  "elf|0755|/bin/sleep|sleep|7f454c4601010100 sheets32 entry=02c0",
  "elf|0755|/bin/kill|kill|7f454c4601010100 sheets32 entry=0300",
  "elf|0755|/bin/priv|priv|7f454c4601010100 sheets32 entry=0340",
  "elf|0755|/bin/pkg|pkg|7f454c4601010100 sheets32 entry=0380",
  "elf|0755|/bin/doom|doom|7f454c4601010100 sheets32 entry=0400 fb0=32x18",
  "pkg|0644|/pkg/doom.pkg|doom.pkg|shpk0300 sheets32 doom-cell cleanroom sha256=6e2d7b",
  "file|0644|/home/user/notes.txt|notes.txt|why did I build an operating system in google sheets",
  "file|0644|/home/user/users.txt|users.txt|alice\nkevin42\nbob\nkevin",
  "file|0644|/etc/passwd|passwd|root:x:0:0:root:/root:/bin/sh\nuser:x:1000:1000:user:/home/user:/bin/sh",
  "chr|0666|/dev/console|console|major=1;minor=0", "chr|0666|/dev/null|null|major=1;minor=1",
  "chr|0666|/dev/random|random|4a7c11e9", "chr|0666|/dev/tty|tty|major=1;minor=2",
  "chr|0660|/dev/fb0|fb0|major=2;minor=0;32x18;6-color",
  "proc|0444|/proc/cpuinfo|cpuinfo|processor       : 0\nmodel name      : Google Sheets Virtual Processor\narchitecture    : sheets32\nclock           : 0.0008 MHz\nbogomips        : absolutely not",
  "proc|0444|/proc/meminfo|meminfo|virtual", "proc|0444|/proc/uptime|uptime|virtual",
  "proc|0444|/proc/net|net|virtual",
  "proc|0444|/proc/gpuinfo|gpuinfo|device          : SheetFB0\nresolution      : 32x18\ncolors          : 6\nbacking         : spreadsheet cells"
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

function flow(n, b, x) {
  for (let i = 0; i < x.length; i++) rr.push([n + "|" + i, b + i, ...x[i]])
}

let nb = 256
for (const n of ["help","helpc","helps","helpi","helpf","uname","pwd","who","id","uptime","free","df","mount","dmesg","ps","ls","lsb","lsh","hello","ip","bad","echo"]) {
  add(n, nb, n); nb += 32
}
flow("getpid", nb, [
  ["KERNEL","SYS_EXEC","/bin/getpid",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",10,"getpid",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_GETPID",0,0,"pid=4",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_WRITE",1,0,"write","getpid"], ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
add("cat", nb, "cat", true); nb += 32
flow("fork", nb, [
  ["KERNEL","SYS_EXEC","/bin/forktest",0,"load elf",""], ["KERNEL","MAP","page",0,"map",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",5,"fork",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_FORK",0,0,"clone pcb",""], ["KERNEL","COW_MAP",0,0,"copy on write",""],
  ["KERNEL","IRET",0,0,"parent",""], ["USER","MOVI","R0",10,"getpid",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_GETPID",0,0,"pid=4",""], ["USER","MOVI","R0",7,"wait",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_WAIT",9,0,"reap child",""], ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_WRITE",1,0,"write","fork"], ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("mmap", nb, [
  ["KERNEL","SYS_EXEC","/bin/mmaptest",0,"load elf",""], ["KERNEL","MAP","text",0,"map",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",8,"mmap",""], ["USER","MOVI","R1",4096,"len",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_MMAP",4096,3,"alloc vma",""], ["KERNEL","MAP","anon",0,"pte present",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","STORE","R1",42,"write page",""],
  ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_WRITE",1,0,"write","mmap"],
  ["KERNEL","UNMAP","anon",0,"free page",""], ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("sleep", nb, [
  ["KERNEL","SYS_EXEC","/bin/sleep",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",12,"sleep",""], ["USER","MOVI","R1",8,"ticks",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_SLEEP",8,0,"block",""],
  ["KERNEL","TIMER",0,0,"tick",""], ["KERNEL","SCHEDULE",0,0,"idle",""],
  ["KERNEL","WAKE",4,0,"ready",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_WRITE",1,0,"write","sleep"],
  ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("kill", nb, [
  ["KERNEL","SYS_EXEC","/bin/kill",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",13,"kill",""], ["USER","MOVI","R1",9,"pid",""],
  ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_KILL",9,15,"lookup pid",""],
  ["KERNEL","SIGNAL",15,9,"mark pending",""], ["USER","MOVI","R0",1,"write",""],
  ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_WRITE",1,0,"write","kill"],
  ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("ping", nb, [
  ["KERNEL","SYS_EXEC","/bin/ping",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",15,"socket",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_SOCKET","ICMP",0,"socket",""], ["KERNEL","ARP",0,0,"resolve 10.0.0.2",""],
  ["KERNEL","NIC_TX",64,0,"ipv4 icmp echo",""], ["KERNEL","TIMER",0,0,"wait irq",""],
  ["KERNEL","NIC_RX",64,0,"icmp reply",""], ["KERNEL","SYS_RECV",64,0,"copy to user",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_WRITE",1,0,"write","ping"],
  ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("curl", nb, [
  ["KERNEL","SYS_EXEC","/bin/curl",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",15,"socket",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_SOCKET","TCP",0,"socket",""], ["KERNEL","TCP_CONNECT",80,0,"syn syn-ack ack",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",16,"send",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_SEND",18,0,"HTTP GET",""],
  ["KERNEL","NIC_TX",58,0,"tcp segment",""], ["KERNEL","NIC_RX",93,0,"tcp segment",""],
  ["KERNEL","SYS_RECV",93,0,"copy to user",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""], ["KERNEL","SYS_WRITE",1,0,"write","curl"],
  ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
flow("pkg", nb, [
  ["KERNEL","SYS_EXEC","/bin/pkg",0,"load elf",""], ["KERNEL","MAP","text",0,"map",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",15,"socket",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_SOCKET","TCP",0,"repo socket",""], ["KERNEL","TCP_CONNECT",443,0,"repo.sheet",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",16,"send",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_SEND",96,0,"GET /doom.pkg",""], ["KERNEL","NIC_TX",96,0,"package request",""],
  ["KERNEL","TIMER",0,0,"wait irq",""], ["KERNEL","NIC_RX",4096,0,"package archive",""],
  ["KERNEL","SYS_RECV",4096,0,"copy to kernel",""], ["KERNEL","VERIFY","sha256",0,"6e2d7b ok",""],
  ["KERNEL","SYS_OPEN","/pkg/doom.pkg",0,"open archive",""], ["KERNEL","FS_WRITE","/bin/doom",4096,"commit inode",""],
  ["KERNEL","CHMOD","/bin/doom",755,"make executable",""], ["KERNEL","SYS_CLOSE",0,0,"close",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_WRITE",1,0,"write","pkg"], ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
for (const [n, out] of [["pkgl","pkgl"],["pkgi","pkgi"]]) {
  flow(n, nb, [
    ["KERNEL","SYS_EXEC","/bin/pkg",0,"load elf",""], ["KERNEL","IRET",0,0,"user",""],
    ["USER","MOVI","R0",21,"stat",""], ["USER","SYSCALL",0,0,"trap",""],
    ["KERNEL","SYS_STAT","/bin/doom",0,"inode ok",""], ["KERNEL","IRET",0,0,"user",""],
    ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""],
    ["KERNEL","SYS_WRITE",1,0,"write",out], ["KERNEL","SYS_EXIT",0,0,"exit",""]
  ]); nb += 32
}
flow("doom", nb, [
  ["KERNEL","SYS_EXEC","/bin/doom",0,"load elf",""], ["KERNEL","MAP","text",0,"map",""],
  ["KERNEL","MAP","heap",0,"map",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",8,"mmap",""], ["USER","MOVI","R1",2304,"frame bytes",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_MMAP",2304,3,"map framebuffer",""], ["KERNEL","MAP","fb0",0,"pte user rw",""],
  ["KERNEL","IRET",0,0,"user",""], ["USER","MOVI","R0",20,"ioctl",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_IOCTL","/dev/fb0",3218,"set 32x18",""], ["KERNEL","IOWRITE",576,0,"blit cells",""],
  ["KERNEL","FRAME_PRESENT",1,0,"vsync",""], ["KERNEL","TIMER",0,0,"preempt",""],
  ["KERNEL","SCHEDULE",4,0,"restore doom",""], ["KERNEL","IRET",0,0,"user",""],
  ["USER","MOVI","R0",1,"write",""], ["USER","SYSCALL",0,0,"trap",""],
  ["KERNEL","SYS_WRITE",1,0,"write","doom"], ["KERNEL","SYS_EXIT",0,0,"exit",""]
]); nb += 32
for (const [i, x] of [
  [0, "SYS_EXEC", "KERNEL", "load elf"], [1, "MAP", "KERNEL", "map"],
  [2, "IRET", "KERNEL", "user"], [3, "HALT", "USER", "fault"],
  [4, "PROTECTION_FAULT", "KERNEL", "kill"]
].entries()) rr.push(["priv|" + i, nb + i, x[2], x[1], 0, 0, x[3], ""])

function pick(c) {
  if (c.startsWith("echo ")) return "echo"
  if (c.startsWith("cat ") && c !== "cat users.txt | grep kevin | sort") return "cat"
  return cmds.find(x => x[0] === c)?.[1] || "bad"
}

function sim(c, lim = 256) {
  const z = [], p = pick(c)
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
        if (op === "TIMER") irq = "TIMER"
      }
    }
    z.push({ t, pid, mode, op, out, irq })
  }
  return z
}

function test() {
  const h = sim("./hello", 20), d = sim("demo"), v = sim("./priv", 20), p = sim("cat users.txt | grep kevin | sort", 30)
  const f = sim("./forktest", 30), m = sim("./mmaptest", 20), sl = sim("./sleep", 20), ki = sim("kill 9", 20)
  const pn = sim("ping 10.0.0.2", 20), cu = sim("curl http://10.0.0.2/", 20)
  const pk = sim("pkg install doom", 40), dm = sim("doom fire", 40)
  const a = [
    h.some(x => x.op === "SYS_EXEC"), h.some(x => x.op === "MAP"),
    h.some(x => x.op === "SYSCALL"), h.some(x => x.op === "SYS_WRITE"),
    v.some(x => x.op === "PROTECTION_FAULT"), d.some(x => x.irq === "TIMER"),
    d.filter(x => x.out).slice(0, 10).map(x => x.out).join("") === "AAAAABBBBB",
    new Set(d.filter(x => x.pid === 2 || x.pid === 3).map(x => x.pid)).size === 2,
    new Set(p.filter(x => x.pid > 4).map(x => x.pid)).size === 3,
    p.some(x => x.op === "PIPE_WRITE"), p.some(x => x.op === "GREP"),
    p.some(x => x.op === "SORT"), p.some(x => x.out === "kevin\nkevin42\n"),
    sim("help", 20).some(x => x.out === "help"), sim("echo hello", 20).some(x => x.out === "echo"),
    sim("cat /etc/passwd", 30).some(x => x.op === "SYS_OPEN"),
    f.some(x => x.op === "SYS_FORK"), f.some(x => x.op === "COW_MAP"), f.some(x => x.op === "SYS_WAIT"),
    m.some(x => x.op === "SYS_MMAP"), m.some(x => x.op === "UNMAP"),
    sl.some(x => x.op === "SYS_SLEEP"), sl.some(x => x.op === "WAKE"),
    ki.some(x => x.op === "SYS_KILL"), ki.some(x => x.op === "SIGNAL"),
    pn.some(x => x.op === "NIC_TX"), pn.some(x => x.op === "NIC_RX"),
    cu.some(x => x.op === "TCP_CONNECT"), cu.some(x => x.op === "SYS_SEND"),
    sys.length === 24, bl.some(x => x.includes("/etc/passwd")),
    pk.some(x => x.op === "SYS_SOCKET"), pk.some(x => x.op === "NIC_RX"),
    pk.some(x => x.op === "VERIFY"), pk.some(x => x.op === "FS_WRITE"), pk.some(x => x.op === "CHMOD"),
    dm.some(x => x.op === "SYS_MMAP"), dm.some(x => x.op === "SYS_IOCTL"),
    dm.some(x => x.op === "IOWRITE"), dm.some(x => x.op === "FRAME_PRESENT"),
    bl.some(x => x.includes("/dev/fb0")), bl.some(x => x.includes("/bin/doom"))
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
  const ns = ["TERMINAL", "TASKS", "CPU", "MEMORY", "DISK", "FS", "KERNEL", "ROM", "NET", "VIDEO"]
  const s = Object.fromEntries(ns.map(n => [n, w.worksheets.add(n)]))
  for (const x of Object.values(s)) x.showGridLines = false
  const cmdLast = cmds.length + 3, romLast = rr.length + 3, fsLast = bl.length + 3

  head(s.TERMINAL, "A1:H1", "SheetOS v0.3")
  s.TERMINAL.getRange("A3:H3").merge(); s.TERMINAL.getRange("A3").values = [["Sheets32 / 1024 KB / mmu+cow / preemptive / sfs1 / net0 / fb0 / init ok"]]
  s.TERMINAL.getRange("A5").values = [["$"]]; s.TERMINAL.getRange("B5:H5").merge(); s.TERMINAL.getRange("B5").values = [[boot]]
  s.TERMINAL.getRange("B7:H25").merge(); s.TERMINAL.getRange("B7").formulas = [["=TEXTJOIN(\"\",TRUE,'CPU'!$N$10:$N$265)"]]
  s.TERMINAL.getRange("A28:H28").merge(); s.TERMINAL.getRange("A28").formulas = [["=\"ticks=\"&COUNT('CPU'!$B$10:$B$265)&\"  pid=\"&IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>\"\"),'CPU'!$B$10:$B$265),0)&\"  mode=\"&IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>\"\"),'CPU'!$C$10:$C$265),\"KERNEL\")"]]
  s.TERMINAL.getRange("A30:H30").merge(); s.TERMINAL.getRange("A30").values = [["edit B5 and press Enter. type help for the complete command index"]]
  s.TERMINAL.getRange("A1:H32").format.fill = bg
  s.TERMINAL.getRange("B5:H5").format = { fill: "#0d2014", font: { name: "Consolas", size: 11, color: ink }, borders: { preset: "outside", style: "thin", color: dim } }
  s.TERMINAL.getRange("B7:H25").format = { fill: bg, font: { name: "Consolas", size: 11, color: fg }, wrapText: true, verticalAlignment: "top" }
  s.TERMINAL.getRange("A3:H3").format.font = { name: "Consolas", size: 9, color: dim }
  s.TERMINAL.getRange("A28:H30").format.font = { name: "Consolas", size: 9, color: dim }
  s.TERMINAL.getRange("A1:H1").format.rowHeight = 30; s.TERMINAL.getRange("B7:H25").format.rowHeight = 18
  widths(s.TERMINAL, [4, 18, 18, 18, 18, 18, 18, 18])

  head(s.KERNEL, "A1:L1", "KERNEL DEBUGGER")
  s.KERNEL.getRange("A3:B10").values = [["key", "value"], ["quantum", q], ["clock", 255], ["pages", 256], ["mode", "preemptive"], ["abi", "sheets32-24"], ["net", "10.0.0.1/24"], ["video", "/dev/fb0 32x18"]]
  s.KERNEL.getRange("D3:E3").values = [["command", "program"]]
  s.KERNEL.getRange("D4:E" + cmdLast).values = cmds
  s.KERNEL.getRange("H3:I3").values = [["key", "text"]]
  const outs = [
    ["help", "SheetOS 0.3 command index\nsystem: uname -a | id | whoami | pwd | uptime | free | df | mount | dmesg | ps\nfiles: ls | ls /bin | ls /home/user | cat <path> | echo <text>\nprograms: ./hello | ./getpid | ./forktest | ./mmaptest | ./sleep | kill 9 | ./priv | demo\nipc/net: cat users.txt | grep kevin | sort | ip addr | ping 10.0.0.2 | curl http://10.0.0.2/\npackages: pkg install doom | pkg list | pkg info doom\ngames: doom | doom left | doom right | doom fire  (open VIDEO)\ninspect tabs: CPU TASKS MEMORY DISK FS KERNEL ROM NET VIDEO\nmore: help commands | help syscalls | help isa | help fs\n"],
    ["helpc", "COMMANDS\nhelp  uname -a  pwd  whoami  id  uptime  free  df  mount  dmesg  ps\nls  ls /bin  ls /home/user  cat <path>  echo <text>\n./hello  ./getpid  ./forktest  ./mmaptest  ./sleep  kill 9  ./priv  demo\ncat users.txt | grep kevin | sort  ip addr  ping 10.0.0.2  curl http://10.0.0.2/\npkg install doom  pkg list  pkg info doom  doom  doom left  doom right  doom fire\n"],
    ["helps", "SYSCALL ABI  R0=no R1..R3=args return=R0\n0 EXIT  1 WRITE  2 READ  3 OPEN  4 CLOSE  5 FORK  6 EXEC  7 WAIT\n8 MMAP  9 BRK  10 GETPID  11 PIPE  12 SLEEP  13 KILL  14 SIGNAL\n15 SOCKET  16 SEND  17 RECV  18 DUP  19 CHDIR  20 IOCTL  21 STAT\n22 GETTIME  23 REBOOT\n"],
    ["helpi", "SHEETS32 ISA\nmath: MOV MOVI ADD SUB MUL DIV MOD AND OR XOR SHL SHR CMP\nflow: JMP JZ JNZ CALL RET\nmemory: LOAD STORE PUSH POP MAP UNMAP\ncontrol: SYSCALL IRET HALT IOREAD IOWRITE\nprivileged: IRET MAP UNMAP HALT IOREAD IOWRITE\n"],
    ["helpf", "SFS1\n/  /bin  /home/user  /etc  /dev  /proc  /pkg\ndevices: /dev/console /dev/null /dev/random /dev/tty /dev/fb0\nproc: /proc/cpuinfo /proc/meminfo /proc/uptime /proc/net /proc/gpuinfo\npaths are resolved by SYS_OPEN and data is read from packed disk blocks\n"],
    ["hello", "hello from inside a spreadsheet\n"], ["uname", "SheetOS sheets32 0.3-preempt smp=1 fb0=32x18\n"],
    ["pwd", "/home/user\n"], ["who", "root\n"], ["id", "uid=0(root) gid=0(root) groups=0(root)\n"],
    ["df", "Filesystem  Blocks  Used  Free  Use%  Mounted\nsfs1          256    25   231   10%  /\n"],
    ["mount", "/dev/sheet0 on / type sfs1 (rw)\nproc on /proc type proc (ro)\ndev on /dev type devfs (rw)\n"],
    ["dmesg", "[0] sheets32 boot\n[1] mmu: 256 pages\n[2] timer: quantum 20\n[3] sfs1: mounted /\n[4] net0: 10.0.0.1/24\n[5] fb0: 32x18x6 cell framebuffer\n[6] init: scheduler online\n"],
    ["ls", null], ["lsb", null], ["lsh", null], ["ps", null], ["uptime", null], ["free", null],
    ["cat", null], ["echo", null], ["getpid", "4\n"], ["fork", "parent pid=4 child pid=9 cow=on\nchild exited 0\n"],
    ["mmap", "mmap 0x00090000 len=4096 rw ok; value=42; unmapped\n"], ["sleep", "slept 8 ticks; woke by timer irq\n"],
    ["kill", "pid 9: terminated by signal 15\n"],
    ["ip", "1: lo  inet 127.0.0.1/8 UP\n2: net0  inet 10.0.0.1/24 UP\n"],
    ["ping", "64 bytes from 10.0.0.2: icmp_seq=1 ttl=64 time=5 ticks\n1 packets transmitted, 1 received\n"],
    ["curl", "HTTP/1.1 200 OK\nContent-Type: text/plain\nContent-Length: 25\n\nhello from google sheets\n"],
    ["pkg", "fetch sheet://repo/doom.pkg [4096 bytes]\nsha256 6e2d7b... ok\ninstalled /bin/doom mode 0755\nrun: doom\n"],
    ["pkgl", "NAME   VERSION  STATE      SIZE\ndoom   0.3      installed  4096\n"],
    ["pkgi", "doom 0.3 - clean-room 32x18 cell renderer\nabi sheets32-24; device /dev/fb0; package /pkg/doom.pkg\n"],
    ["doom", "DOOM started on /dev/fb0\nopen VIDEO; controls: doom left | doom right | doom fire\n"],
    ["bad", "sh: command not found; type help\n"]
  ]
  const outLast = outs.length + 3
  s.KERNEL.getRange("H4:I" + outLast).values = outs
  const oi = k => 4 + outs.findIndex(x => x[0] === k)
  const lr = p => bl.map((x,i) => [x.split("|")[2],i+4]).filter(x => x[0].startsWith(p)).map(x => `'FS'!$E$${x[1]}`).join(",")
  s.KERNEL.getRange("A20").values = [["ls cache"]]; s.KERNEL.getRange("B20").formulas = [[`=TEXTJOIN("   ",TRUE,${lr("/bin/")})&CHAR(10)`]]
  s.KERNEL.getRange("A21").values = [["pipe 1"]]
  s.KERNEL.getRange("B21").formulas = [[`=IF(ISNUMBER(SEARCH("kevin",VLOOKUP("/home/user/users.txt",'FS'!$D$4:$F$${fsLast},3,FALSE))),"kevin"&CHAR(10)&"kevin42"&CHAR(10),"")`]]
  s.KERNEL.getRange("I" + oi("ls")).formulas = [[`=TEXTJOIN("   ",TRUE,'FS'!$E$5,'FS'!$E$6,'FS'!$E$8,'FS'!$E$9,'FS'!$E$10)&CHAR(10)`]]
  s.KERNEL.getRange("I" + oi("lsb")).formulas = [["=B20"]]
  s.KERNEL.getRange("I" + oi("lsh")).formulas = [[`=TEXTJOIN("   ",TRUE,${lr("/home/user/")})&CHAR(10)`]]
  s.KERNEL.getRange("I" + oi("ps")).formulas = [["=\"PID  STATE      CPU  COMMAND\"&CHAR(10)&\"1    SLEEPING    0%  init\"&CHAR(10)&\"2    READY      \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,2)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  a\"&CHAR(10)&\"3    READY      \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,3)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  b\"&CHAR(10)&\"4    RUNNING    \"&TEXT(COUNTIF('CPU'!$B$10:$B$265,4)/MAX(1,COUNT('CPU'!$B$10:$B$265)),\"0%\")&\"  sh\"&CHAR(10)"]]
  s.KERNEL.getRange("I" + oi("uptime")).formulas = [["=\"up \"&TEXT(COUNT('CPU'!$B$10:$B$265)/800,\"0.000\")&\" sec, load: \"&TEXT(COUNT('CPU'!$B$10:$B$265)/256,\"0.00\")&CHAR(10)"]]
  s.KERNEL.getRange("I" + oi("free")).formulas = [["=\"MemTotal  1048576\"&CHAR(10)&\"MemUsed   \"&COUNT('CPU'!$B$10:$B$265)*64&CHAR(10)&\"MemFree   \"&(1048576-COUNT('CPU'!$B$10:$B$265)*64)&CHAR(10)"]]
  s.KERNEL.getRange("I" + oi("echo")).formulas = [["=MID('TERMINAL'!$B$5,6,999)&CHAR(10)"]]
  s.KERNEL.getRange("I" + oi("cat")).formulas = [[`=IFERROR(IF(MID('TERMINAL'!$B$5,5,1)="/",VLOOKUP(MID('TERMINAL'!$B$5,5,999),'FS'!$D$4:$F$${fsLast},3,FALSE),VLOOKUP("/home/user/"&MID('TERMINAL'!$B$5,5,999),'FS'!$D$4:$F$${fsLast},3,FALSE))&CHAR(10),"cat: no such file"&CHAR(10))`]]
  s.KERNEL.getRange("K3:L3").values = [["syscall", "no"]]
  s.KERNEL.getRange("K4:L" + (sys.length + 3)).values = sys
  for (const r of ["A3:B10", `D3:E${cmdLast}`, `H3:I${outLast}`, `K3:L${sys.length + 3}`]) s.KERNEL.getRange(r).format.borders = { preset: "all", style: "thin", color: dim }
  s.KERNEL.getRange("A3:L3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.KERNEL.getRange("A1:L" + Math.max(cmdLast, outLast, sys.length + 3, 24)).format.fill = bg
  s.KERNEL.getRange("A3:L3").format.fill = hi
  widths(s.KERNEL, [12, 28, 3, 34, 14, 3, 3, 15, 44, 3, 14, 8])

  head(s.ROM, "A1:H1", "ROM / ELF-ISH TEXT")
  s.ROM.getRange("A3:H3").values = [["key", "addr", "mode", "op", "a", "b", "event", "out"]]
  s.ROM.getRange("A4:H" + romLast).values = rr
  s.ROM.getRange("A1:H" + romLast).format.fill = bg
  s.ROM.getRange("A3:H3").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.ROM.getRange("A3:H" + romLast).format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  s.ROM.freezePanes.freezeRows(3); widths(s.ROM, [15, 9, 10, 21, 20, 15, 16, 12])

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
  const fr = p => 4 + bl.findIndex(x => x.split("|")[2] === p)
  s.FS.getRange("F" + fr("/proc/meminfo")).formulas = [["=\"MemTotal:       1048576 bytes\"&CHAR(10)&\"MemFree:        \"&(1048576-COUNT('CPU'!$B$10:$B$265)*64)&\" bytes\"&CHAR(10)&\"Processes:             9\"&CHAR(10)&\"SpreadsheetCells:  42069\""]]
  s.FS.getRange("F" + fr("/proc/uptime")).formulas = [["=TEXT(COUNT('CPU'!$B$10:$B$265)/800,\"0.000\")&\" \"&TEXT(COUNTBLANK('CPU'!$B$10:$B$265)/800,\"0.000\")"]]
  s.FS.getRange("F" + fr("/proc/net")).formulas = [["=\"Inter-| Receive | Transmit\"&CHAR(10)&\"net0: \"&COUNTIF('CPU'!$E$10:$E$265,\"NIC_RX\")&\" packets | \"&COUNTIF('CPU'!$E$10:$E$265,\"NIC_TX\")&\" packets\""]]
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
    s.CPU.getRange("O" + r).formulas = [[`=IFERROR(VLOOKUP('TERMINAL'!$B$5,'KERNEL'!$D$4:$E$${cmdLast},2,FALSE),IF(LEFT('TERMINAL'!$B$5,5)="echo ","echo",IF(LEFT('TERMINAL'!$B$5,4)="cat ","cat","bad")))`]]
    s.CPU.getRange("P" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,A${r},INT((A${r}-3)/(2*'KERNEL'!$B$4))*'KERNEL'!$B$4+MOD(A${r}-3,'KERNEL'!$B$4)),IF(O${r}="pipe",IF(A${r}<4,A${r},INT((A${r}-4)/6)*2+MOD(A${r}-4,2)),A${r}))`]]
    const e = `=IF(O${r}="demo",IF(A${r}<3,CHOOSE(A${r}+1,"SYS_EXEC","FORK","FORK"),CHOOSE(MOD(P${r},4)+1,"MOVI","MOVI","SYSCALL","SYS_WRITE")),IF(O${r}="pipe",IF(A${r}<4,CHOOSE(A${r}+1,"SYS_EXEC","PIPE","FORK","FORK"),IF(A${r}>=22,"IDLE",IF(B${r}=5,CHOOSE(P${r}+1,"SYS_OPEN","SYS_READ","PIPE_WRITE","YIELD","JMP","EXIT"),IF(B${r}=6,CHOOSE(P${r}+1,"PIPE_READ","GREP","PIPE_WRITE","YIELD","JMP","EXIT"),CHOOSE(P${r}+1,"PIPE_READ","SORT","MOVI","SYSCALL","SYS_WRITE","EXIT"))))),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},4,FALSE),"IDLE")))`
    s.CPU.getRange("E" + r).formulas = [[e]]
    s.CPU.getRange("B" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,4,2+MOD(INT((A${r}-3)/'KERNEL'!$B$4),2)),IF(O${r}="pipe",IF(A${r}<4,4,IF(A${r}<22,5+MOD(INT((A${r}-4)/2),3),"")),IF(E${r}="IDLE","",4)))`]]
    s.CPU.getRange("C" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,"KERNEL",IF(MOD(P${r},4)=3,"KERNEL","USER")),IF(O${r}="pipe",IF(A${r}<4,"KERNEL",IF(OR(E${r}="MOVI",E${r}="GREP",E${r}="SORT",E${r}="JMP"),"USER","KERNEL")),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},3,FALSE),"KERNEL")))`]]
    s.CPU.getRange("D" + r).formulas = [[`=IF(O${r}="demo",IF(A${r}<3,16+A${r},IF(B${r}=2,512+MOD(P${r},4),528+MOD(P${r},4))),IF(O${r}="pipe",IF(A${r}<4,32+A${r},IF(B${r}="",0,768+(B${r}-5)*16+P${r})),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},2,FALSE),0)))`]]
    s.CPU.getRange("F" + r).formulas = [[`=IF(O${r}="demo",IF(E${r}="MOVI",IF(MOD(P${r},4)=0,"R0","R1"),0),IF(O${r}="pipe",IF(E${r}="MOVI","R0",0),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},5,FALSE),0)))`]]
    s.CPU.getRange("G" + r).formulas = [[`=IF(O${r}="demo",IF(E${r}="MOVI",IF(MOD(P${r},4)=0,1,IF(B${r}=2,65,66)),0),IF(O${r}="pipe",IF(E${r}="MOVI",1,0),IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},6,FALSE),0)))`]]
    s.CPU.getRange("H" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R0"),G${r},IF(B${r}=B${pr},H${pr},0))`]]
    s.CPU.getRange("I" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R1"),G${r},IF(B${r}=B${pr},I${pr},0))`]]
    s.CPU.getRange("J" + r).formulas = [[`=IF(AND(E${r}="MOVI",F${r}="R2"),G${r},IF(B${r}=B${pr},J${pr},0))`]]
    s.CPU.getRange("K" + r).formulas = [[`=IF(B${r}="",0,1048576-B${r}*4096)`]]
    s.CPU.getRange("L" + r).formulas = [[`=IF(E${r}="TIMER","TIMER",IF(AND(O${r}="demo",A${r}>=3,MOD(A${r}-2,'KERNEL'!$B$4)=0),"TIMER",IF(AND(O${r}="pipe",A${r}>=5,A${r}<22,MOD(A${r}-3,2)=0),"TIMER","")))`]]
    s.CPU.getRange("M" + r).formulas = [[`=IF(L${r}="TIMER","SAVE / RESTORE",IF(E${r}="SYSCALL","TRAP",IF(O${r}="pipe",E${r},IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},7,FALSE),E${r}))))`]]
    const key = `IFERROR(VLOOKUP(O${r}&"|"&P${r},'ROM'!$A$4:$H$${romLast},8,FALSE),"")`
    s.CPU.getRange("N" + r).formulas = [[`=IF(E${r}="PROTECTION_FAULT","SheetOS: segmentation fault"&CHAR(10)&"PID "&B${r}&" attempted privileged instruction HALT"&CHAR(10),IF(E${r}<>"SYS_WRITE","",IF(O${r}="demo",IF(B${r}=2,"A","B"),IF(O${r}="pipe",IF(AND(B${r}=7,P${r}=4),'KERNEL'!$B$21,""),IFERROR(VLOOKUP(${key},'KERNEL'!$H$4:$I$${outLast},2,FALSE),"")))))`]]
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
  s.MEMORY.getRange("A3:B3").values = [["page", "words / 9 x pcb"]]
  const last = `IFERROR(LOOKUP(2,1/('CPU'!$B$10:$B$265<>""),'CPU'!$B$10:$B$265),1)`
  const cmd = `'TERMINAL'!$B$5`
  const rec = []
  for (let pid = 1; pid <= 9; pid++) {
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
  s.TASKS.getRange("A3:D4").values = [["metric","value","metric","value"],["ticks",0,"processes",9]]
  s.TASKS.getRange("B4").formulas = [["=COUNT('CPU'!$B$10:$B$265)"]]
  s.TASKS.getRange("A6:H6").values = [["PID","COMMAND","STATE","CPU","PC","SP","PRI","TICKS"]]
  const nm = ["init","a","b","sh","cat","grep","sort","clock","child"]
  for (let i = 0; i < 9; i++) {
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
  s.TASKS.getRange("D7:D15").format.numberFormat = "0%"
  s.TASKS.getRange("A1:H19").format.fill = bg
  s.TASKS.getRange("A6:H6").format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  s.TASKS.getRange("A6:H15").format.borders = { preset: "inside", style: "thin", color: "#14351f" }
  s.TASKS.getRange("C7:C15").conditionalFormats.add("containsText", { text: "RUNNING", format: { fill: "#174a2e", font: { color: "#7cff9b", bold: true } } })
  s.TASKS.getRange("C7:C15").conditionalFormats.add("containsText", { text: "EXITED", format: { font: { color: "#777777" } } })
  widths(s.TASKS, [8,17,14,10,14,14,8,10])

  head(s.NET, "A1:H1", "NET0 / VIRTUAL STACK")
  s.NET.getRange("A3:D3").values = [["device","address","state","mtu"]]
  s.NET.getRange("A4:D5").values = [["lo","127.0.0.1/8","UP",65535],["net0","10.0.0.1/24","UP",1500]]
  s.NET.getRange("A8:D8").values = [["route","via","dev","flags"]]
  s.NET.getRange("A9:D10").values = [["10.0.0.0/24","0.0.0.0","net0","U"],["0.0.0.0/0","10.0.0.254","net0","UG"]]
  s.NET.getRange("F3:H3").values = [["counter","value","source"]]
  s.NET.getRange("F4:F10").values = [["tx packets"],["rx packets"],["sockets"],["tcp connects"],["icmp echo"],["drops"],["queue"]]
  s.NET.getRange("G4").formulas = [["=COUNTIF('CPU'!$E$10:$E$265,\"NIC_TX\")"]]
  s.NET.getRange("G5").formulas = [["=COUNTIF('CPU'!$E$10:$E$265,\"NIC_RX\")"]]
  s.NET.getRange("G6").formulas = [["=COUNTIF('CPU'!$E$10:$E$265,\"SYS_SOCKET\")"]]
  s.NET.getRange("G7").formulas = [["=COUNTIF('CPU'!$E$10:$E$265,\"TCP_CONNECT\")"]]
  s.NET.getRange("G8").formulas = [["=COUNTIF('CPU'!$M$10:$M$265,\"ipv4 icmp echo\")"]]
  s.NET.getRange("G9").values = [[0]]; s.NET.getRange("G10").formulas = [["=MAX(0,G4-G5)"]]
  s.NET.getRange("H4:H10").values = [["NIC_TX"],["NIC_RX"],["SYS_SOCKET"],["TCP_CONNECT"],["ICMP"],["driver"],["tx-rx"]]
  s.NET.getRange("A13:H13").values = [["layer","ethernet","arp","ipv4","icmp","tcp","http","driver"]]
  s.NET.getRange("A14:H14").values = [["state","UP","READY","READY","READY","READY","READY","cell nic"]]
  s.NET.getRange("A1:H17").format.fill = bg
  for (const r of ["A3:D5","A8:D10","F3:H10","A13:H14"]) s.NET.getRange(r).format.borders = { preset: "all", style: "thin", color: dim }
  for (const r of ["A3:D3","A8:D8","F3:H3","A13:H13"]) s.NET.getRange(r).format = { fill: hi, font: { name: "Consolas", bold: true, color: ink } }
  widths(s.NET, [18,19,14,14,14,18,14,18])

  head(s.VIDEO, "A1:AH1", "SHEETFB0 / DOOM CELL PORT")
  s.VIDEO.getRange("A3:G3").merge(); s.VIDEO.getRange("A3").formulas = [["=\"state \"&IF(LEFT('TERMINAL'!$B$5,4)=\"doom\",\"RUNNING\",\"OFFLINE\")"]]
  s.VIDEO.getRange("H3:M3").merge(); s.VIDEO.getRange("H3").formulas = [["=\"frame \"&COUNTIF('CPU'!$E$10:$E$265,\"FRAME_PRESENT\")"]]
  s.VIDEO.getRange("N3:S3").merge(); s.VIDEO.getRange("N3").values = [["mmio /dev/fb0"]]
  s.VIDEO.getRange("T3:AH3").merge(); s.VIDEO.getRange("T3").values = [["doom | left | right | fire"]]
  for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
    const r = y + 5, c = x + 1
    const sh = `IF('TERMINAL'!$B$5="doom left",5,IF('TERMINAL'!$B$5="doom right",-5,0))`
    const a = `ABS((COLUMN()-17)-${sh})`
    const z = `=IF(LEFT('TERMINAL'!$B$5,4)<>"doom",6,IF(AND(ROW()>=8,ROW()<=13,${a}<=IF(ROW()<10,1,2)),4,IF(AND('TERMINAL'!$B$5="doom fire",ROW()>=14,ROW()<=20,ABS(COLUMN()-17)<=INT((ROW()-13)/2)),5,IF(AND(ROW()>=20,ABS(COLUMN()-17)<=ROW()-19),3,IF(ROW()>=16,1,IF(OR(COLUMN()<=5+INT((ROW()-5)/2),COLUMN()>=30-INT((ROW()-5)/2)),2+MOD(COLUMN()+ROW(),2),0))))))`
    s.VIDEO.getCell(r - 1, c).formulas = [[z]]
  }
  const fb = s.VIDEO.getRange("B5:AG22")
  fb.format = { fill: "#020202", font: { name: "Consolas", size: 1, color: "#020202" }, horizontalAlignment: "center", verticalAlignment: "center", borders: { preset: "outside", style: "thin", color: "#51606f" } }
  fb.format.numberFormat = ";;;"
  for (const [n, col] of [[0,"#111827"],[1,"#40372f"],[2,"#7f1d1d"],[3,"#3d1010"],[4,"#ef4423"],[5,"#ffd166"],[6,"#020202"]]) {
    fb.conditionalFormats.add("cellIs", { operator: "equal", formula: n, format: { fill: col, font: { color: col } } })
  }
  s.VIDEO.getRange("A24:AH24").merge(); s.VIDEO.getRange("A24").formulas = [["=IF(LEFT('TERMINAL'!$B$5,4)=\"doom\",\"E1M1 / cell renderer active / input=\"&'TERMINAL'!$B$5,\"run pkg install doom, then doom\")"]]
  s.VIDEO.getRange("A1:AH25").format.fill = bg
  s.VIDEO.getRange("B5:AG22").format.fill = "#020202"
  s.VIDEO.getRange("A3:AH3").format = { fill: hi, font: { name: "Consolas", size: 8, bold: true, color: ink }, verticalAlignment: "center" }
  s.VIDEO.getRange("A24:AH24").format = { fill: hi, font: { name: "Consolas", size: 9, color: fg }, horizontalAlignment: "center" }
  s.VIDEO.getRange("A1:AH1").format.rowHeight = 28; s.VIDEO.getRange("A3:AH3").format.rowHeight = 20
  for (let r = 5; r <= 22; r++) s.VIDEO.getRange("A" + r + ":AH" + r).format.rowHeight = 14
  widths(s.VIDEO, [2,...Array(32).fill(3.4),2])

  for (const x of Object.values(s)) {
    const u = x.getUsedRange()
    if (u) { u.format.font.name = "Consolas"; u.format.font.color = fg }
  }
  await fs.mkdir(path.dirname(dst), { recursive: true })
  const out = await SpreadsheetFile.exportXlsx(w); await out.save(dst)
  const pv = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "preview")
  await fs.mkdir(pv, { recursive: true })
  for (const n of ns) {
    const b = await w.render({ sheetName: n, autoCrop: "all", scale: 1, format: "png" })
    await fs.writeFile(path.join(pv, n.toLowerCase() + ".png"), new Uint8Array(await b.arrayBuffer()))
  }
  const ck = await w.inspect({ kind: "table", sheetId: "TERMINAL", range: "A1:H30", include: "values,formulas", tableMaxRows: 30, tableMaxCols: 8, maxChars: 5000 })
  const er = await w.inspect({ kind: "match", searchTerm: "#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A", options: { useRegex: true, maxResults: 100 }, summary: "err", maxChars: 3000 })
  process.stdout.write(ck.ndjson + "\n" + er.ndjson + "\n" + dst + "\n")
}

const a = process.argv[2] || "test"
if (a === "test") test()
else if (a === "build") await build(path.resolve(process.argv[3] || "SheetOS.xlsx"), process.argv[4] || "./hello")
else throw new Error("test | build")
