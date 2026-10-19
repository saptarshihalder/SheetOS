import assert from "node:assert/strict"

export const N=8,R=16,PG=256,NP=256,NF=64,NO=32,NPIPE=8
export const S={free:0,ready:1,run:2,sleep:3,io:4,zombie:5}
export const E={ok:0,perm:-1,noent:-2,srch:-3,intr:-4,io:-5,badf:-9,again:-11,nomem:-12,access:-13,fault:-14,busy:-16,exist:-17,nodev:-19,notdir:-20,isdir:-21,inval:-22,mfile:-24,nospc:-28,pipe:-32,range:-34,nosys:-38}
export const SIG={hup:1,int:2,kill:9,pipe:13,term:15,child:17,stop:19,cont:18}
export const O={rd:0,wr:1,rw:2,creat:64,trunc:512,append:1024}
export const WHY={quantum:1,syscall:2,fault:3,exit:4,block:5}

const enc=x=>Buffer.from(JSON.stringify(x)).toString("base64url")
const dec=x=>JSON.parse(Buffer.from(x,"base64url").toString())
const sum=x=>{let h=2166136261;for(const c of x)h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0).toString(36)}

export function pack(x){let b=enc(x);return `S1.${sum(b)}.${b}`}
export function unpack(x){let [m,h,b]=String(x).split(".");if(m!=="S1"||sum(b)!==h)throw Error("bad snapshot");return dec(b)}

export class Bus{
  constructor(names=["k","p","d","i"]){this.n=names;this.seq=0;this.a=Object.fromEntries(names.map(x=>[x,0]));this.q=[]}
  begin(op,data={}){let t={seq:++this.seq,op,data};this.q.push(t);return t}
  ack(bank,seq){if(!(bank in this.a)||seq>this.seq)return false;this.a[bank]=Math.max(this.a[bank],seq);return true}
  done(seq){return this.n.every(x=>this.a[x]>=seq)}
  drain(){let n=0;while(this.q[0]&&this.done(this.q[0].seq)){this.q.shift();n++}return n}
  dump(){return pack({n:this.n,seq:this.seq,a:this.a,q:this.q})}
  static load(s){let x=unpack(s),b=new Bus(x.n);b.seq=x.seq;b.a=x.a;b.q=x.q;return b}
}

export function txTests(){
  let b=new Bus(),a=b.begin("boot"),c=b.begin("mount")
  for(const n of b.n)b.ack(n,a.seq)
  assert.equal(b.done(a.seq),true);assert.equal(b.done(c.seq),false);assert.equal(b.drain(),1)
  let q=Bus.load(b.dump());assert.deepEqual(q,b);assert.throws(()=>unpack(b.dump()+"x"))
  return 6
}

export const I={nop:0,li:1,mov:2,add:3,sub:4,mul:5,div:6,and:7,or:8,xor:9,shl:10,shr:11,ld:12,st:13,jmp:14,jz:15,jnz:16,call:17,ret:18,push:19,pop:20,sys:21,iret:22,setpt:23,map:24,unmap:25,halt:26,ioread:27,iowrite:28,cmp:29}
const priv=new Set([I.iret,I.setpt,I.map,I.unmap,I.halt,I.ioread,I.iowrite])

export class Cpu{
  constructor(mem=new Uint32Array(65536)){this.m=mem;this.r=new Uint32Array(R);this.pc=0;this.sp=65532;this.mode=0;this.pt=0;this.tick=0;this.q=0;this.quantum=1000;this.stop=0;this.cause=0;this.ret=0;this.io=null}
  trap(n){this.ret=this.pc;this.cause=n;this.mode=0;this.pc=n===32?32:n===14?48:64;this.q=0}
  va(a,w=0){a>>>=0;let p=a>>>8,o=a&255,e=this.m[(this.pt+p)&65535]>>>0;if(!(e&1)||w&&!(e&2)||this.mode&&!(e&4)){this.trap(14);return -1}return (((e>>>8)*PG)+o)&65535}
  x(z){let [o=0,a=0,b=0,c=0]=z||[];if(this.mode&&priv.has(o)){this.trap(13);return}let r=this.r,u=x=>r[x&15]>>>0,n=this.pc+1
    if(o===I.li)r[a&15]=b>>>0
    else if(o===I.mov)r[a&15]=u(b)
    else if(o===I.add)r[a&15]=(u(b)+u(c))>>>0
    else if(o===I.sub)r[a&15]=(u(b)-u(c))>>>0
    else if(o===I.mul)r[a&15]=Math.imul(u(b),u(c))>>>0
    else if(o===I.div)r[a&15]=u(c)?Math.trunc(u(b)/u(c))>>>0:0
    else if(o===I.and)r[a&15]=u(b)&u(c)
    else if(o===I.or)r[a&15]=u(b)|u(c)
    else if(o===I.xor)r[a&15]=u(b)^u(c)
    else if(o===I.shl)r[a&15]=u(b)<<(u(c)&31)
    else if(o===I.shr)r[a&15]=u(b)>>>(u(c)&31)
    else if(o===I.cmp)r[a&15]=u(b)===u(c)?0:(u(b)>u(c)?1:0xffffffff)
    else if(o===I.jmp)n=a
    else if(o===I.jz&&!u(a))n=b
    else if(o===I.jnz&&u(a))n=b
    else if(o===I.call){this.sp-=4;this.m[this.sp>>>2]=n;n=a}
    else if(o===I.ret){n=this.m[this.sp>>>2];this.sp+=4}
    else if(o===I.push){this.sp-=4;this.m[this.sp>>>2]=u(a)}
    else if(o===I.pop){r[a&15]=this.m[this.sp>>>2];this.sp+=4}
    else if(o===I.ld){let q=this.va((u(b)+c)>>>0);if(q<0)return;r[a&15]=this.m[q]}
    else if(o===I.st){let q=this.va((u(a)+c)>>>0,1);if(q<0)return;this.m[q]=u(b)}
    else if(o===I.sys){this.trap(32);this.ret=n;return}
    else if(o===I.iret){this.mode=1;n=this.ret}
    else if(o===I.setpt)this.pt=u(a)
    else if(o===I.map)this.m[(this.pt+u(a))&65535]=u(b)
    else if(o===I.unmap)this.m[(this.pt+u(a))&65535]=0
    else if(o===I.halt)this.stop=1
    else if(o===I.ioread)r[a&15]=this.io?.read?.(u(b))||0
    else if(o===I.iowrite)this.io?.write?.(u(a),u(b))
    this.pc=n>>>0;this.tick++;if(this.mode&&++this.q>=this.quantum)this.trap(64)
  }
  step(rom){if(!this.stop)this.x(rom[this.pc]);return this}
}

export function cpuTests(){
  let c=new Cpu(),rom=[];c.quantum=3;rom[0]=[I.li,1,7];rom[1]=[I.li,2,5];rom[2]=[I.add,3,1,2];c.mode=1
  c.step(rom).step(rom).step(rom);assert.equal(c.r[3],12);assert.equal(c.pc,64);assert.equal(c.mode,0)
  c.pc=5;c.mode=1;c.x([I.halt]);assert.equal(c.cause,13);assert.equal(c.stop,0)
  c.pc=6;c.mode=1;c.x([I.sys]);assert.equal(c.cause,32);assert.equal(c.ret,7)
  return 7
}

const ps=(pid,name,uid=0)=>({pid,ppid:0,pgid:pid,uid,gid:uid,name,state:S.ready,pc:0,sp:0xfffc,r:Array(R).fill(0),pt:{},cwd:1,fd:Array(16).fill(-1),sig:0,mask:0,handlers:{},umask:0o022,exit:0,cpu:0,wake:0,prog:[],args:[],env:["PATH=/bin","HOME=/"],phase:0,kids:[]})

