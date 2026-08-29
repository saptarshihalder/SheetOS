import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const op = { nop:0,movi:1,add:2,subi:3,jmp:4,jnz:5,syscall:6,halt:7,mov:8,load:9,store:10,ksys:20,iret:21,ksave:22,ksched:23,kexit:24,kfault:25,priv:30 }

const src = `
.org 10
help:
movi 0 1
movi 1 1
syscall
movi 0 0
syscall

.org 20
hello:
movi 0 1
movi 1 2
syscall
movi 0 0
syscall

.org 30
fib:
movi 0 0
movi 1 1
movi 2 10
fib_loop:
mov 3 1
add 1 0 1
mov 0 3
subi 2 1
jnz 2 fib_loop
mov 3 1
movi 0 2
mov 1 3
syscall
movi 0 0
syscall

.org 50
uname:
movi 0 1
movi 1 3
syscall
movi 0 0
syscall

.org 60
forktest:
movi 0 6
syscall
jnz 0 fork_parent
movi 0 1
movi 1 5
syscall
movi 0 0
syscall
fork_parent:
movi 0 1
movi 1 4
syscall
movi 0 0
syscall

.org 80
ps:
movi 0 4
syscall
movi 0 0
syscall

.org 90
getpid:
movi 0 3
syscall
mov 1 0
movi 0 2
syscall
movi 0 0
syscall

.org 100
task_a:
movi 2 5
a_loop:
movi 0 1
movi 1 6
syscall
subi 2 1
jnz 2 a_loop
movi 0 0
syscall

.org 120
task_b:
movi 2 5
b_loop:
movi 0 1
movi 1 7
syscall
subi 2 1
jnz 2 b_loop
movi 0 0
syscall

.org 140
badpriv:
priv

.org 150
memtest:
movi 0 42
store 0 0
load 3 0
movi 0 2
mov 1 3
syscall
movi 0 0
syscall

.org 170
bad:
movi 0 1
movi 1 8
syscall
movi 0 0
syscall

.org 180
boot:
movi 0 1
movi 1 9
syscall
movi 0 0
syscall

.org 900
sys_handler:
ksys
iret

.org 910
exit_handler:
kexit

.org 920
timer_handler:
ksave
ksched
iret

.org 930
fault_handler:
kfault
`

function asm(s) {
  const rows = [], labels = {}, fix = []
  let pc = 0
  for (const raw of s.split(/\r?\n/)) {
    const line = raw.replace(/;.*/, "").trim()
    if (!line) continue
    const a = line.split(/\s+/)
    if (a[0] === ".org") { pc = Number(a[1]); continue }
    if (a[0].endsWith(":")) { labels[a[0].slice(0,-1)] = pc; continue }
    if (!(a[0] in op)) throw new Error("bad op " + a[0])
    const z = [pc,op[a[0]],0,0,0,line]
    for (let i=1;i<a.length&&i<4;i++) {
      const n = Number(a[i])
      if (Number.isNaN(n)) fix.push([rows.length,i+1,a[i]])
      else z[i+1] = n
    }
    rows.push(z); pc++
  }
  for (const [r,c,n] of fix) {
    if (!(n in labels)) throw new Error("bad label " + n)
    rows[r][c] = labels[n]
  }
  return { rows, labels }
}

const a = asm(src), rom = new Map(a.rows.map(x=>[x[0],x]))
const cmds = [
  ["help",1,a.labels.help],["./hello",2,a.labels.hello],["./fib",3,a.labels.fib],
  ["uname -a",4,a.labels.uname],["./forktest",5,a.labels.forktest],["ps",6,a.labels.ps],
  ["demo",7,a.labels.task_a],["./priv",8,a.labels.badpriv],["./memtest",9,a.labels.memtest],
  ["./getpid",10,a.labels.getpid],["boot",11,a.labels.boot]
]
const str = new Map([
  [1,"SheetOS 0.4 real-core\ncommands: help  boot  uname -a  ps  demo\nprograms: ./hello  ./fib  ./getpid  ./forktest  ./memtest  ./priv\ninspect: CORE CPU TASKS MEMORY ROM SOURCE KERNEL FS\nrerun: set RUN to 0, then 1\n"],
  [2,"hello from a formula-executed user process\n"],
  [3,"SheetOS sheets32 0.4 iterative preemptive\n"],
  [4,"parent: fork returned child pid 2\n"],
  [5,"child: fork returned 0\n"],
  [6,"A"],[7,"B"],[8,"sh: command not found; type help\n"],
  [9,"boot: sheets32 ok\nboot: packed state ok\nboot: timer irq 3\nboot: kernel online\n"]
])

