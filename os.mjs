import assert from "node:assert/strict"

export const N=8,R=16,PG=256,NP=256,NF=64,NO=32,NPIPE=8
export const S={free:0,ready:1,run:2,sleep:3,io:4,zombie:5}
export const E={ok:0,perm:-1,noent:-2,srch:-3,intr:-4,io:-5,badf:-9,again:-11,nomem:-12,access:-13,fault:-14,busy:-16,exist:-17,nodev:-19,notdir:-20,isdir:-21,inval:-22,mfile:-24,nospc:-28,pipe:-32,range:-34,nosys:-38}
export const SIG={hup:1,int:2,kill:9,pipe:13,term:15,child:17,stop:19,cont:18}
export const O={rd:0,wr:1,rw:2,creat:64,trunc:512,append:1024}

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

const ps=(pid,name,uid=0)=>({pid,ppid:0,pgid:pid,uid,gid:uid,name,state:S.ready,pc:0,sp:0xfffc,r:Array(R).fill(0),pt:{},cwd:1,fd:Array(16).fill(-1),sig:0,mask:0,exit:0,cpu:0,wake:0,prog:[],args:[],env:["PATH=/bin","HOME=/"],phase:0,kids:[]})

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
  kill(pid,sig=SIG.term){let p=this.get(pid);if(!p)return E.srch;if(p.pid===1&&sig===SIG.kill)return E.perm;p.sig|=1<<sig;if(sig===SIG.kill||sig===SIG.term){p.state=S.zombie;p.exit=128+sig;this.closeAll?.(p);if(pid===this.cur)this.sched()}if(sig===SIG.stop)p.state=S.sleep;if(sig===SIG.cont&&p.state===S.sleep)p.state=S.ready;return 0}
  clock(){this.tick++;this.wake();if(!this.cur)this.sched();let p=this.get(this.cur);if(!p)return 0;let ins=p.prog[p.pc]||[I.sys];this.cpu.step(p.prog);p.cpu++;if(this.cpu.cause===64){this.cpu.cause=0;this.sched()}else if(this.cpu.cause===32){this.save();this.sys?.(p);if(p.state===S.run){this.cpu.pc=this.cpu.ret;this.cpu.mode=1}}else if(this.cpu.cause){let c=this.cpu.cause;this.cpu.cause=0;this.kill(p.pid,c===13?SIG.kill:SIG.term);this.log.push(`fault pid ${p.pid} cause ${c}`)}return p.pid}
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