export class K{
  constructor(){this.cpu=new Cpu();this.cpu.quantum=8;this.bus=new Bus();this.tick=0;this.next=1;this.cur=0;this.p=Array(N).fill(null);this.frames=Array(NP).fill(null);this.free=Array.from({length:NP},(_,i)=>i).reverse();this.rom=new Map();this.log=[];this.dead=0}
  page(){let n=this.free.pop();if(n==null)return -1;this.frames[n]={n:1,b:new Uint8Array(PG)};return n}
  drop(n){let f=this.frames[n];if(f&&!--f.n){this.frames[n]=null;this.free.push(n)}}
  map(p,v,perm=7,f=-1){if(f<0)f=this.page();if(f<0)return E.nomem;p.pt[v]={f,perm,cow:0};return f}
  mem(p,a,v,w=0){let q=p.pt[a>>>8];if(!q||!(q.perm&1)||w&&!(q.perm&2)||p.uid&&!(q.perm&4))return E.fault
    if(w&&q.cow){let z=this.page();if(z<0)return E.nomem;this.frames[z].b.set(this.frames[q.f].b);this.drop(q.f);q={...q,f:z,cow:0,perm:q.perm|2};p.pt[a>>>8]=q}
    if(v===undefined)return this.frames[q.f].b[a&255];this.frames[q.f].b[a&255]=v&255;return 0
  }
  spawn(name,prog=[],uid=0,parent=0){let slot=this.p.findIndex(x=>!x||x.state===S.free);if(slot<0)return E.again;let q=ps(this.next++,name,uid);q.ppid=parent;q.prog=prog;q.r[15]=q.sp;for(let v=0;v<4;v++)if(this.map(q,v)<0)return E.nomem;this.p[slot]=q;let par=this.get(parent);if(par)par.kids.push(q.pid);return q.pid}
  get(pid){return this.p.find(x=>x?.pid===pid)}
  save(){let p=this.get(this.cur);if(!p)return;p.pc=this.cpu.pc;p.sp=this.cpu.sp;p.r=[...this.cpu.r]}
  load(p){this.cur=p.pid;p.state=S.run;this.cpu.pc=p.pc;this.cpu.sp=p.sp;this.cpu.r.set(p.r);this.cpu.mode=1;this.cpu.q=0;this.cpu.stop=0}
  pick(){let live=this.p.filter(x=>x&&x.state===S.ready);if(!live.length)return null;let at=live.findIndex(x=>x.pid>this.cur);return live[at<0?0:at]}
  sched(){let a=this.get(this.cur);if(a?.state===S.run){this.save();a.state=S.ready}let n=this.pick();if(n)this.load(n);else this.cur=0;return this.cur}
  wake(){for(const p of this.p)if(p?.state===S.sleep&&p.wake<=this.tick){p.state=S.ready;p.wake=0}}
  sleep(pid,n){let p=this.get(pid);if(!p)return E.srch;p.state=S.sleep;p.wake=this.tick+Math.max(1,n);if(pid===this.cur)this.sched();return 0}
  kill(pid,sig=SIG.term){let p=this.get(pid);if(!p)return E.srch;if(p.pid===1&&sig===SIG.kill)return E.perm;p.sig|=1<<sig;if(sig===SIG.kill){if(this.exit)this.exit(p,128+sig);else {p.state=S.zombie;p.exit=128+sig}}if(sig===SIG.stop)p.state=S.sleep;if(sig===SIG.cont&&p.state===S.sleep)p.state=S.ready;if(p.state===S.io&&sig!==SIG.stop)p.state=S.ready;return 0}
  clock(){this.tick++;this.wake();if(!this.cur)this.sched();let p=this.get(this.cur);if(!p)return 0;this.sigstep?.(p);if(p.state!==S.run){this.sched();p=this.get(this.cur);if(!p)return 0}if(p.task){this.ustep(p);p.cpu++;if(p.state===S.run&&++this.cpu.q>=this.cpu.quantum)this.sched();return p.pid}this.cpu.step(p.prog);p.cpu++;if(this.cpu.cause===64){this.cpu.cause=0;this.sched()}else if(this.cpu.cause===32){this.save();this.sys?.(p);if(p.state===S.run){this.cpu.pc=this.cpu.ret;this.cpu.mode=1}}else if(this.cpu.cause){let c=this.cpu.cause;this.cpu.cause=0;this.kill(p.pid,c===13?SIG.kill:SIG.term);this.log.push(`fault pid ${p.pid} cause ${c}`)}return p.pid}
  boot(){if(this.get(1))return 1;let id=this.spawn("init",[[I.nop],[I.jmp,0]],0,0);this.get(id).ppid=0;this.sched();return id}
}

export function procTests(){
  let k=new K();assert.equal(k.boot(),1);let a=k.spawn("a",[[I.li,1,2],[I.jmp,0]],1000,1),b=k.spawn("b",[[I.li,1,3],[I.jmp,0]],1000,1);assert.equal(a,2);assert.equal(b,3)
  let p=k.get(a),f=p.pt[0].f;k.mem(p,1,77,1);assert.equal(k.mem(p,1),77);assert.equal(k.mem(p,9000),E.fault)
  k.sleep(1,2);k.sched();assert.notEqual(k.cur,1);k.clock();k.clock();assert.equal(k.get(1).state,S.ready)
  for(let i=0;i<40;i++)k.clock();assert(k.get(a).cpu>0&&k.get(b).cpu>0)
  k.drop(f);return 10
}

const te=new TextEncoder(),td=new TextDecoder()
export class F{
  constructor(nb=512,bs=128){this.magic="SFS1";this.bs=bs;this.b=Array(nb).fill(null);this.bm=Array(nb).fill(0);this.i=Array(NF+1).fill(null);this.j=[];this.js=0;this.i[1]={ino:1,type:"d",mode:0o755,uid:0,gid:0,n:2,size:0,blk:[],dir:{".":1,"..":1},mt:0};this.mkdir("/bin");this.mkdir("/home");this.mkdir("/dev");this.mkdir("/proc")}
  snap(){return {b:structuredClone(this.b),bm:[...this.bm],i:structuredClone(this.i)}}
  restore(x){this.b=x.b;this.bm=x.bm;this.i=x.i}
  tx(op,fn){let q={seq:++this.js,op,before:this.snap(),ok:0};this.j.push(q);try{let v=fn();q.ok=1;q.before=null;return v}catch(e){this.restore(q.before);throw e}}
  crash(op,fn){let q={seq:++this.js,op,before:this.snap(),ok:0};this.j.push(q);fn();return q.seq}
  recover(){let n=0;for(let q of this.j)if(!q.ok&&q.before){this.restore(q.before);q.ok=1;q.before=null;n++}this.j=this.j.slice(-16);return n}
  ab(){let n=this.bm.indexOf(0);if(n<0)throw Object.assign(Error("nospc"),{errno:E.nospc});this.bm[n]=1;this.b[n]=Array(this.bs).fill(0);return n}
  ai(type,mode,uid=0,gid=0){let n=this.i.findIndex((x,k)=>k>0&&!x);if(n<0)throw Object.assign(Error("nospc"),{errno:E.nospc});this.i[n]={ino:n,type,mode,uid,gid,n:type==="d"?2:1,size:0,blk:[],dir:type==="d"?{":":0}:{},mt:Date.now()};return n}
  parts(p){return String(p).split("/").filter(x=>x&&x!==".")}
  resolve(p,cwd=1,parent=0){let n=String(p).startsWith("/")?1:cwd,a=this.parts(p);if(parent)a.pop();for(const x of a){let q=this.i[n];if(!q||q.type!=="d")return E.notdir;if(x==="..")n=q.dir[".."]||1;else {n=q.dir[x];if(!n)return E.noent}}return n}
  base(p){let a=this.parts(p);return a.at(-1)||""}
  mk(p,type="f",mode=0o644,uid=0,gid=0,cwd=1){return this.tx("mk",()=>{let d=this.resolve(p,cwd,1),nm=this.base(p);if(d<0)return d;if(!nm||this.i[d].dir[nm])return E.exist;let n=this.ai(type,mode,uid,gid);if(type==="d"){this.i[n].dir={".":n,"..":d};this.i[d].n++}this.i[d].dir[nm]=n;this.i[d].mt=Date.now();return n})}
  mkdir(p,mode=0o755,uid=0,gid=0,cwd=1){return this.mk(p,"d",mode,uid,gid,cwd)}
  bytes(n){let q=this.i[n];if(!q||q.type!=="f")return new Uint8Array();let z=[];for(const b of q.blk)z.push(...this.b[b]);return Uint8Array.from(z.slice(0,q.size))}
  read(n,off=0,len=1e9){let q=this.i[n];if(!q)return E.noent;if(q.type==="d")return E.isdir;return this.bytes(n).slice(off,off+len)}
  write(n,off,data){return this.tx("write",()=>{let q=this.i[n];if(!q)return E.noent;if(q.type!=="f")return E.isdir;let v=typeof data==="string"?te.encode(data):Uint8Array.from(data),old=this.bytes(n),sz=Math.max(old.length,off+v.length),all=new Uint8Array(sz);all.set(old);all.set(v,off);let need=Math.ceil(sz/this.bs);while(q.blk.length<need)q.blk.push(this.ab());while(q.blk.length>need){let b=q.blk.pop();this.bm[b]=0;this.b[b]=null}for(let x=0;x<need;x++){this.b[q.blk[x]].fill(0);this.b[q.blk[x]].splice(0,this.bs,...all.slice(x*this.bs,(x+1)*this.bs))}q.size=sz;q.mt=Date.now();return v.length})}
  text(n){let q=this.read(n);return typeof q==="number"?q:td.decode(q)}
  trunc(n){return this.tx("trunc",()=>{let q=this.i[n];if(!q)return E.noent;for(const b of q.blk){this.bm[b]=0;this.b[b]=null}q.blk=[];q.size=0;return 0})}
  list(p,cwd=1){let n=typeof p==="number"?p:this.resolve(p,cwd),q=this.i[n];if(!q)return E.noent;if(q.type!=="d")return E.notdir;return Object.entries(q.dir).filter(([x])=>x!=="."&&x!=="..").map(([name,ino])=>({name,...this.stat(ino)}))}
  stat(x,cwd=1){let n=typeof x==="number"?x:this.resolve(x,cwd),q=this.i[n];return q?{ino:n,type:q.type,mode:q.mode,uid:q.uid,gid:q.gid,n:q.n,size:q.size,mt:q.mt}:E.noent}
  link(a,b,cwd=1){return this.tx("link",()=>{let n=this.resolve(a,cwd),d=this.resolve(b,cwd,1),nm=this.base(b);if(n<0||d<0)return E.noent;if(this.i[n].type==="d")return E.perm;if(this.i[d].dir[nm])return E.exist;this.i[d].dir[nm]=n;this.i[n].n++;return 0})}
  unlink(p,cwd=1){return this.tx("unlink",()=>{let d=this.resolve(p,cwd,1),nm=this.base(p),n=this.i[d]?.dir[nm],q=this.i[n];if(!q)return E.noent;if(q.type==="d"&&Object.keys(q.dir).length>2)return E.busy;delete this.i[d].dir[nm];if(q.type==="d")this.i[d].n--;if(!--q.n){for(const b of q.blk){this.bm[b]=0;this.b[b]=null}this.i[n]=null}return 0})}
  rename(a,b,cwd=1){return this.tx("rename",()=>{let ad=this.resolve(a,cwd,1),bd=this.resolve(b,cwd,1),an=this.base(a),bn=this.base(b),n=this.i[ad]?.dir[an];if(!n||bd<0)return E.noent;if(this.i[bd].dir[bn])return E.exist;delete this.i[ad].dir[an];this.i[bd].dir[bn]=n;return 0})}
  fsck(){let e=[],seen=Array(this.b.length).fill(0);if(this.magic!=="SFS1"||!this.i[1])e.push("super");for(const q of this.i)if(q)for(const b of q.blk){if(!this.bm[b])e.push(`free:${b}`);if(++seen[b]>1)e.push(`dup:${b}`)}for(let b=0;b<this.b.length;b++)if(this.bm[b]&&!seen[b])e.push(`leak:${b}`);return e}
}