function init(c) {
  const x = cmds.find(v=>v[0]===c) || ["",99,a.labels.bad]
  const demo = x[1]===7
  return { id:x[1],tick:0,pid:1,mode:1,pc:x[2],r:[0,0,0,0],sp:1048572,q:0,ret:0,halt:0,fault:0,sys:0,sw:0,
    p:[{pc:x[2],r:[0,0,0,0],s:1},{pc:demo?a.labels.task_b:0,r:[0,0,0,0],s:demo?1:0},{pc:0,r:[0,0,0,0],s:0}],
    m:Array(8).fill(0),out:"" }
}

function nx(s, dead=false) {
  const on = s.p.map((x,i)=>x.s && !(dead && i===s.pid-1))
  for (let k=1;k<=3;k++) { const n=(s.pid-1+k)%3; if(on[n]) return n+1 }
  return 0
}

function step(s) {
  if (s.halt) return s
  const z = rom.get(s.pc) || [s.pc,99,0,0,0], [_,o,x,y,w] = z
  s.tick++
  if (s.mode===1) {
    if (o===1) s.r[x]=y
    else if (o===2) s.r[x]=s.r[y]+s.r[w]
    else if (o===3) s.r[x]-=y
    else if (o===4) s.pc=x-1
    else if (o===5 && s.r[x]!==0) s.pc=y-1
    else if (o===8) s.r[x]=s.r[y]
    else if (o===9) s.r[x]=s.m[y]||0
    else if (o===10) s.m[x]=s.r[y]
    if (o===6) { s.mode=0; s.ret=s.pc+1; s.pc=900; return s }
    if (o===7) { s.mode=0; s.pc=910; return s }
    if (o>=20) { s.mode=0; s.ret=s.pc; s.pc=930; s.fault=1; return s }
    s.pc++; s.q++
    if (s.q>=3 && s.p.filter(v=>v.s).length>1) { s.ret=s.pc; s.pc=920; s.mode=0; s.q=0 }
    return s
  }
  if (o===20) {
    s.sys++
    if (s.r[0]===0) s.pc=910
    else if (s.r[0]===1) { s.out += str.get(s.r[1])||"?"; s.pc=901 }
    else if (s.r[0]===2) { s.out += s.r[1]+"\n"; s.pc=901 }
    else if (s.r[0]===3) { s.r[0]=s.pid; s.pc=901 }
    else if (s.r[0]===4) { s.out += "PID STATE PC\n"+s.p.map((v,i)=>(i+1)+" "+(v.s?"READY":"EXIT")+" "+(i===s.pid-1?s.ret:v.pc)).join("\n")+"\n"; s.pc=901 }
    else if (s.r[0]===5) { s.r[0]=4096; s.m[0]=1; s.pc=901 }
    else if (s.r[0]===6 && !s.p[1].s) { s.p[1]={pc:s.ret,r:[0,s.r[1],s.r[2],s.r[3]],s:1}; s.r[0]=2; s.pc=901 }
    else { s.r[0]=-1; s.pc=901 }
  } else if (o===21) { s.mode=1; s.pc=s.ret; s.q=0 }
  else if (o===22) { s.p[s.pid-1]={pc:s.ret,r:[...s.r],s:1}; s.pc=921 }
  else if (o===23) {
    const n=nx(s); s.pid=n; s.ret=s.p[n-1].pc; s.r=[...s.p[n-1].r]; s.pc=922; s.sw++
  } else if (o===24 || o===25) {
    if (o===25) s.out += "segmentation fault pid "+s.pid+"\n"
    s.p[s.pid-1].s=0
    const n=nx(s)
    if (!n) s.halt=1
    else { s.pid=n; s.ret=s.p[n-1].pc; s.r=[...s.p[n-1].r]; s.pc=922; s.sw++ }
  } else s.halt=1
  return s
}

function run(c, lim=2000) {
  const s=init(c)
  for(let i=0;i<lim&&!s.halt;i++) step(s)
  return s
}

function test() {
  const h=run("./hello"), f=run("./fib"), d=run("demo"), k=run("./forktest"), m=run("./memtest"), p=run("./priv"), g=run("./getpid")
  const t=[
    a.labels.help===10,a.labels.sys_handler===900,a.rows.length>50,
    h.out.includes("formula-executed"),h.sys===2,h.halt===1,
    f.out.trim()==="89",f.tick>20,m.out.trim()==="42",m.m[0]===42,
    d.out.includes("A"),d.out.includes("B"),d.sw>0,d.tick>40,
    k.out.includes("parent"),k.out.includes("child"),k.sw>0,
    p.out.includes("segmentation fault"),p.fault===1,
    g.out.trim()==="1",cmds.length===11,str.size===9,
    a.rows.every(x=>Number.isInteger(x[0])&&Number.isInteger(x[1]))
  ]
  if(t.some(x=>!x)) throw new Error("bad "+t.map(Number).join(""))
  process.stdout.write("ok "+t.length+"\n")
}

