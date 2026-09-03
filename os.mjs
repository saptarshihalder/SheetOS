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