export function fsTests(){
  let f=new F(32,8),n=f.mk("/home/a");assert(n>0);assert.equal(f.write(n,0,"hello world"),11);assert.equal(f.text(n),"hello world");assert.equal(f.stat(n).size,11)
  assert.equal(f.link("/home/a","/home/b"),0);assert.equal(f.stat(n).n,2);assert.equal(f.rename("/home/b","/home/c"),0);assert.equal(f.unlink("/home/c"),0)
  f.crash("bad",()=>f.i[n].mode=0);assert.equal(f.recover(),1);assert.equal(f.i[n].mode,0o644);assert.deepEqual(f.fsck(),[])
  return 10
}

export class OS extends K{
  constructor(){super();this.fs=new F();this.o=Array(NO).fill(null);this.pi=Array(NPIPE).fill(null);this.tty={in:[],out:""};this.rnd=0x51ee7;this.dev={};this.exe={};this.jobs=[];for(const n of ["console","null","zero","random"]){let i=this.fs.mk("/dev/"+n,"c",0o666);this.dev[i]=n}this.fs.mkdir("/home/user",0o755,1000,1000);this.fs.mkdir("/etc");this.fs.mkdir("/tmp",0o777);let i=this.fs.mk("/etc/passwd");this.fs.write(i,0,"root:x:0:0:root:/root:/bin/sh\nuser:x:1000:1000:user:/home/user:/bin/sh\n");for(const n of Object.keys(cmds))this.install("/bin/"+n,[[I.sys]])}
  boot(){let id=super.boot(),p=this.get(id);if(p.fd[0]<0){p.cwd=1;for(let x=0;x<3;x++)p.fd[x]=this.oa({kind:"dev",dev:"console",off:0,flags:x?O.wr:O.rd,ref:1})}return id}
  oa(q){let n=this.o.indexOf(null);if(n<0)return E.mfile;this.o[n]=q;return n}
  fd(p,n){let x=p.fd[n];return x>=0?this.o[x]:null}
  ok(p,q,w=0){if(!q||p.uid===0)return !!q;let m=q.mode>>(p.uid===q.uid?6:p.gid===q.gid?3:0);return !!(m&(w?2:4))}
  open(p,path,flags=O.rd,mode=0o644){let sp=String(path);if(sp.startsWith("/proc/")){let oi=this.oa({kind:"proc",path:sp,off:0,flags,ref:1});if(oi<0)return oi;return this.putfd(p,oi)}let n=this.fs.resolve(sp,p.cwd)
    if(n<0&&flags&O.creat)n=this.fs.mk(sp,"f",mode,p.uid,p.gid,p.cwd);if(n<0)return n;let q=this.fs.i[n],wr=(flags&3)!==O.rd;if(!this.ok(p,q,wr))return E.access;if(q.type==="d"&&wr)return E.isdir;if(flags&O.trunc&&wr)this.fs.trunc(n)
    let kind=q.type==="c"?"dev":"file",oi=this.oa({kind,ino:n,dev:this.dev[n],off:flags&O.append?q.size:0,flags,ref:1});if(oi<0)return oi;return this.putfd(p,oi)}
  putfd(p,oi,at=-1){let n=at<0?p.fd.indexOf(-1):at;if(n<0||n>=p.fd.length){if(this.o[oi]&&!--this.o[oi].ref)this.o[oi]=null;return E.mfile}if(p.fd[n]>=0)this.close(p,n);p.fd[n]=oi;return n}
  close(p,n){let i=p.fd[n],q=this.o[i];if(i<0||!q)return E.badf;p.fd[n]=-1;if(!--q.ref){if(q.kind==="pipe"){let x=this.pi[q.pipe];if(x){if(q.end==="r")x.nr--;else x.nw--;this.pwake(x)}}this.o[i]=null}return 0}
  closeAll(p){for(let n=0;n<p.fd.length;n++)if(p.fd[n]>=0)this.close(p,n)}
  pv(p,path){if(path==="/proc/cpuinfo")return "processor\t: 0\nmodel name\t: Google Sheets Virtual Processor\narchitecture\t: sheets32\nclock\t\t: 0.0008 MHz\nbogomips\t: absolutely not\n";if(path==="/proc/meminfo")return `MemTotal:       ${NP*PG} bytes\nMemFree:        ${this.free.length*PG} bytes\nProcesses:      ${this.p.filter(Boolean).length}\nSpreadsheetCells: 42069\n`;if(path==="/proc/uptime")return `${this.tick} ${this.p.reduce((n,x)=>n+(x?.cpu||0),0)}\n`;if(path==="/proc/self/status")return `Name:\t${p.name}\nPid:\t${p.pid}\nUid:\t${p.uid}\nState:\t${Object.keys(S).find(x=>S[x]===p.state)}\n`;return null}
  read(p,n,len=4096){let q=this.fd(p,n);if(!q)return E.badf;if((q.flags&3)===O.wr)return E.badf;let v
    if(q.kind==="proc"){let x=this.pv(p,q.path);if(x==null)return E.noent;v=te.encode(x).slice(q.off,q.off+len)}
    else if(q.kind==="dev"){if(q.dev==="null")v=new Uint8Array();else if(q.dev==="zero")v=new Uint8Array(len);else if(q.dev==="console")v=te.encode(this.tty.in.splice(0,len).join(""));else {v=new Uint8Array(len);for(let i=0;i<len;i++){this.rnd=(Math.imul(this.rnd,1103515245)+12345)>>>0;v[i]=this.rnd>>>24}}}
    else if(q.kind==="pipe")return this.pr(p,q.pipe,len,q.end)
    else v=this.fs.read(q.ino,q.off,len);if(typeof v==="number")return v;q.off+=v.length;return v}
  write(p,n,data){let q=this.fd(p,n);if(!q)return E.badf;if((q.flags&3)===O.rd)return E.badf;let v=typeof data==="string"?te.encode(data):Uint8Array.from(data)
    if(q.kind==="dev"){if(q.dev==="console")this.tty.out+=td.decode(v);return v.length}if(q.kind==="pipe")return this.pw(p,q.pipe,v,q.end);if(q.kind!=="file")return E.badf;if(q.flags&O.append)q.off=this.fs.i[q.ino].size;let z=this.fs.write(q.ino,q.off,v);if(z>=0)q.off+=z;return z}
  lseek(p,n,off,wh=0){let q=this.fd(p,n);if(!q||q.kind!=="file")return E.badf;let b=wh===0?0:wh===1?q.off:this.fs.i[q.ino].size,nx=b+off;if(nx<0)return E.inval;q.off=nx;return nx}
  fstat(p,n){let q=this.fd(p,n);return !q?E.badf:q.ino?this.fs.stat(q.ino):{type:q.kind,mode:0o666,size:0}}
  getdents(p,path="."){return this.fs.list(path,p.cwd)}
  mkdir(p,path,mode=0o755){let d=this.fs.resolve(path,p.cwd,1);if(d<0)return d;if(!this.ok(p,this.fs.i[d],1))return E.access;return this.fs.mkdir(path,mode,p.uid,p.gid,p.cwd)}
  unlink(p,path){let d=this.fs.resolve(path,p.cwd,1);if(d<0||!this.ok(p,this.fs.i[d],1))return E.access;return this.fs.unlink(path,p.cwd)}
  rename(p,a,b){let d=this.fs.resolve(a,p.cwd,1);if(d<0||!this.ok(p,this.fs.i[d],1))return E.access;return this.fs.rename(a,b,p.cwd)}
  chdir(p,path){let n=this.fs.resolve(path,p.cwd),q=this.fs.i[n];if(!q)return n;if(q.type!=="d")return E.notdir;if(!this.ok(p,q))return E.access;p.cwd=n;return 0}
  getcwd(p){let find=(n,at=1,path="/")=>{if(n===at)return path;for(const [nm,x] of Object.entries(this.fs.i[at]?.dir||{}))if(nm!=="."&&nm!==".."){if(x===n)return path+(path==="/"?"":"/")+nm;if(this.fs.i[x]?.type==="d"){let z=find(n,x,path+(path==="/"?"":"/")+nm);if(z)return z}}return ""};return find(p.cwd)||"/"}
  pipe(p){let id=this.pi.findIndex(x=>!x);if(id<0)return E.nospc;let x={b:[],cap:256,nr:1,nw:1,wait:[]};this.pi[id]=x;let ri=this.oa({kind:"pipe",pipe:id,end:"r",off:0,flags:O.rd,ref:1}),wi=this.oa({kind:"pipe",pipe:id,end:"w",off:0,flags:O.wr,ref:1});if(ri<0||wi<0)return E.mfile;let r=this.putfd(p,ri),w=this.putfd(p,wi);if(r<0||w<0)return E.mfile;return [r,w]}
  pwake(x){for(const id of x.wait.splice(0)){let p=this.get(id);if(p?.state===S.io)p.state=S.ready}}
  pblock(p,x){if(!x.wait.includes(p.pid))x.wait.push(p.pid);p.state=S.io;if(p.pid===this.cur)this.sched()}
  pr(p,id,len){let x=this.pi[id];if(!x)return E.badf;if(!x.b.length){if(!x.nw)return new Uint8Array();this.pblock(p,x);return E.again}let v=Uint8Array.from(x.b.splice(0,len));this.pwake(x);return v}
  pw(p,id,v){let x=this.pi[id];if(!x)return E.badf;if(!x.nr){p.sig|=1<<SIG.pipe;return E.pipe}let n=Math.min(v.length,x.cap-x.b.length);if(!n){this.pblock(p,x);return E.again}x.b.push(...v.slice(0,n));this.pwake(x);return n}
  dup2(p,a,b){let i=p.fd[a];if(i<0||!this.o[i])return E.badf;if(a===b)return b;if(p.fd[b]>=0)this.close(p,b);p.fd[b]=i;this.o[i].ref++;return b}
  feed(s){this.tty.in.push(...String(s));for(const p of this.p)if(p?.state===S.io)p.state=S.ready;return this.tty.in.length}
  signal(p,n,fn){if(n===SIG.kill||n===SIG.stop)return E.inval;let old=p.handlers[n]??0;p.handlers[n]=fn;return old}
  sigstep(p){let bits=p.sig&~p.mask;if(!bits)return 0;let n=0;while(n<32&&!(bits&(1<<n)))n++;p.sig&=~(1<<n);let h=p.handlers[n];if(h===1||n===SIG.child||n===SIG.cont)return n;if(typeof h==="number"&&h>1){p.sp-=4;this.mem(p,p.sp,p.pc&255,1);p.r[0]=n;p.pc=h;if(p.pid===this.cur)this.load(p);return n}if(n===SIG.stop){p.state=S.sleep;return n}if([SIG.hup,SIG.int,SIG.pipe,SIG.term].includes(n))this.exit(p,128+n);return n}
  setuid(p,uid,gid=uid){if(p.uid!==0&&uid!==p.uid)return E.perm;p.uid=uid;p.gid=gid;return 0}
  login(p,name){let u={root:[0,0,"/"],user:[1000,1000,"/home/user"]}[name];if(!u)return E.access;this.setuid(p,u[0],u[1]);this.chdir(p,u[2]);p.env=[`USER=${name}`,`HOME=${u[2]}`,"PATH=/bin"];return 0}
  chmod(p,path,mode){let n=this.fs.resolve(path,p.cwd),q=this.fs.i[n];if(!q)return E.noent;if(p.uid&&p.uid!==q.uid)return E.perm;q.mode=mode&0o7777;return 0}
  chown(p,path,uid,gid=uid){if(p.uid)return E.perm;let n=this.fs.resolve(path,p.cwd),q=this.fs.i[n];if(!q)return E.noent;q.uid=uid;q.gid=gid;return 0}
  wasm(p,name="doom"){p.wasm={magic:"SXE1",name,abi:1,entry:"_start",ops:0,frames:0,reason:WHY.quantum,fault:"",input:0};p.task="@wasm";p.name=name;return 0}
  wstep(p){let w=p.wasm;if(!w||w.magic!=="SXE1"){p.wasm={fault:"bad executable",reason:WHY.fault};this.exit(p,126);return}w.ops+=384;w.frames=Math.floor(w.ops/12288);w.reason=WHY.quantum;p.pc=(p.pc+384)>>>0;if(w.call){let [n,...a]=w.call,old=[...p.r];p.r=[n,...a,...Array(R).fill(0)].slice(0,R);let v=this.sys(p);p.r=old;p.r[0]=typeof v==="number"?v:0;w.call=null;w.reason=p.state===S.io?WHY.block:WHY.syscall}}
  kid(par,name,args){let id=this.spawn(name,[],par.uid,par.pid);if(id<0)return id;let p=this.get(id);p.gid=par.gid;p.cwd=par.cwd;p.env=[...par.env];p.args=args;p.task=name;for(let n=0;n<par.fd.length;n++)if(par.fd[n]>=0){p.fd[n]=par.fd[n];this.o[p.fd[n]].ref++}return p}
  ustep(p){if(p.task==="@wasm"){this.wstep(p);return}if(p.pending!=null){let n=this.write(p,1,p.pending);if(n===E.again)return;if(n<0){this.exit(p,1);return}p.pending=p.pending.slice(n);if(p.pending.length)return;this.exit(p,p.code||0);return}let fn=cmds[p.task];if(!fn){p.pending=te.encode(`${p.task}: not found\n`);p.code=127;return}let v=fn(this,p,p.args.slice(1));if(v===E.again||p.state!==S.run)return;if(typeof v==="number")v={code:v,out:""};if(typeof v==="string")v={code:0,out:v};p.code=v.code||0;p.pending=te.encode(v.out||"");if(!p.pending.length)this.exit(p,p.code)}
  start(job,par){let pp=[],pipes=[];for(let n=0;n<job.c.length-1;n++)pipes.push(this.pipe(par));for(let n=0;n<job.c.length;n++){let c=job.c[n],p=this.kid(par,c.a[0],c.a);if(typeof p==="number")return p;if(n){this.close(p,0);this.dup2(p,pipes[n-1][0],0)}if(n<job.c.length-1){this.close(p,1);this.dup2(p,pipes[n][1],1)}for(const x of c.r){let fl=x.o==="<"?O.rd:O.creat|O.wr|(x.o===">>"?O.append:O.trunc),fd=this.open(p,x.p,fl);if(fd<0){p.pending=te.encode(`${x.p}: ${fd}\n`);p.code=1;continue}this.dup2(p,fd,x.o==="<"?0:1);this.close(p,fd)}for(let fd=3;fd<p.fd.length;fd++)if(p.fd[fd]>=0)this.close(p,fd);pp.push(p)}for(const z of pipes)for(const fd of z)this.close(par,fd);let j={id:this.jobs.length+1,pid:pp.map(x=>x.pid),line:job.raw,bg:job.bg};this.jobs.push(j);if(job.bg)return `[${j.id}] ${j.pid.at(-1)}\n`;for(let n=0;n<20000&&pp.some(x=>x.state!==S.zombie);n++)this.clock();for(const x of pp)if(x.state===S.zombie)this.waitpid(par,x.pid,1);return ""}
  shell(line,par=this.get(1)){let out="";for(const j of parse(line)){if(j.c.length===1&&j.c[0].a[0]==="cd"){let z=this.chdir(par,j.c[0].a[1]||par.env.find(x=>x.startsWith("HOME="))?.slice(5)||"/");if(z<0)out+=`cd: ${z}\n`;continue}if(j.c.length===1&&j.c[0].a[0]==="umask"){if(j.c[0].a[1])par.umask=parseInt(j.c[0].a[1],8);else out+=par.umask.toString(8).padStart(3,"0")+"\n";continue}out+=this.start(j,par)}return out}
  install(path,prog){let n=this.fs.resolve(path);if(n<0)n=this.fs.mk(path,"f",0o755);this.exe[n]=prog;return n}
  fork(p){let id=this.spawn(p.name,p.prog,p.uid,p.pid);if(id<0)return id;let c=this.get(id);for(const z of Object.values(c.pt))this.drop(z.f);c.pt={};for(const [v,z] of Object.entries(p.pt)){z.cow=1;this.frames[z.f].n++;c.pt[v]={...z,cow:1}}c.pc=p.pc;c.sp=p.sp;c.r=[...p.r];c.r[0]=0;c.cwd=p.cwd;c.gid=p.gid;c.pgid=p.pgid;c.args=[...p.args];c.env=[...p.env];for(let n=0;n<p.fd.length;n++)if(p.fd[n]>=0){c.fd[n]=p.fd[n];this.o[p.fd[n]].ref++}p.r[0]=id;return id}
  execve(p,path,args=[],env=p.env){let n=this.fs.resolve(path,p.cwd),q=this.fs.i[n],prog=this.exe[n];if(!q)return E.noent;if(!this.ok(p,q)||!(q.mode&0o111))return E.access;if(!prog)return E.noexec??E.inval;for(const z of Object.values(p.pt))this.drop(z.f);p.pt={};for(let v=0;v<4;v++)this.map(p,v);p.name=this.base?.(path)||path.split("/").at(-1);p.prog=prog;p.pc=0;p.sp=0xfffc;p.r=Array(R).fill(0);p.r[0]=args.length;p.args=[...args];p.env=[...env];p.sig=0;p.phase=0;if(p.pid===this.cur)this.load(p);return 0}
  exit(p,code=0){p.exit=code&255;p.state=S.zombie;this.closeAll(p);let par=this.get(p.ppid);if(par){par.sig|=1<<SIG.child;if(par.state===S.io){par.state=S.ready;par.wake=0}}for(const c of this.p)if(c?.ppid===p.pid)c.ppid=1;if(p.pid===this.cur)this.sched();return 0}
  waitpid(p,pid=-1,nohang=0){let kids=this.p.filter(x=>x?.ppid===p.pid&&(pid<0||x.pid===pid));if(!kids.length)return E.child??E.srch;let z=kids.find(x=>x.state===S.zombie);if(z){let v={pid:z.pid,status:z.exit};for(const q of Object.values(z.pt))this.drop(q.f);let at=this.p.indexOf(z);this.p[at]=null;p.kids=p.kids.filter(x=>x!==z.pid);return v}if(nohang)return {pid:0,status:0};p.state=S.io;p.wake=-pid;if(p.pid===this.cur)this.sched();return E.again}
  mmap(p,len,perm=7){let pages=Math.ceil(Math.max(1,len)/PG),v=16;while(Array.from({length:pages},(_,i)=>p.pt[v+i]).some(Boolean))v++;for(let i=0;i<pages;i++)if(this.map(p,v+i,perm)<0)return E.nomem;return v*PG}
  brk(p,addr){let old=p.brk||1024;if(!addr)return old;for(let v=Math.ceil(old/PG);v<Math.ceil(addr/PG);v++)if(!p.pt[v]&&this.map(p,v)<0)return E.nomem;p.brk=addr;return addr}
  cstr(p,a){let z=[];for(let n=0;n<4096;n++){let x=this.mem(p,a+n);if(x<0||!x)break;z.push(x)}return td.decode(Uint8Array.from(z))}
  buf(p,a,n){let z=[];for(let i=0;i<n;i++){let x=this.mem(p,a+i);if(x<0)return x;z.push(x)}return Uint8Array.from(z)}
  put(p,a,v){for(let i=0;i<v.length;i++){let x=this.mem(p,a+i,v[i],1);if(x<0)return x}return v.length}
  sys(p){let [n,a,b,c]=p.r,v=E.nosys;if(n===0){v=this.read(p,a,c);if(v instanceof Uint8Array)v=this.put(p,b,v)}else if(n===1){let q=this.buf(p,b,c);v=typeof q==="number"?q:this.write(p,a,q)}else if(n===2)v=this.open(p,this.cstr(p,a),b,c);else if(n===3)v=this.close(p,a);else if(n===4)v=this.fstat(p,a);else if(n===5)v=this.getdents(p,this.cstr(p,a));else if(n===6)v=this.fork(p);else if(n===7)v=this.execve(p,this.cstr(p,a),p.args);else if(n===8)v=this.waitpid(p,a,b);else if(n===9)v=this.exit(p,a);else if(n===10)v=p.pid;else if(n===11)v=this.pipe(p);else if(n===12)v=this.dup2(p,a,b);else if(n===13)v=this.sleep(p,a);else if(n===14)v=this.brk(p,a);else if(n===15)v=this.mmap(p,a,b);else if(n===16)v=this.kill(a,b);else if(n===17)v=this.chdir(p,this.cstr(p,a));else if(n===18)v=this.getcwd(p);p.r[0]=typeof v==="number"?v:v?.pid??0;p.last=v;return v}
}