const bg="#07100b",fg="#8dffac",dim="#3e8f58",ink="#d9ffe4",hi="#102d1b",red="#ff6b6b"
function head(s,r,t){s.getRange(r).merge();s.getRange(r.split(":")[0]).values=[[t]];s.getRange(r).format={fill:hi,font:{name:"Consolas",size:15,bold:true,color:ink},verticalAlignment:"center"}}
function widths(s,z){for(let i=0;i<z.length;i++)s.getRangeByIndexes(0,i,1,1).format.columnWidth=z[i]}

function vmf() {
  let f=`=LET(
dd,CHAR(124),cmd,'TERMINAL'!$B$5,run,'TERMINAL'!$B$3<>0,
want,IFERROR(VLOOKUP(cmd,'KERNEL'!$D$4:$F$20,2,FALSE),99),
ent,IFERROR(VLOOKUP(cmd,'KERNEL'!$D$4:$F$20,3,FALSE),170),
old,B8,parts,SPLIT(IF(old="","0",old),dd,FALSE,FALSE),
num,LAMBDA(ii,IFERROR(VALUE(INDEX(parts,1,ii)),0)),
txt,LAMBDA(ii,IFERROR(TO_TEXT(INDEX(parts,1,ii)),"")),
demo,want=7,
ini,TEXTJOIN(dd,FALSE,want,0,1,1,ent,0,0,0,0,1048572,0,0,0,0,0,0,ent,0,0,0,0,1,IF(demo,120,0),0,0,0,0,IF(demo,1,0),0,0,0,0,0,0,0,0,0,0,0,0,0,""),
IF(OR(NOT(run),num(1)<>want),ini,IF(num(13)=1,old,LET(
tk,num(2),pid,num(3),mo,num(4),ppc,num(5),rr0,num(6),rr1,num(7),rr2,num(8),rr3,num(9),ssp,num(10),qq,num(11),ret,num(12),hh,num(13),flt,num(14),sy,num(15),sw,num(16),
p1pc,num(17),p1r0,num(18),p1r1,num(19),p1r2,num(20),p1r3,num(21),p1s,num(22),
p2pc,num(23),p2r0,num(24),p2r1,num(25),p2r2,num(26),p2r3,num(27),p2s,num(28),
p3pc,num(29),p3r0,num(30),p3r1,num(31),p3r2,num(32),p3r3,num(33),p3s,num(34),
mm0,num(35),mm1,num(36),mm2,num(37),mm3,num(38),mm4,num(39),mm5,num(40),mm6,num(41),mm7,num(42),out,txt(43),
rw,IFERROR(MATCH(ppc,'ROM'!$A$4:$A$400,0),0),opc,IF(rw=0,99,INDEX('ROM'!$B$4:$B$400,rw)),aa,IF(rw=0,0,INDEX('ROM'!$C$4:$C$400,rw)),bb,IF(rw=0,0,INDEX('ROM'!$D$4:$D$400,rw)),cc,IF(rw=0,0,INDEX('ROM'!$E$4:$E$400,rw)),
reg,LAMBDA(xx,CHOOSE(xx+1,rr0,rr1,rr2,rr3)),
wd,IF(AND(mo=1,OR(opc=1,opc=2,opc=3,opc=8,opc=9)),aa,-1),
wv,SWITCH(opc,1,bb,2,reg(bb)+reg(cc),3,reg(aa)-bb,8,reg(bb),9,CHOOSE(bb+1,mm0,mm1,mm2,mm3,mm4,mm5,mm6,mm7),0),
ur0,IF(wd=0,wv,rr0),ur1,IF(wd=1,wv,rr1),ur2,IF(wd=2,wv,rr2),ur3,IF(wd=3,wv,rr3),
um0,IF(AND(mo=1,opc=10,aa=0),reg(bb),mm0),um1,IF(AND(mo=1,opc=10,aa=1),reg(bb),mm1),um2,IF(AND(mo=1,opc=10,aa=2),reg(bb),mm2),um3,IF(AND(mo=1,opc=10,aa=3),reg(bb),mm3),um4,IF(AND(mo=1,opc=10,aa=4),reg(bb),mm4),um5,IF(AND(mo=1,opc=10,aa=5),reg(bb),mm5),um6,IF(AND(mo=1,opc=10,aa=6),reg(bb),mm6),um7,IF(AND(mo=1,opc=10,aa=7),reg(bb),mm7),
trap,AND(mo=1,OR(opc=6,opc=7,opc>=20)),
upc,SWITCH(opc,4,aa,5,IF(reg(aa)<>0,bb,ppc+1),6,900,7,910,IF(opc>=20,930,ppc+1)),
uret,IF(trap,IF(opc=6,ppc+1,ppc),ret),umo,IF(trap,0,mo),
sysop,AND(mo=0,opc=20),forking,AND(sysop,rr0=6,p2s=0),
sout,IF(sysop,SWITCH(rr0,0,out,1,out&IFERROR(VLOOKUP(rr1,'KERNEL'!$H$4:$I$20,2,FALSE),"?"),2,out&TO_TEXT(rr1)&CHAR(10),3,out,4,out&"PID STATE PC"&CHAR(10)&"1 "&IF(p1s=1,"READY ","EXIT  ")&IF(pid=1,ret,p1pc)&CHAR(10)&"2 "&IF(p2s=1,"READY ","EXIT  ")&IF(pid=2,ret,p2pc)&CHAR(10)&"3 "&IF(p3s=1,"READY ","EXIT  ")&IF(pid=3,ret,p3pc)&CHAR(10),5,out,6,out,out&"bad syscall"&CHAR(10)),out),
fout,IF(AND(mo=0,opc=25),sout&"segmentation fault pid "&pid&CHAR(10),sout),
sr0,IF(sysop,SWITCH(rr0,3,pid,5,4096,6,IF(p2s=0,2,-1),ur0),ur0),sr1,ur1,sr2,ur2,sr3,ur3,
fp2pc,IF(forking,ret,p2pc),fp2r0,IF(forking,0,p2r0),fp2r1,IF(forking,rr1,p2r1),fp2r2,IF(forking,rr2,p2r2),fp2r3,IF(forking,rr3,p2r3),fp2s,IF(forking,1,p2s),
save,AND(mo=0,opc=22),
sp1pc,IF(AND(save,pid=1),ret,p1pc),sp1r0,IF(AND(save,pid=1),rr0,p1r0),sp1r1,IF(AND(save,pid=1),rr1,p1r1),sp1r2,IF(AND(save,pid=1),rr2,p1r2),sp1r3,IF(AND(save,pid=1),rr3,p1r3),
sp2pc,IF(AND(save,pid=2),ret,fp2pc),sp2r0,IF(AND(save,pid=2),rr0,fp2r0),sp2r1,IF(AND(save,pid=2),rr1,fp2r1),sp2r2,IF(AND(save,pid=2),rr2,fp2r2),sp2r3,IF(AND(save,pid=2),rr3,fp2r3),
sp3pc,IF(AND(save,pid=3),ret,p3pc),sp3r0,IF(AND(save,pid=3),rr0,p3r0),sp3r1,IF(AND(save,pid=3),rr1,p3r1),sp3r2,IF(AND(save,pid=3),rr2,p3r2),sp3r3,IF(AND(save,pid=3),rr3,p3r3),
exiting,AND(mo=0,OR(opc=24,opc=25)),e1s,IF(AND(exiting,pid=1),0,p1s),e2s,IF(AND(exiting,pid=2),0,fp2s),e3s,IF(AND(exiting,pid=3),0,p3s),
nx,IF(pid=1,IF(fp2s=1,2,IF(p3s=1,3,1)),IF(pid=2,IF(p3s=1,3,IF(p1s=1,1,2)),IF(p1s=1,1,IF(fp2s=1,2,3)))),
exn,IF(e1s+e2s+e3s=0,0,IF(pid=1,IF(e2s=1,2,IF(e3s=1,3,1)),IF(pid=2,IF(e3s=1,3,IF(e1s=1,1,2)),IF(e1s=1,1,IF(e2s=1,2,3))))),
sched,AND(mo=0,opc=23),chosen,IF(sched,nx,IF(exiting,exn,pid)),loadctx,OR(sched,AND(exiting,exn<>0)),
cpc,IF(chosen=0,0,CHOOSE(MAX(1,chosen),sp1pc,sp2pc,sp3pc)),cr0,IF(chosen=0,0,CHOOSE(MAX(1,chosen),sp1r0,sp2r0,sp3r0)),cr1,IF(chosen=0,0,CHOOSE(MAX(1,chosen),sp1r1,sp2r1,sp3r1)),cr2,IF(chosen=0,0,CHOOSE(MAX(1,chosen),sp1r2,sp2r2,sp3r2)),cr3,IF(chosen=0,0,CHOOSE(MAX(1,chosen),sp1r3,sp2r3,sp3r3)),
bpc,IF(mo=1,upc,SWITCH(opc,20,IF(rr0=0,910,901),21,ret,22,921,23,922,24,IF(exn=0,ppc,922),25,IF(exn=0,ppc,922),ppc)),
bmo,IF(AND(mo=0,opc=21),1,IF(mo=1,umo,0)),bret,IF(loadctx,cpc,uret),bpid,IF(loadctx,chosen,pid),
br0,IF(loadctx,cr0,sr0),br1,IF(loadctx,cr1,sr1),br2,IF(loadctx,cr2,sr2),br3,IF(loadctx,cr3,sr3),
bsw,sw+IF(OR(sched,AND(exiting,exn<>0)),1,0),bsy,sy+IF(sysop,1,0),bh,IF(AND(exiting,exn=0),1,hh),bf,IF(AND(mo=1,opc>=20),1,flt),
bm0,IF(AND(sysop,rr0=5),1,um0),q1,IF(mo=1,qq+1,IF(AND(mo=0,opc=21),0,qq)),active,e1s+e2s+e3s,
timer,AND(mo=1,opc<20,opc<>6,opc<>7,q1>=3,active>1),
fpc,IF(timer,920,bpc),fmo,IF(timer,0,bmo),fret,IF(timer,bpc,bret),fq,IF(timer,0,q1),
TEXTJOIN(dd,FALSE,want,tk+1,bpid,fmo,fpc,br0,br1,br2,br3,ssp,fq,fret,bh,bf,bsy,bsw,sp1pc,sp1r0,sp1r1,sp1r2,sp1r3,e1s,sp2pc,sp2r0,sp2r1,sp2r2,sp2r3,e2s,sp3pc,sp3r0,sp3r1,sp3r2,sp3r3,e3s,bm0,um1,um2,um3,um4,um5,um6,um7,fout)
))))`.replace(/\n\s*/g,"")
  const ns=`dd cmd run want ent old parts num txt demo ini ii tk pid mo ppc rr0 rr1 rr2 rr3 ssp qq ret hh flt sy sw p1pc p1r0 p1r1 p1r2 p1r3 p1s p2pc p2r0 p2r1 p2r2 p2r3 p2s p3pc p3r0 p3r1 p3r2 p3r3 p3s mm0 mm1 mm2 mm3 mm4 mm5 mm6 mm7 out rw opc aa bb cc reg xx wd wv ur0 ur1 ur2 ur3 um0 um1 um2 um3 um4 um5 um6 um7 trap upc uret umo sysop forking sout fout sr0 sr1 sr2 sr3 fp2pc fp2r0 fp2r1 fp2r2 fp2r3 fp2s save sp1pc sp1r0 sp1r1 sp1r2 sp1r3 sp2pc sp2r0 sp2r1 sp2r2 sp2r3 sp3pc sp3r0 sp3r1 sp3r2 sp3r3 exiting e1s e2s e3s nx exn sched chosen loadctx cpc cr0 cr1 cr2 cr3 bpc bmo bret bpid br0 br1 br2 br3 bsw bsy bh bf bm0 q1 active timer fpc fmo fret fq`.split(" ").sort((a,b)=>b.length-a.length)
  for(const n of ns)f=f.replace(new RegExp(`\\b${n}\\b`,"g"),`v_${n}`)
  return f.replace("segmentation fault v_pid ","segmentation fault pid ")
}

