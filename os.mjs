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