export function lex(s){let a=[],v="",q="",esc=0,push=()=>{if(v!==""){a.push(v);v=""}};for(let i=0;i<s.length;i++){let c=s[i];if(esc){v+=c;esc=0;continue}if(c==="\\"){esc=1;continue}if(q){if(c===q)q="";else v+=c;continue}if(c==="'"||c==='"'){q=c;continue}if(/\s/.test(c)){push();continue}if("|&;<> ".includes(c)){push();if(c===">"&&s[i+1]===">"){a.push(">>");i++}else a.push(c);continue}v+=c}if(q)throw Error("unclosed quote");push();return a}
export function parse(s){let t=lex(s),jobs=[],j={c:[{a:[],r:[]}],bg:0,raw:s};for(let i=0;i<t.length;i++){let x=t[i],c=j.c.at(-1);if(x==="|"){if(!c.a.length)throw Error("empty pipe");j.c.push({a:[],r:[]})}else if(x==="<"||x===">"||x===">>"){if(!t[i+1])throw Error("redirection");c.r.push({o:x,p:t[++i]})}else if(x==="&"||x===";"){j.bg=x==="&";if(j.c.some(x=>x.a.length))jobs.push(j);j={c:[{a:[],r:[]}],bg:0,raw:s}}else c.a.push(x)}if(j.c.some(x=>x.a.length))jobs.push(j);for(const x of jobs)if(x.c.some(y=>!y.a.length))throw Error("empty command");return jobs}