async function build(dst) {
  const {Workbook,SpreadsheetFile}=await import("@oai/artifact-tool")
  const w=Workbook.create(), names=["TERMINAL","CORE","CPU","TASKS","MEMORY","ROM","SOURCE","KERNEL","FS","README"]
  const s=Object.fromEntries(names.map(n=>[n,w.worksheets.add(n)]))
  for(const x of Object.values(s))x.showGridLines=false

  head(s.TERMINAL,"A1:H1","SheetOS v0.4 / REAL CORE")
  s.TERMINAL.getRange("A3").values=[["RUN"]];s.TERMINAL.getRange("B3").values=[[1]]
  s.TERMINAL.getRange("D3:H3").merge();s.TERMINAL.getRange("D3").values=[["0 resets the machine / 1 executes until halt"]]
  s.TERMINAL.getRange("A5").values=[["$"]];s.TERMINAL.getRange("B5:H5").merge();s.TERMINAL.getRange("B5").values=[["help"]]
  s.TERMINAL.getRange("B7:H22").merge();s.TERMINAL.getRange("B7").formulas=[["=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,43),\"booting...\")"]]
  s.TERMINAL.getRange("A25:H25").merge();s.TERMINAL.getRange("A25").formulas=[["=\"tick=\"&'CPU'!$B$4&\" pid=\"&'CPU'!$D$4&\" mode=\"&'CPU'!$F$4&\" halted=\"&'CPU'!$H$4"]]
  s.TERMINAL.getRange("A27:H27").merge();s.TERMINAL.getRange("A27").values=[["edit B5. for the same command again: set B3 to 0, then 1"]]
  s.TERMINAL.getRange("A1:H29").format.fill=bg
  s.TERMINAL.getRange("B3").format={fill:"#172b1c",font:{name:"Consolas",bold:true,color:ink},borders:{preset:"outside",style:"thin",color:dim}}
  s.TERMINAL.getRange("B5:H5").format={fill:"#0d2014",font:{name:"Consolas",size:11,color:ink},borders:{preset:"outside",style:"thin",color:dim}}
  s.TERMINAL.getRange("B7:H22").format={fill:bg,font:{name:"Consolas",size:11,color:fg},wrapText:true,verticalAlignment:"top"}
  widths(s.TERMINAL,[5,18,18,18,18,18,18,18])

  head(s.CORE,"A1:H1","SHEETS32 FEEDBACK CORE")
  s.CORE.getRange("A3:B6").values=[["signal","value"],["engine","iterative circular formula"],["state words",43],["quantum",3]]
  s.CORE.getRange("A8").values=[["state"]];s.CORE.getRange("B8:H12").merge();s.CORE.getRange("B8").formulas=[[vmf()]]
  s.CORE.getRange("A14:H14").merge();s.CORE.getRange("A14").values=[["B8 references B8: one recalculation iteration = one fetched and executed instruction"]]
  s.CORE.getRange("A16:B25").values=[["field","live value"],["command id",0],["tick",0],["pid",0],["mode",0],["pc",0],["r0",0],["r1",0],["r2",0],["r3",0]]
  for(let r=17;r<=25;r++)s.CORE.getRange("B"+r).formulas=[[ `=IFERROR(INDEX(SPLIT($B$8,CHAR(124),FALSE,FALSE),1,${r-16}),0)` ]]
  s.CORE.getRange("A1:H27").format.fill=bg;s.CORE.getRange("B8:H12").format={fill:"#020402",font:{name:"Consolas",size:8,color:fg},wrapText:true,verticalAlignment:"top",borders:{preset:"outside",style:"thin",color:dim}}
  s.CORE.getRange("A3:B6").format.borders={preset:"all",style:"thin",color:dim};widths(s.CORE,[16,28,14,14,14,14,14,14])

  head(s.CPU,"A1:H1","SHEETS32 CPU / LIVE DECODE")
  s.CPU.getRange("A3:H3").values=[["tick","value","pid","value","mode","value","halted","value"]]
  for(const [c,i] of [["B4",2],["D4",3],["F4",4],["H4",13]])s.CPU.getRange(c).formulas=[[ `=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${i}),0)` ]]
  s.CPU.getRange("A6:H6").values=[["reg","value","reg","value","reg","value","reg","value"]]
  for(const [c,i] of [["B7",6],["D7",7],["F7",8],["H7",9]])s.CPU.getRange(c).formulas=[[ `=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${i}),0)` ]]
  s.CPU.getRange("A4").values=[["CLOCK"]];s.CPU.getRange("C4").values=[["PROCESS"]];s.CPU.getRange("E4").values=[["MODE"]];s.CPU.getRange("G4").values=[["STOP"]]
  s.CPU.getRange("A7").values=[["R0"]];s.CPU.getRange("C7").values=[["R1"]];s.CPU.getRange("E7").values=[["R2"]];s.CPU.getRange("G7").values=[["R3"]]
  s.CPU.getRange("A10:F10").values=[["pc","op","a","b","c","decoded instruction"]]
  s.CPU.getRange("A11").formulas=[["=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,5),0)"]]
  s.CPU.getRange("B11:F11").formulas=[["=IFERROR(VLOOKUP(A11,'ROM'!$A$4:$F$400,2,FALSE),99)","=IFERROR(VLOOKUP(A11,'ROM'!$A$4:$F$400,3,FALSE),0)","=IFERROR(VLOOKUP(A11,'ROM'!$A$4:$F$400,4,FALSE),0)","=IFERROR(VLOOKUP(A11,'ROM'!$A$4:$F$400,5,FALSE),0)","=IFERROR(VLOOKUP(A11,'ROM'!$A$4:$F$400,6,FALSE),\"halted\")"]]
  s.CPU.getRange("A14:B17").values=[["counter","value"],["syscalls",0],["context switches",0],["stack pointer",0]]
  for(const [r,i] of [[15,15],[16,16],[17,10]])s.CPU.getRange("B"+r).formulas=[[ `=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${i}),0)` ]]
  s.CPU.getRange("A1:H20").format.fill=bg;for(const r of ["A3:H4","A6:H7","A10:F11","A14:B17"])s.CPU.getRange(r).format.borders={preset:"all",style:"thin",color:dim}
  s.CPU.getRange("A3:H3").format.fill=hi;s.CPU.getRange("A6:H6").format.fill=hi;s.CPU.getRange("A10:F10").format.fill=hi;widths(s.CPU,[18,16,18,16,18,16,18,18])

  head(s.TASKS,"A1:H1","PROCESS TABLE / PACKED PCBS")
  s.TASKS.getRange("A3:H3").values=[["pid","state","pc","r0","r1","r2","r3","ticks"]]
  for(let i=0;i<3;i++){
    const r=4+i,base=17+i*6
    s.TASKS.getRange("A"+r).values=[[i+1]]
    s.TASKS.getRange("B"+r).formulas=[[ `=IF(IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${base+5}),0)=0,\"EXIT\",IF('CPU'!$D$4=A${r},\"RUNNING\",\"READY\"))` ]]
    for(let j=0;j<5;j++)s.TASKS.getCell(r-1,j+2).formulas=[[ `=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${base+j}),0)` ]]
    s.TASKS.getRange("H"+r).formulas=[["=IF('CPU'!$D$4=A"+r+",'CPU'!$B$4,0)"]]
  }
  s.TASKS.getRange("A1:H9").format.fill=bg;s.TASKS.getRange("A3:H6").format.borders={preset:"all",style:"thin",color:dim};s.TASKS.getRange("A3:H3").format.fill=hi
  s.TASKS.getRange("B4:B6").conditionalFormats.add("containsText",{text:"RUNNING",format:{fill:"#174a2e",font:{color:"#7cff9b",bold:true}}});widths(s.TASKS,[8,14,12,10,10,10,10,10])

  head(s.MEMORY,"A1:H1","PACKED MEMORY / DATA PAGE")
  s.MEMORY.getRange("A3:B3").values=[["address","word"]]
  for(let i=0;i<8;i++){const r=4+i;s.MEMORY.getRange("A"+r).values=[[i*4]];s.MEMORY.getRange("B"+r).formulas=[[ `=IFERROR(INDEX(SPLIT('CORE'!$B$8,CHAR(124),FALSE,FALSE),1,${35+i}),0)` ]]}
  s.MEMORY.getRange("D3:H3").merge();s.MEMORY.getRange("D3").values=[["raw atomic state (packed text)"]]
  s.MEMORY.getRange("D4:H11").merge();s.MEMORY.getRange("D4").formulas=[["='CORE'!$B$8"]]
  s.MEMORY.getRange("A1:H13").format.fill=bg;s.MEMORY.getRange("A3:B11").format.borders={preset:"all",style:"thin",color:dim};s.MEMORY.getRange("A3:B3").format.fill=hi;s.MEMORY.getRange("D4:H11").format={fill:"#020402",font:{name:"Consolas",size:8,color:fg},wrapText:true,verticalAlignment:"top",borders:{preset:"outside",style:"thin",color:dim}};widths(s.MEMORY,[14,16,4,20,20,20,20,20])

  head(s.ROM,"A1:F1","UNIFIED INSTRUCTION MEMORY")
  s.ROM.getRange("A3:F3").values=[["addr","opcode","a","b","c","assembly"]];s.ROM.getRange("A4:F"+(a.rows.length+3)).values=a.rows
  s.ROM.getRange("A1:F"+(a.rows.length+4)).format.fill=bg;s.ROM.getRange("A3:F3").format.fill=hi;s.ROM.getRange("A3:F"+(a.rows.length+3)).format.borders={preset:"inside",style:"thin",color:"#14351f"};s.ROM.freezePanes.freezeRows(3);widths(s.ROM,[10,10,10,10,10,35])

  head(s.SOURCE,"A1:D1","SHEETS32 ASSEMBLY SOURCE")
  const sl=src.trim().split(/\r?\n/).map((x,i)=>[i+1,x])
  s.SOURCE.getRange("A3:B"+(sl.length+3)).values=[["line","source"],...sl];s.SOURCE.getRange("A1:D"+(sl.length+3)).format.fill=bg;s.SOURCE.getRange("A3:B3").format.fill=hi;s.SOURCE.getRange("A3:B"+(sl.length+3)).format.borders={preset:"inside",style:"thin",color:"#14351f"};s.SOURCE.freezePanes.freezeRows(3);widths(s.SOURCE,[9,55,4,4])

  head(s.KERNEL,"A1:I1","KERNEL / ABI")
  s.KERNEL.getRange("A3:B3").values=[["syscall","no"]];s.KERNEL.getRange("A4:B10").values=[["EXIT",0],["WRITE_STR",1],["WRITE_INT",2],["GETPID",3],["PS",4],["MMAP",5],["FORK",6]]
  s.KERNEL.getRange("D3:F3").values=[["command","id","entry"]];s.KERNEL.getRange("D4:F"+(cmds.length+3)).values=cmds
  s.KERNEL.getRange("H3:I3").values=[["string","data"]];s.KERNEL.getRange("H4:I"+(str.size+3)).values=[...str]
  for(const r of ["A3:B10","D3:F"+(cmds.length+3),"H3:I"+(str.size+3)])s.KERNEL.getRange(r).format.borders={preset:"all",style:"thin",color:dim}
  s.KERNEL.getRange("A1:I"+Math.max(14,cmds.length+4)).format.fill=bg;s.KERNEL.getRange("A3:I3").format.fill=hi;s.KERNEL.getRange("I4:I"+(str.size+3)).format.wrapText=true;widths(s.KERNEL,[18,8,3,24,8,10,3,10,55])

  head(s.FS,"A1:F1","SFS / EXECUTABLE TABLE")
  const files=cmds.filter(x=>x[0].startsWith("./")).map((x,i)=>[i+1,"elf","0755","/bin/"+x[0].slice(2),x[2],"ROM"])
  s.FS.getRange("A3:F"+(files.length+3)).values=[["inode","type","mode","path","entry","backing"],...files]
  s.FS.getRange("A1:F"+(files.length+5)).format.fill=bg;s.FS.getRange("A3:F3").format.fill=hi;s.FS.getRange("A3:F"+(files.length+3)).format.borders={preset:"all",style:"thin",color:dim};widths(s.FS,[9,10,10,24,10,12])

  head(s.README,"A1:H1","WHAT IS REAL IN v0.4")
  s.README.getRange("A3:H3").merge();s.README.getRange("A3").values=[["The prior trace renderer is gone. CORE!B8 is a circular formula: each iteration fetches one instruction, mutates atomic CPU/process/memory state, handles traps, and eventually converges at halt."]]
  s.README.getRange("A5:B13").values=[
    ["part","implementation"],["CPU","formula bytecode interpreter"],["clock","Google Sheets iterative calculation"],["memory","43-field atomic state + writable data words"],["mode","USER / KERNEL enforced by decoder"],["interrupt","quantum 3 -> 920 timer vector"],["processes","three packed PCBs + round-robin scheduler"],["syscalls","trap at 900; IRET at 901"],["fork","child PCB created by syscall 6"]
  ]
  s.README.getRange("A15:H15").merge();s.README.getRange("A15").values=[["Required Google setting: File > Settings > Calculation > Iterative calculation ON, maximum iterations 1000, threshold 0.0001. No Apps Script."]]
  s.README.getRange("A17:H17").merge();s.README.getRange("A17").values=[["Inspiration: https://devpost.com/software/freak-in-the-sheets-7jl542  Source studied independently: https://github.com/kognise/freak-in-the-sheets"]]
  s.README.getRange("A1:H19").format.fill=bg;s.README.getRange("A3:H3").format.wrapText=true;s.README.getRange("A5:B13").format.borders={preset:"all",style:"thin",color:dim};s.README.getRange("A5:B5").format.fill=hi;s.README.getRange("A15:H17").format.wrapText=true;widths(s.README,[18,55,12,12,12,12,12,12])

  for(const x of Object.values(s)){const u=x.getUsedRange();if(u){u.format.font.name="Consolas";u.format.font.color=fg}}
  await fs.mkdir(path.dirname(dst),{recursive:true})
  const out=await SpreadsheetFile.exportXlsx(w);await out.save(dst)
  const pv=path.resolve(path.dirname(fileURLToPath(import.meta.url)),"..","preview8");await fs.mkdir(pv,{recursive:true})
  for(const n of names){const b=await w.render({sheetName:n,autoCrop:"all",scale:1,format:"png"});await fs.writeFile(path.join(pv,n.toLowerCase()+".png"),new Uint8Array(await b.arrayBuffer()))}
  const ck=await w.inspect({kind:"table",sheetId:"TERMINAL",range:"A1:H27",include:"values,formulas",tableMaxRows:27,tableMaxCols:8,maxChars:5000})
  const er=await w.inspect({kind:"match",searchTerm:"#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A",options:{useRegex:true,maxResults:100},summary:"err",maxChars:3000})
  process.stdout.write(ck.ndjson+"\n"+er.ndjson+"\n"+dst+"\n")
}

const act=process.argv[2]||"test"
if(act==="test")test()
else if(act==="build")await build(path.resolve(process.argv[3]||"SheetOS.xlsx"))
else throw new Error("test | build")