const input=(k,p)=>{let v=k.read(p,0,4096);return v===E.again?v:v instanceof Uint8Array?td.decode(v):v}
const file=(k,p,x)=>{let fd=k.open(p,x);if(fd<0)return fd;let v=k.read(p,fd,1e9);k.close(p,fd);return v instanceof Uint8Array?td.decode(v):v}
const mode=x=>(x.type==="d"?"d":x.type==="c"?"c":"-")+[6,3,0].map(s=>((x.mode>>s)&4?"r":"")+((x.mode>>s)&2?"w":"")+((x.mode>>s)&1?"x":"")).join("").padEnd(9,"-")
export const cmds={
  echo:(k,p,a)=>a.join(" ")+"\n",
  printf:(k,p,a)=>(a.shift()||"").replace(/\\n/g,"\n").replace(/%s/g,()=>a.shift()||""),
  pwd:(k,p)=>k.getcwd(p)+"\n",
  uname:(k,p,a)=>a.includes("-a")?"SheetOS sheets32 1.0 unix-formula #22 USER\n":"SheetOS\n",
  id:(k,p)=>`uid=${p.uid} gid=${p.gid} pid=${p.pid}\n`,
  whoami:(k,p)=>p.uid?"user\n":"root\n",
  true:()=>0,false:()=>1,
  ls:(k,p,a)=>{let long=a.includes("-l"),path=a.find(x=>!x.startsWith("-"))||".",v=k.getdents(p,path);if(typeof v==="number")return {code:1,out:`ls: ${path}: ${v}\n`};return v.map(x=>long?`${mode(x)} ${x.n} ${x.uid} ${x.gid} ${String(x.size).padStart(5)} ${x.name}`:x.name).join(long?"\n":"  ")+"\n"},
  cat:(k,p,a)=>{if(!a.length)return input(k,p);let z="";for(const x of a){let v=file(k,p,x);if(typeof v==="number")return {code:1,out:`cat: ${x}: ${v}\n`};z+=v}return z},
  touch:(k,p,a)=>{for(const x of a){let n=k.fs.resolve(x,p.cwd);if(n<0)n=k.fs.mk(x,"f",0o666&~p.umask,p.uid,p.gid,p.cwd);if(n<0)return 1}return 0},
  mkdir:(k,p,a)=>{for(const x of a)if(k.mkdir(p,x,0o777&~p.umask)<0)return 1;return 0},
  rm:(k,p,a)=>{for(const x of a)if(k.unlink(p,x)<0)return 1;return 0},
  mv:(k,p,a)=>a.length===2?k.rename(p,a[0],a[1]):1,
  cp:(k,p,a)=>{if(a.length!==2)return 1;let v=file(k,p,a[0]);if(typeof v==="number")return 1;let fd=k.open(p,a[1],O.creat|O.wr|O.trunc);if(fd<0)return 1;k.write(p,fd,v);k.close(p,fd);return 0},
  chmod:(k,p,a)=>a.length===2?k.chmod(p,a[1],parseInt(a[0],8)):1,
  stat:(k,p,a)=>{let x=k.fs.stat(a[0],p.cwd);return typeof x==="number"?{code:1,out:`stat: ${x}\n`}:`inode ${x.ino}\ntype ${x.type}\nmode ${x.mode.toString(8)}\nuid ${x.uid}\ngid ${x.gid}\nsize ${x.size}\n`},
  ps:k=>"PID PPID UID STATE CPU COMMAND\n"+k.p.filter(Boolean).map(x=>`${x.pid} ${x.ppid} ${x.uid} ${Object.keys(S).find(n=>S[n]===x.state)} ${x.cpu} ${x.name}`).join("\n")+"\n",
  kill:(k,p,a)=>k.kill(Number(a.at(-1)),a[0]?.startsWith("-")?Number(a[0].slice(1)):SIG.term),
  sleep:(k,p,a)=>{if(!p.phase){p.phase=1;k.sleep(p.pid,Number(a[0])||1);return E.again}return 0},
  grep:(k,p,a)=>{let v=input(k,p);if(v===E.again)return v;let re;try{re=new RegExp(a[0]||"")}catch{return {code:2,out:"grep: bad pattern\n"}}let z=v.split("\n").filter(x=>re.test(x)).join("\n");return z+(z?"\n":"")},
  sort:(k,p)=>{let v=input(k,p);if(v===E.again)return v;return v.trimEnd().split("\n").sort().join("\n")+"\n"},
  wc:(k,p)=>{let v=input(k,p);if(v===E.again)return v;return `${v.trim()?v.trimEnd().split("\n").length:0} ${v.trim()?v.trim().split(/\s+/).length:0} ${te.encode(v).length}\n`},
  head:(k,p,a)=>{let v=input(k,p);if(v===E.again)return v;let n=a[0]==="-n"?Number(a[1]):10;return v.split("\n").slice(0,n).join("\n")+"\n"},
  free:k=>k.pv(k.get(k.cur)||k.get(1),"/proc/meminfo"),
  uptime:k=>`up ${k.tick} ticks\n`,
  df:k=>`Filesystem blocks used free\nsfs ${k.fs.b.length} ${k.fs.bm.filter(Boolean).length} ${k.fs.bm.filter(x=>!x).length}\n`,
  fsck:k=>{let e=k.fs.fsck();return e.length?{code:1,out:e.join("\n")+"\n"}:"SFS clean\n"},
  dmesg:k=>k.log.join("\n")+(k.log.length?"\n":""),
  jobs:k=>k.jobs.map(x=>`[${x.id}] ${x.pid.join(",")} ${x.bg?"running":"done"} ${x.line}`).join("\n")+"\n",
  doom:(k,p)=>{k.wasm(p,"doom");return E.again},
  help:()=>"help uname id whoami pwd ls cat echo printf touch mkdir rm cp mv chmod stat ps kill sleep grep sort wc head df free uptime fsck dmesg jobs doom\n"
}

export function sheetFormula(){return `=LET(
_d,"␝",_rd,"␞",_fd,"␟",_old,B2,_pulse,N('TERMINAL'!$B$3),_line,TRIM('TERMINAL'!$B$5),
_g,LAMBDA(_s,_z,_n,IFERROR(INDEX(SPLIT(_s,_z,FALSE,FALSE),1,_n),"")),_gn,LAMBDA(_s,_z,_n,IFERROR(VALUE(_g(_s,_z,_n)),0)),
_pf,LAMBDA(_q,_n,_g(_q,_fd,_n)),_pn,LAMBDA(_q,_n,_gn(_q,_fd,_n)),_set,LAMBDA(_q,_n,_v,TEXTJOIN(_fd,FALSE,MAKEARRAY(1,11,LAMBDA(_x,_c,IF(_c=_n,_v,_pf(_q,_c)))))),
_pr,LAMBDA(_id,_pp,_st,_cpu,_nm,_raw,_ph,_wk,_uid,_in,_out,TEXTJOIN(_fd,FALSE,_id,_pp,_st,_cpu,_nm,_raw,_ph,_wk,_uid,_in,_out)),
_fr,LAMBDA(_pa,_ty,_mo,_ui,_gi,_da,TEXTJOIN(_fd,FALSE,_pa,_ty,_mo,_ui,_gi,_da)),
_fs0,TEXTJOIN(_rd,FALSE,_fr("/","d","755",0,0,""),_fr("/bin","d","755",0,0,""),_fr("/home","d","755",0,0,""),_fr("/home/user","d","755",1000,1000,""),_fr("/tmp","d","777",0,0,""),_fr("/etc","d","755",0,0,""),_fr("/etc/passwd","f","644",0,0,"root:x:0:0:root:/root:/bin/sh"&CHAR(10)&"user:x:1000:1000:user:/home/user:/bin/sh"&CHAR(10)),_fr("/dev","d","755",0,0,""),_fr("/dev/console","c","666",0,0,""),_fr("/dev/null","c","666",0,0,""),_fr("/proc","d","555",0,0,"")),
_z,_pr(0,0,0,0,"","",0,0,0,0,0),_ini,TEXTJOIN(_d,FALSE,_pulse,0,1,2,0,"/","BOOTING SheetOS..."&CHAR(10)&"Sheets32 16R/MMU........ OK"&CHAR(10)&"SFS journal.............. clean"&CHAR(10)&"Starting init............ pid 1"&CHAR(10)&CHAR(10)&"SheetOS 1.0"&CHAR(10),_fs0,_pr(1,0,1,0,"init","",0,0,0,0,0),_z,_z,_z,_z,_z,_z,_z,0,0,0,0,0,0,"",0,"",""),
_s,IF(OR(_old="",_old=0),_ini,_old),_last,_gn(_s,_d,1),_tick,_gn(_s,_d,2),_cur,_gn(_s,_d,3),_next,_gn(_s,_d,4),_uid,_gn(_s,_d,5),_cwd,_g(_s,_d,6),_tout,_g(_s,_d,7),_fs,_g(_s,_d,8),
_ps,MAKEARRAY(1,8,LAMBDA(_x,_c,_g(_s,_d,8+_c))),_seq,_gn(_s,_d,17),_ap,_gn(_s,_d,18),_ad,_gn(_s,_d,19),_ai,_gn(_s,_d,20),_sw,_gn(_s,_d,21),_sy,_gn(_s,_d,22),_fault,_g(_s,_d,23),_doom,_gn(_s,_d,24),_b1,_g(_s,_d,25),_b2,_g(_s,_d,26),
_raw,TRIM(REGEXREPLACE(_line,"[ ]*&[ ]*$","")),_pipe,IF(_raw="demo","spinA|spinB",_raw),_seg,SPLIT(_pipe,"|",FALSE,TRUE),_need,MIN(3,COLUMNS(_seg)),
_sta,MAP(_ps,LAMBDA(_q,_pn(_q,3))),_av,IFERROR(FILTER(SEQUENCE(1,8),SEQUENCE(1,8)>1,(_sta=0)+(_sta=5)),0),_nav,COUNTIF(_av,">0"),
_spawn,MAKEARRAY(1,8,LAMBDA(_x,_c,LET(_at,IFERROR(MATCH(_c,_av,0),0),IF(AND(_at>0,_at<=_need),LET(_rr,TRIM(INDEX(_seg,1,_at)),_nm,IFERROR(INDEX(SPLIT(_rr," ",FALSE,TRUE),1,1),"sh"),_pr(_next+_at-1,1,1,0,_nm,_rr,0,0,_uid,IF(_at=1,0,_at-1),IF(_at=_need,0,_at))),INDEX(_ps,1,_c))))),
_cmdstate,TEXTJOIN(_d,FALSE,_pulse,_tick,_cur,IF(_nav>=_need,_next+_need,_next),_uid,_cwd,RIGHT(_tout&"$ "&_line&CHAR(10)&IF(_nav<_need,"fork: process table full"&CHAR(10),""),12000),_fs,IF(_nav>=_need,_spawn,_ps),_seq+1,_seq+1,_seq+1,_seq+1,_sw,_sy,_fault,_doom,IF(_need>1,"~",""),IF(_need>2,"~","")),
_wp,MAP(_ps,LAMBDA(_q,LET(_st,_pn(_q,3),_in,_pn(_q,10),_ok,OR(AND(_in=1,_b1<>"~"),AND(_in=2,_b2<>"~")),IF(OR(AND(_st=3,_pn(_q,8)<=_tick),AND(_st=4,_ok)),_set(_q,3,1),_q)))),_ws,MAP(_wp,LAMBDA(_q,_pn(_q,3))),_c1,MOD(_cur,8)+1,_c2,MOD(_cur+1,8)+1,_c3,MOD(_cur+2,8)+1,_c4,MOD(_cur+3,8)+1,_c5,MOD(_cur+4,8)+1,_c6,MOD(_cur+5,8)+1,_c7,MOD(_cur+6,8)+1,_c8,MOD(_cur+7,8)+1,_pick,IFS(_pn(INDEX(_wp,1,_c1),3)=1,_c1,_pn(INDEX(_wp,1,_c2),3)=1,_c2,_pn(INDEX(_wp,1,_c3),3)=1,_c3,_pn(INDEX(_wp,1,_c4),3)=1,_c4,_pn(INDEX(_wp,1,_c5),3)=1,_c5,_pn(INDEX(_wp,1,_c6),3)=1,_c6,_pn(INDEX(_wp,1,_c7),3)=1,_c7,_pn(INDEX(_wp,1,_c8),3)=1,_c8,TRUE,0),_q,IF(_pick=0,_z,INDEX(_wp,1,_pick)),
_pid,_pn(_q,1),_pcpu,_pn(_q,4),_nm,_pf(_q,5),_qr,_pf(_q,6),_ph,_pn(_q,7),_inp,_pn(_q,10),_outp,_pn(_q,11),_stdin,IF(_inp=1,_b1,IF(_inp=2,_b2,"")),_blocked,AND(_inp>0,_stdin="~"),
_clean,TRIM(IFERROR(REGEXREPLACE(_qr,"[ ]*(>>|>)[ ]*[^ ]+[ ]*$",""),_qr)),_wa,SPLIT(_clean," ",FALSE,TRUE),_cmd,LOWER(IFERROR(INDEX(_wa,1,1),"")),_a1,IFERROR(INDEX(_wa,1,2),""),_a2,IFERROR(INDEX(_wa,1,3),""),_arg,TRIM(IFERROR(REGEXREPLACE(_clean,"^[^ ]+[ ]*",""),"")),_target,IFERROR(REGEXEXTRACT(_qr,"(?:>>|>)[ ]*([^ ]+)[ ]*$"),""),_app,IFERROR(ISNUMBER(SEARCH(">>",_qr)),FALSE),
_fa,SPLIT(_fs,_rd,FALSE,FALSE),_ff,LAMBDA(_x,_n,_g(_x,_fd,_n)),_paths,MAP(_fa,LAMBDA(_x,_ff(_x,1))),_fget,LAMBDA(_pa,_n,IFERROR(_ff(INDEX(_fa,1,MATCH(_pa,_paths,0)),_n),"")),
_put,LAMBDA(_pa,_data,_aa,IF(COUNTIF(_paths,_pa)=0,_fs&_rd&_fr(_pa,"f","644",_uid,_uid,_data),TEXTJOIN(_rd,FALSE,MAP(_fa,LAMBDA(_x,IF(_ff(_x,1)=_pa,_fr(_pa,_ff(_x,2),_ff(_x,3),_ff(_x,4),_ff(_x,5),IF(_aa,_ff(_x,6)&_data,_data)),_x)))))),
_prefix,IF(_a1="","/",IF(_a1="/","/",_a1&"/")),_cand,IFERROR(FILTER(_paths,LEFT(_paths,LEN(_prefix))=_prefix),""),_names,MAP(_cand,LAMBDA(_x,MID(_x,LEN(_prefix)+1,999))),_ls,IFERROR(TEXTJOIN("  ",TRUE,FILTER(_names,_names<>"",REGEXMATCH(_names,"/")=FALSE)),"")&CHAR(10),
_pst,"PID PPID UID STATE CPU COMMAND"&CHAR(10)&TEXTJOIN(CHAR(10),TRUE,MAP(_wp,LAMBDA(_x,IF(_pn(_x,1)=0,"",_pn(_x,1)&" "&_pn(_x,2)&" "&_pn(_x,9)&" "&SWITCH(_pn(_x,3),1,"READY",2,"RUNNING",3,"SLEEPING",4,"IO_WAIT",5,"ZOMBIE","FREE")&" "&_pn(_x,4)&" "&_pf(_x,5)))))&CHAR(10),
_res,IF(_blocked,"",SWITCH(_nm,"spinA","AAAAA"&CHAR(10),"spinB","BBBBB"&CHAR(10),"init","","doom","",SWITCH(_cmd,"","","echo",_arg&CHAR(10),"printf",SUBSTITUTE(_arg,"\\n",CHAR(10)),"pwd",_cwd&CHAR(10),"uname",IF(_a1="-a","SheetOS sheets32 1.0 unix-formula #22 USER"&CHAR(10),"SheetOS"&CHAR(10)),"id","uid="&_uid&" gid="&_uid&" pid="&_pid&CHAR(10),"whoami",IF(_uid=0,"root","user")&CHAR(10),"cat",IF(_a1="/proc/cpuinfo","processor : 0"&CHAR(10)&"model name : Google Sheets Virtual Processor"&CHAR(10)&"architecture : sheets32"&CHAR(10),IF(_a1="/proc/meminfo","MemTotal: 65536 bytes"&CHAR(10)&"MemFree: 49152 bytes"&CHAR(10)&"Processes: "&COUNTIF(_ws,">0")&CHAR(10),_fget(_a1,6))),"ls",_ls,"ps",_pst,"grep",IFERROR(TEXTJOIN(CHAR(10),TRUE,FILTER(SPLIT(_stdin,CHAR(10),FALSE,FALSE),REGEXMATCH(SPLIT(_stdin,CHAR(10),FALSE,FALSE),_a1))),"")&CHAR(10),"sort",IFERROR(TEXTJOIN(CHAR(10),TRUE,SORT(SPLIT(_stdin,CHAR(10),FALSE,FALSE))),"")&CHAR(10),"wc",COUNTA(SPLIT(TRIM(_stdin),CHAR(10)))&" "&COUNTA(SPLIT(TRIM(_stdin)," "))&" "&LEN(_stdin)&CHAR(10),"df","Filesystem blocks used free"&CHAR(10)&"sfs 512 "&COUNTA(_fa)&" "&(512-COUNTA(_fa))&CHAR(10),"free","MemTotal: 65536 bytes"&CHAR(10)&"MemFree: 49152 bytes"&CHAR(10),"uptime","up "&_tick&" ticks"&CHAR(10),"fsck","SFS clean; journal sequence "&_seq&CHAR(10),"help","help uname id whoami pwd ls cat echo printf touch mkdir rm cp mv chmod stat ps kill sleep grep sort wc head df free uptime fsck dmesg jobs doom demo"&CHAR(10),"touch","","mkdir","","rm","","cp","","mv","","chmod","","sleep","","kill","","command not found: "&_cmd&CHAR(10)))),
_fsadd,LAMBDA(_pa,_ty,_mo,IF(OR(_pa="",COUNTIF(_paths,_pa)),_fs,_fs&_rd&_fr(_pa,_ty,_mo,_uid,_uid,""))),_fsrm,LAMBDA(_pa,IFERROR(TEXTJOIN(_rd,FALSE,FILTER(_fa,_paths<>_pa)),_fs)),
_fs1,IF(_blocked,_fs,SWITCH(_cmd,"touch",_fsadd(_a1,"f","644"),"mkdir",_fsadd(_a1,"d","755"),"rm",_fsrm(_a1),"cp",_put(_a2,_fget(_a1,6),FALSE),"mv",TEXTJOIN(_rd,FALSE,MAP(_fa,LAMBDA(_x,IF(_ff(_x,1)=_a1,_fr(_a2,_ff(_x,2),_ff(_x,3),_ff(_x,4),_ff(_x,5),_ff(_x,6)),_x)))),"chmod",TEXTJOIN(_rd,FALSE,MAP(_fa,LAMBDA(_x,IF(_ff(_x,1)=_a2,_fr(_a2,_ff(_x,2),_a1,_ff(_x,4),_ff(_x,5),_ff(_x,6)),_x)))),IF(_target<>"",_put(_target,_res,_app),_fs))),
_long,OR(_nm="init",_nm="spinA",_nm="spinB",_nm="doom"),_sleep,_cmd="sleep",_nst,IF(_blocked,4,IF(_sleep,3,IF(_long,1,5))),_nw,IF(_sleep,_tick+MAX(1,IFERROR(VALUE(_a1),1)),0),_nq,_pr(_pid,_pn(_q,2),_nst,_pcpu+1,_nm,_qr,IF(_sleep,1,_ph),_nw,_pn(_q,9),_inp,_outp),
_kill,IF(_cmd="kill",IFERROR(VALUE(IF(LEFT(_a1,1)="-",_a2,_a1)),0),0),_np,MAKEARRAY(1,8,LAMBDA(_x,_c,LET(_v,IF(_c=_pick,_nq,INDEX(_wp,1,_c)),IF(AND(_kill>0,_pn(_v,1)=_kill),_set(_v,3,5),_v)))),
_emit,IF(_target<>"","",_res),_no,RIGHT(_tout&IF(AND(_outp=0,_emit<>""),_emit,""),12000),_nb1,IF(_outp=1,_res,_b1),_nb2,IF(_outp=2,_res,_b2),_done,TEXTJOIN(_d,FALSE,_last,_tick+1,IF(_pick=0,_cur,_pick),_next,_uid,_cwd,_no,_fs1,_np,_seq,_ap,_ad,_ai,_sw+--(_pick<>_cur),_sy+--AND(_pick>0,_nm<>"init"),_fault,_doom+--(_nm="doom"),_nb1,_nb2),
IF(_pulse<>_last,_cmdstate,_done))`.replace(/\n\s*/g,"")}

export function vfsTests(){
  let k=new OS();k.boot();let p=k.get(1),fd=k.open(p,"/tmp/a",O.creat|O.rw);assert(fd>=0);assert.equal(k.write(p,fd,"abc"),3);assert.equal(k.lseek(p,fd,0),0);assert.equal(td.decode(k.read(p,fd,9)),"abc");assert.equal(k.close(p,fd),0)
  assert.equal(k.chdir(p,"/home/user"),0);assert.equal(k.getcwd(p),"/home/user");let z=k.open(p,"/proc/cpuinfo");assert(td.decode(k.read(p,z)).includes("sheets32"));let d=k.open(p,"/dev/zero");assert.deepEqual([...k.read(p,d,3)],[0,0,0]);return 10
}

export function proc2Tests(){
  let k=new OS();k.boot();let p=k.get(1),fd=k.open(p,"/tmp/cow",O.creat|O.rw);k.write(p,fd,"x");let id=k.fork(p),c=k.get(id);assert.equal(c.fd[fd],p.fd[fd]);assert.equal(k.o[p.fd[fd]].ref,2)
  let pf=p.pt[0].f,cf=c.pt[0].f;k.mem(p,4,8,1);assert.notEqual(p.pt[0].f,cf);assert.equal(k.mem(c,4),0);assert.equal(k.mem(p,4),8)
  let x=k.install("/bin/x",[[I.li,2,9],[I.jmp,1]]);assert(x>0);assert.equal(k.execve(c,"/bin/x",["x"]),0);assert.equal(c.pc,0);k.exit(c,7);assert.deepEqual(k.waitpid(p,id),{pid:id,status:7});assert(k.mmap(p,600)>0);return 11
}

export function pipeTests(){
  let k=new OS();k.boot();let p=k.get(1),[r,w]=k.pipe(p);assert.equal(k.write(p,w,"abc"),3);assert.equal(td.decode(k.read(p,r,2)),"ab");assert.equal(td.decode(k.read(p,r,2)),"c");assert.equal(k.dup2(p,w,9),9);assert.equal(k.o[p.fd[w]].ref,2);k.close(p,w);k.close(p,9);assert.equal(k.read(p,r,2).length,0)
  let [r2,w2]=k.pipe(p),q=k.pi[k.fd(p,w2).pipe];q.b=Array(q.cap).fill(1);assert.equal(k.write(p,w2,"x"),E.again);assert.equal(p.state,S.io);k.close(p,r2);assert.equal(k.write(p,w2,"x"),E.pipe);assert(p.sig&(1<<SIG.pipe));k.feed("ok");return 12
}

export function secTests(){
  let k=new OS();k.boot();let p=k.get(1),n=k.fs.mk("/tmp/root","f",0o600);assert.equal(k.login(p,"user"),0);assert.equal(p.uid,1000);assert.equal(k.open(p,"/tmp/root"),E.access);assert.equal(k.chmod(p,"/tmp/root",0o644),E.perm)
  let id=k.spawn("sig",[[I.nop],[I.jmp,0]],1000,p.pid),q=k.get(id);k.signal(q,SIG.term,9);k.kill(id,SIG.term);k.cur=id;k.load(q);k.sigstep(q);assert.equal(q.pc,9);assert.equal(q.r[0],SIG.term);assert.equal(k.kill(999),E.srch);return 9
}

export function shTests(){
  assert.deepEqual(lex(`echo "a b" | grep a > x &`),["echo","a b","|","grep","a",">","x","&"]);let q=parse("echo a; echo b | wc");assert.equal(q.length,2);assert.equal(q[1].c.length,2)
  let k=new OS();k.boot();let p=k.get(1),at=k.tty.out.length;k.shell("echo 'hello world' > /tmp/a");k.shell("cat /tmp/a | grep world | wc");let z=k.tty.out.slice(at);assert(z.includes("1 2 12"));k.shell("mkdir /tmp/d; cp /tmp/a /tmp/d/b");assert.equal(k.fs.text(k.fs.resolve("/tmp/d/b")),"hello world\n");assert.equal(k.shell("cd /tmp/d"),"");assert.equal(k.getcwd(p),"/tmp/d");return 10
}

export function wasmTests(){
  let k=new OS();k.boot();let p=k.get(1),msg=k.shell("doom &");assert(msg.includes("[1]"));let d=k.p.find(x=>x?.name==="doom");assert(d&&d.state===S.ready);for(let n=0;n<40;n++)k.clock();assert(d.wasm.ops>0);assert.equal(d.wasm.magic,"SXE1");d.wasm.call=[10];k.cur=d.pid;k.load(d);k.wstep(d);assert.equal(d.r[0],d.pid);assert.equal(d.wasm.reason,WHY.syscall);return 8
}

export function formulaTests(){let f=sheetFormula(),d=0,q=0;for(let i=0;i<f.length;i++){if(f[i]==='"'&&f[i-1]!=="\\")q=!q;else if(!q&&f[i]==="(")d++;else if(!q&&f[i]===")")d--;assert(d>=0)}assert.equal(d,0);assert(f.length<50000);for(const x of ["MAKEARRAY","REGEXEXTRACT","spinA","/proc/cpuinfo","_doom","B2"])assert(f.includes(x));return 9}
export function allTests(){return txTests()+cpuTests()+procTests()+fsTests()+vfsTests()+proc2Tests()+pipeTests()+secTests()+shTests()+wasmTests()+formulaTests()}

if(process.argv[1]&&process.argv[1].endsWith("os.mjs")){if((process.argv[2]||"test")==="test")process.stdout.write(`ok ${allTests()}\n`)}
