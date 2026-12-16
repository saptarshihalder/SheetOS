import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'

// Reference machine for differential tests. This is not the spreadsheet runtime.
const U=x=>BigInt.asUintN(64,BigInt(x)), S=x=>BigInt.asIntN(64,BigInt(x)), W=x=>U(BigInt.asIntN(32,BigInt(x)))
const bit=n=>1n<<BigInt(n), mask=n=>bit(n)-1n, sext=(x,n)=>BigInt.asIntN(n,BigInt(x))
const BASE=0x80000000n, IRQ=0xaaa, SSTATUS=0x80000003000de162n
export class Fault extends Error { constructor(cause,value=0n){super(`trap ${cause} at ${U(value).toString(16)}`);this.cause=cause;this.value=U(value)} }
class Store {
  constructor(size){this.size=size;this.pages=new Map()}
  read(a,n,overlay){let v=0n;for(let i=n-1;i>=0;i--){let p=(a+i)>>>12,q=overlay?.get(p)||this.pages.get(p);v=(v<<8n)|BigInt(q?.[(a+i)&4095]||0)}return v}
  write(a,n,v,overlay){let m=overlay||this.pages;for(let i=0;i<n;i++){let p=(a+i)>>>12,q=m.get(p);if(!q){q=new Uint8Array(this.pages.get(p)||4096);m.set(p,q)}q[(a+i)&4095]=Number(v&255n);v>>=8n}}
  save(){return [...this.pages].map(([p,b])=>[p,Buffer.from(b).toString('base64')])}
  load(z){this.pages=new Map(z.map(([p,b])=>[p,new Uint8Array(Buffer.from(b,'base64'))]))}
}
export class RV {
  constructor({ram=128<<20,disk=64<<20,tick=1,trace=false}={}){
    if(!Number.isSafeInteger(ram)||ram<=0||ram>0x7fffffff)throw Error('bad RAM size')
    this.ram=new Store(ram);this.disk=new Store(typeof disk==='number'?disk:disk.length)
    if(typeof disk!=='number')for(let i=0;i<disk.length;i+=4096){let b=disk.subarray(i,i+4096);if(b.some(x=>x))this.disk.pages.set(i>>>12,Uint8Array.from([...b,...Array(4096-b.length).fill(0)]))}
    this.x=Array(32).fill(0n);this.pc=BASE;this.mode=3;this.csr=new Map();this.time=0n;this.cycles=0n;this.instret=0n;this.tick=BigInt(tick);this.trace=trace;this.epoch=0;this.tx=null;this.res=null;this.wfi=false;this.last=null
    if(this.tick<=0n)throw Error('bad timer step')
    for(const n of [0x300,0x302,0x303,0x304,0x305,0x306,0x30a,0x340,0x341,0x342,0x343,0x344,0x105,0x106,0x10a,0x140,0x141,0x142,0x143,0x180,0x3a0,0x3a2])this.csr.set(n,0n)
    for(let i=0;i<16;i++)this.csr.set(0x3b0+i,0n)
    this.csr.set(0x14d,mask(64));this.dev={uart:{rx:[],out:'',ier:0,lcr:0,scr:0,dll:0,dlm:0},plic:{priority:Array(32).fill(0),enable:[0,0],threshold:[0,0],claimed:[0,0]},virt:{status:0,featureSel:0,driverSel:0,features:[0,0],queueSel:0,num:0,ready:0,desc:0n,avail:0n,used:0n,last:0,irq:0,notify:false},msip:0,mtimecmp:mask(64)}
  }
  get output(){return this.dev.uart.out}
  input(data){for(const b of typeof data==='string'?new TextEncoder().encode(data):data)this.dev.uart.rx.push(Number(b)&255)}
  state(){return {x:[...this.x],pc:this.pc,mode:this.mode,csr:new Map(this.csr),time:this.time,cycles:this.cycles,instret:this.instret,res:this.res&&{...this.res},wfi:this.wfi,dev:structuredClone(this.dev)}}
  begin(){if(this.tx)throw Error('epoch already open');this.tx={before:this.state(),ram:new Map(),disk:new Map(),stores:[]};return this.epoch+1}
  abort(){if(!this.tx)throw Error('no epoch');let b=this.tx.before;for(const k of Object.keys(b))this[k]=b[k];this.tx=null}
  commit(){if(!this.tx)throw Error('no epoch');let t=this.tx;for(const [p,b] of t.ram)this.ram.pages.set(p,b);for(const [p,b] of t.disk)this.disk.pages.set(p,b);this.tx=null;this.x[0]=0n;return {epoch:++this.epoch,pc:this.pc,mode:this.mode,time:this.time,instret:this.instret,stores:t.stores,ram:[...t.ram.keys()],disk:[...t.disk.keys()]}}
  range(a,n){return a>=BASE&&a+BigInt(n)<=BASE+BigInt(this.ram.size)}
  read(a,n=1){a=U(a);if(![1,2,4,8].includes(n))throw Error('bad access size');if(this.range(a,n))return this.ram.read(Number(a-BASE),n,this.tx?.ram);return this.mmio(a,n)}
  write(a,n,v){a=U(a);v=BigInt(v)&mask(n*8);if(![1,2,4,8].includes(n))throw Error('bad access size');if(this.range(a,n)){this.ram.write(Number(a-BASE),n,v,this.tx?.ram);if(this.res&&a<this.res.a+BigInt(this.res.n)&&a+BigInt(n)>this.res.a)this.res=null;this.tx?.stores.push({a,n,v});return}this.mmio(a,n,v)}
  bytes(a,n){let b=new Uint8Array(n);for(let i=0;i<n;i++)b[i]=Number(this.read(BigInt(a)+BigInt(i),1));return b}
  poke(a,b){a=BigInt(a);if(!this.range(a,b.length))throw Error('image outside RAM');for(let i=0;i<b.length;i++)this.ram.write(Number(a-BASE)+i,1,BigInt(b[i]),this.tx?.ram)}
  pmp(a,n,write,exec,mode){
    let end=a+BigInt(n),prev=0n
    for(let i=0;i<16;i++){
      let cfg=Number((this.csr.get(i<8?0x3a0:0x3a2)||0n)>>BigInt((i%8)*8)&255n),pa=this.csr.get(0x3b0+i)||0n,kind=cfg>>3&3,lo=0n,hi=0n
      if(kind===1){lo=prev<<2n;hi=pa<<2n}else if(kind===2){lo=pa<<2n;hi=lo+4n}else if(kind===3){let k=0;while(k<54&&(pa&bit(k)))k++;let size=bit(k+3);lo=(pa&~mask(k))<<2n;hi=lo+size}
      prev=pa;if(!kind||end<=lo||a>=hi)continue
      if(a<lo||end>hi)return false
      if(mode===3&&!(cfg&128))return true
      return !!(cfg&(exec?4:write?2:1))
    }
    return mode===3
  }
  translate(va,kind,n=1,dirty=true){
    va=U(va);let ms=this.csr.get(0x300)||0n,eff=this.mode
    if(kind!=='x'&&this.mode===3&&(ms&bit(17)))eff=Number(ms>>11n&3n)
    let cause=kind==='x'?1:kind==='w'?7:5,pfault=kind==='x'?12:kind==='w'?15:13,pa=va,satp=this.csr.get(0x180)||0n
    if(eff!==3&&(satp>>60n)===8n){
      let upper=va>>39n;if(upper!==((va&bit(38))?mask(25):0n))throw new Fault(pfault,va)
      let table=(satp&mask(44))<<12n,leaf=false
      for(let level=2;level>=0;level--){
        let at=table+((va>>BigInt(12+level*9))&511n)*8n
        if(!this.range(at,8)||!this.pmp(at,8,false,false,eff))throw new Fault(cause,va)
        let pte=this.read(at,8),r=!!(pte&2n),w=!!(pte&4n),x=!!(pte&8n),u=!!(pte&16n)
        if(!(pte&1n)||(w&&!r)||(pte>>54n)!==0n)throw new Fault(pfault,va)
        if(r||x){
          if(eff===0&&!u||eff===1&&u&&(kind==='x'||!(ms&bit(18))))throw new Fault(pfault,va)
          if(kind==='x'&&!x||kind==='w'&&!w||kind==='r'&&!r&&!(x&&(ms&bit(19))))throw new Fault(pfault,va)
          let ppn=pte>>10n,low=level*9;if(ppn&mask(low))throw new Fault(pfault,va)
          if(!(pte&64n)||kind==='w'&&dirty&&!(pte&128n)){
            if(!((this.csr.get(0x30a)||0n)&bit(61)))throw new Fault(pfault,va)
            if(!this.pmp(at,8,true,false,eff))throw new Fault(cause,va)
            this.write(at,8,pte|64n|(kind==='w'&&dirty?128n:0n))
          }
          pa=(ppn<<12n)|(va&mask(12+low));leaf=true;break
        }
        if(pte&(16n|64n|128n))throw new Fault(pfault,va)
        table=(pte>>10n)<<12n
      }
      if(!leaf)throw new Fault(pfault,va)
    }
    if(!this.pmp(pa,n,kind==='w',kind==='x',eff))throw new Fault(cause,va)
    return pa
  }
  access(a,n,kind,v){
    a=U(a);if(a%BigInt(n))throw new Fault(kind==='x'?0:kind==='w'?6:4,a)
    let pa=this.translate(a,kind,n)
    try{return kind==='w'?this.write(pa,n,v):this.read(pa,n)}catch(e){if(e instanceof Fault)throw new Fault(kind==='x'?1:kind==='w'?7:5,a);throw e}
  }
  pending(){
    let m=(this.csr.get(0x344)||0n)&(bit(1)),p=this.dev.plic,v=this.dev.virt
    if(this.dev.msip)m|=bit(3)
    if(this.time>=this.dev.mtimecmp)m|=bit(7)
    if((this.csr.get(0x30a)&bit(63))&&this.time>=this.csr.get(0x14d))m|=bit(5)
    if(this.claim(0,false))m|=bit(11)
    if(this.claim(1,false))m|=bit(9)
    return m
  }
  claim(ctx,take){
    let p=this.dev.plic,raw=(this.dev.virt.irq?2:0)|((this.dev.uart.rx.length&&(this.dev.uart.ier&1))?1024:0),best=0,pri=p.threshold[ctx]
    raw&=p.enable[ctx];raw&=~(p.claimed[0]|p.claimed[1])
    for(let i=1;i<32;i++)if((raw&(1<<i))&&p.priority[i]>pri){best=i;pri=p.priority[i]}
    if(take&&best)p.claimed[ctx]|=1<<best
    return best
  }
  interrupt(){
    let pend=this.pending()&(this.csr.get(0x304)||0n),ms=this.csr.get(0x300),del=this.csr.get(0x303)
    if(pend)this.wfi=false
    for(const n of [11,3,7,9,1,5])if(pend&bit(n)){
      let target=(del&bit(n))?1:3
      if(this.mode>target||this.mode===target&&!(ms&bit(target===3?3:1)))continue
      this.trap(n,0n,true);return true
    }
    return false
  }
  trap(cause,value=0n,irq=false){
    let to=this.mode!==3&&((this.csr.get(irq?0x303:0x302)||0n)&bit(cause))?1:3,ms=this.csr.get(0x300),v=U(value)
    if(to===1){this.csr.set(0x141,this.pc&~1n);this.csr.set(0x142,BigInt(cause)|(irq?bit(63):0n));this.csr.set(0x143,v);ms=(ms&~(bit(1)|bit(5)|bit(8)))|((ms&bit(1))<<4n)|(this.mode===1?bit(8):0n)}
    else{this.csr.set(0x341,this.pc&~1n);this.csr.set(0x342,BigInt(cause)|(irq?bit(63):0n));this.csr.set(0x343,v);ms=(ms&~(bit(3)|bit(7)|(3n<<11n)))|((ms&bit(3))<<4n)|(BigInt(this.mode)<<11n)}
    this.csr.set(0x300,ms);let vec=this.csr.get(to===1?0x105:0x305)||0n;this.pc=(vec&~3n)+(irq&&(vec&3n)===1n?BigInt(cause*4):0n);this.mode=to;this.wfi=false;this.res=null;this.event={cause,value:v,irq,to}
  }
  csrRead(n,check=true){
    if(check){if((n>>8&3)>this.mode||this.mode===1&&n===0x180&&(this.csr.get(0x300)&bit(20)))throw new Fault(2,this.insn||0)
      if(n>=0xc00&&n<=0xc02&&this.mode<3){let b=bit(n-0xc00);if(!(this.csr.get(0x306)&b)||this.mode===0&&!(this.csr.get(0x106)&b))throw new Fault(2,this.insn||0)}}
    if(n===0x100)return this.csr.get(0x300)&SSTATUS
    if(n===0x104)return this.csr.get(0x304)&this.csr.get(0x303)
    if(n===0x144)return this.pending()&this.csr.get(0x303)
    if(n===0x344)return this.pending()
    if(n===0x301)return (2n<<62n)|bit(0)|bit(8)|bit(12)|bit(18)|bit(20)
    if(n===0xc00||n===0xb00)return this.cycles
    if(n===0xc01)return this.time
    if(n===0xc02||n===0xb02)return this.instret
    if(n>=0xf11&&n<=0xf14)return 0n
    if(n===0x14d&&check&&this.mode<3&&(!(this.csr.get(0x30a)&bit(63))||!(this.csr.get(0x306)&2n)))throw new Fault(2,this.insn||0)
    if(!this.csr.has(n))throw new Fault(2,this.insn||0)
    return this.csr.get(n)
  }
  csrWrite(n,v,check=true){
    v=U(v);this.csrRead(n,check);if(check&&(n>>10&3)===3)throw new Fault(2,this.insn||0)
    if(n===0x100){this.csr.set(0x300,(this.csr.get(0x300)&~SSTATUS)|(v&SSTATUS));return}
    if(n===0x104){let d=this.csr.get(0x303);this.csr.set(0x304,(this.csr.get(0x304)&~d)|(v&d&BigInt(IRQ)));return}
    if(n===0x144||n===0x344){this.csr.set(0x344,v&bit(1));return}
    if(n===0x301)return
    if(n===0xb00){this.cycles=v;return}if(n===0xb02){this.instret=v;return}
    if(n===0x180){if(v>>60n!==0n&&v>>60n!==8n)return;v&=(15n<<60n)|mask(60)}
    if(n===0x304||n===0x303)v&=BigInt(IRQ)
    if(n===0x302)v&=0xb3ffn
    if(n===0x30a)v&=bit(61)|bit(63)
    if(n===0x341||n===0x141)v&=~1n
    if(n===0x305||n===0x105){if((v&3n)>1n)v&=~3n}
    if(n===0x3a0||n===0x3a2){let old=this.csr.get(n),out=0n;for(let i=0;i<8;i++){let c=Number(old>>BigInt(i*8)&255n),q=Number(v>>BigInt(i*8)&255n)&0x9f;if((q&3)===2)q&=~2;out|=BigInt(c&128?c:q)<<BigInt(i*8)}v=out}
    if(n>=0x3b0&&n<0x3c0){let i=n-0x3b0,cfg=j=>Number(this.csr.get(j<8?0x3a0:0x3a2)>>BigInt(j%8*8)&255n);if(cfg(i)&128||i<15&&(cfg(i+1)&0x98)===0x88)return;v&=mask(54)}
    this.csr.set(n,v)
  }
  mmio(a,n,v){
    let wr=v!==undefined,u=this.dev.uart,p=this.dev.plic,z=this.dev.virt
    if(a>=0x10000000n&&a<0x10000008n&&n===1){let o=Number(a-0x10000000n),x=Number(v||0n);if(wr){if(o===0){if(u.lcr&128)u.dll=x;else u.out+=String.fromCharCode(x)}else if(o===1){if(u.lcr&128)u.dlm=x;else u.ier=x&15}else if(o===3)u.lcr=x;else if(o===7)u.scr=x;return}return BigInt(o===0?(u.lcr&128?u.dll:u.rx.shift()||0):o===1?(u.lcr&128?u.dlm:u.ier):o===2?(u.rx.length&&(u.ier&1)?4:1):o===3?u.lcr:o===5?0x60+(u.rx.length?1:0):o===7?u.scr:0)}
    if(a===0x2000000n&&n===4){if(wr)this.dev.msip=Number(v&1n);else return BigInt(this.dev.msip);return}
    if(a===0x2004000n&&n===8){if(wr)this.dev.mtimecmp=v;else return this.dev.mtimecmp;return}
    if(a===0x200bff8n&&n===8){if(wr)this.time=v;else return this.time;return}
    if(a>=0xc000000n&&a<0xc400000n&&n===4){let o=Number(a-0xc000000n),x=Number(v||0n)>>>0;if(o<128&&o%4===0){if(wr)p.priority[o/4]=x&7;else return BigInt(p.priority[o/4]);return}if(o===0x1000)return BigInt((z.irq?2:0)|((u.rx.length&&(u.ier&1))?1024:0));let ctx=o===0x2000||o===0x200000||o===0x200004?0:o===0x2080||o===0x201000||o===0x201004?1:-1;if(ctx>=0){if(o===0x2000||o===0x2080){if(wr)p.enable[ctx]=x;else return BigInt(p.enable[ctx])}else if(o===0x200000||o===0x201000){if(wr)p.threshold[ctx]=x&7;else return BigInt(p.threshold[ctx])}else if(wr){if(x<32)p.claimed[ctx]&=~(1<<x)}else return BigInt(this.claim(ctx,true));return}if(!wr)return 0n;return}
    if(a>=0x10001000n&&a<0x10001200n&&n===4){let o=Number(a-0x10001000n),x=Number(v||0n)>>>0
      if(!wr){let vals={0:0x74726976,4:2,8:2,12:0x554d4551,16:z.featureSel===1?1:0,20:z.featureSel,32:z.features[z.driverSel]||0,36:z.driverSel,48:z.queueSel,52:z.queueSel===0?256:0,56:z.num,68:z.ready,96:z.irq,112:z.status,128:Number(z.desc&0xffffffffn),132:Number(z.desc>>32n),144:Number(z.avail&0xffffffffn),148:Number(z.avail>>32n),160:Number(z.used&0xffffffffn),164:Number(z.used>>32n),256:Math.floor(this.disk.size/512)>>>0,260:0};return BigInt(vals[o]||0)}
      if(o===20)z.featureSel=x;else if(o===36)z.driverSel=x;else if(o===32&&z.driverSel<2)z.features[z.driverSel]=x;else if(o===48)z.queueSel=x;else if(o===56)z.num=x;else if(o===68)z.ready=x&1;else if(o===80)z.notify=x===0;else if(o===100)z.irq&=~x;else if(o===112){z.status=x;if(!x)Object.assign(z,{ready:0,num:0,last:0,irq:0,notify:false,desc:0n,avail:0n,used:0n})}else if([128,132,144,148,160,164].includes(o)){let k=o<144?'desc':o<160?'avail':'used';z[k]=o%8===0?(z[k]&~0xffffffffn)|BigInt(x):(z[k]&0xffffffffn)|(BigInt(x)<<32n)}return
    }
    throw new Fault(wr?7:5,a)
  }
  service(){
    let z=this.dev.virt;if(!z.notify||!z.ready||!(z.status&4))return
    let num=z.num;if(num<1||num>256||(num&(num-1)))throw Error('invalid virtqueue size')
    let rd=(a,n)=>{if(!this.range(a,n))throw Error('virtio DMA outside RAM');return this.read(a,n)},wr=(a,n,v)=>{if(!this.range(a,n))throw Error('virtio DMA outside RAM');this.write(a,n,v)}
    let avail=Number(rd(z.avail+2n,2));if(z.last===avail){z.notify=false;return}
    let head=Number(rd(z.avail+4n+BigInt(z.last%num*2),2)),chain=[],i=head,seen=new Set()
    while(true){if(i>=num||seen.has(i))throw Error('invalid virtqueue chain');seen.add(i);let d=z.desc+BigInt(i*16),e={a:rd(d,8),n:Number(rd(d+8n,4)),f:Number(rd(d+12n,2)),next:Number(rd(d+14n,2))};if(e.f&4)throw Error('indirect descriptors not negotiated');chain.push(e);if(!(e.f&1))break;i=e.next}
    let status=1,used=1,tail=chain.at(-1)
    if(chain.length>=3&&chain[0].n>=16&&!(chain[0].f&2)&&(tail.f&2)&&tail.n>=1){let h=chain[0],type=Number(rd(h.a,4)),sector=rd(h.a+8n,8),parts=chain.slice(1,-1),len=parts.reduce((s,d)=>s+d.n,0),pos=sector*512n
      if(type===0||type===1){if(pos+BigInt(len)<=BigInt(this.disk.size)&&parts.every(d=>!!(d.f&2)===(type===0)&&this.range(d.a,d.n))){status=0;let at=Number(pos);for(const d of parts)for(let k=0;k<d.n;k++){if(type===0)wr(d.a+BigInt(k),1,this.disk.read(at++,1,this.tx?.disk));else this.disk.write(at++,1,rd(d.a+BigInt(k),1),this.tx?.disk)}used=type===0?len+1:1}}else status=2
      wr(tail.a,1,BigInt(status))
    }else throw Error('invalid virtio block request')
    let ui=Number(rd(z.used+2n,2)),at=z.used+4n+BigInt(ui%num*8);wr(at,4,BigInt(head));wr(at+4n,4,BigInt(used));wr(z.used+2n,2,BigInt((ui+1)&65535));z.last=(z.last+1)&65535;z.irq|=1;if(z.last===avail)z.notify=false
  }
  execute(ins){
    let op=ins&127,rd=ins>>>7&31,f3=ins>>>12&7,rs1=ins>>>15&31,rs2=ins>>>20&31,f7=ins>>>25,a=this.x[rs1],b=this.x[rs2],next=U(this.pc+4n),v=null,bad=()=>{throw new Fault(2,ins)},jump=q=>{q=U(q);if(q&3n)throw new Fault(0,q);next=q},ii=sext(ins>>>20,12)
    if(op===0x37)v=sext(ins&0xfffff000,32)
    else if(op===0x17)v=this.pc+sext(ins&0xfffff000,32)
    else if(op===0x6f){let imm=sext(((ins>>>31)<<20)|((ins>>>12&255)<<12)|((ins>>>20&1)<<11)|((ins>>>21&1023)<<1),21);v=next;jump(this.pc+imm)}
    else if(op===0x67){if(f3)bad();v=next;jump((a+ii)&~1n)}
    else if(op===0x63){let imm=sext(((ins>>>31)<<12)|((ins>>>7&1)<<11)|((ins>>>25&63)<<5)|((ins>>>8&15)<<1),13),cond=f3===0?a===b:f3===1?a!==b:f3===4?S(a)<S(b):f3===5?S(a)>=S(b):f3===6?a<b:f3===7?a>=b:bad();if(cond)jump(this.pc+imm)}
    else if(op===3){let sizes=[1,2,4,8,1,2,4];if(f3>6)bad();v=this.access(a+ii,sizes[f3],'r');if(f3<4)v=sext(v,sizes[f3]*8)}
    else if(op===0x23){if(f3>3)bad();let imm=sext((ins>>>25<<5)|(ins>>>7&31),12);this.access(a+imm,1<<f3,'w',b)}
    else if(op===0x13){let sh=Number(ii&63n);if(f3===0)v=a+ii;else if(f3===2)v=BigInt(S(a)<ii);else if(f3===3)v=BigInt(a<U(ii));else if(f3===4)v=a^U(ii);else if(f3===6)v=a|U(ii);else if(f3===7)v=a&U(ii);else if(f3===1){if(ins>>>26)bad();v=a<<BigInt(sh)}else if(f3===5){if(ins>>>26===0)v=a>>BigInt(sh);else if(ins>>>26===16)v=S(a)>>BigInt(sh);else bad()}else bad()}
    else if(op===0x1b){let sh=BigInt(ins>>>20&31);if(f3===0)v=W(a+ii);else if(f3===1&&!f7)v=W(a<<sh);else if(f3===5&&!f7)v=W((a&0xffffffffn)>>sh);else if(f3===5&&f7===32)v=W(sext(a,32)>>sh);else bad()}
    else if(op===0x33||op===0x3b){let word=op===0x3b,bits=word?32:64,ua=word?a&0xffffffffn:a,ub=word?b&0xffffffffn:b,sa=sext(ua,bits),sb=sext(ub,bits),sh=BigInt(Number(b&BigInt(bits-1)))
      if(f7===1){if(f3===0)v=ua*ub;else if(!word&&f3===1)v=(sa*sb)>>64n;else if(!word&&f3===2)v=(sa*ub)>>64n;else if(!word&&f3===3)v=(ua*ub)>>64n;else if(f3===4)v=sb===0n?-1n:sa/sb;else if(f3===5)v=ub===0n?mask(bits):ua/ub;else if(f3===6)v=sb===0n?sa:sa%sb;else if(f3===7)v=ub===0n?ua:ua%ub;else bad()}
      else if(f7===0){if(f3===0)v=ua+ub;else if(f3===1)v=ua<<sh;else if(f3===5)v=ua>>sh;else if(!word&&f3===2)v=BigInt(sa<sb);else if(!word&&f3===3)v=BigInt(ua<ub);else if(!word&&f3===4)v=ua^ub;else if(!word&&f3===6)v=ua|ub;else if(!word&&f3===7)v=ua&ub;else bad()}
      else if(f7===32){if(f3===0)v=ua-ub;else if(f3===5)v=sa>>sh;else bad()}else bad();if(word)v=W(v)
    }
    else if(op===0x2f){if(f3!==2&&f3!==3)bad();let n=f3===2?4:8,fn=ins>>>27,pa=this.translate(a,fn===2?'r':'w',n,fn!==3);if(a%BigInt(n))throw new Fault(fn===2?4:6,a)
      if(fn===2){if(rs2)bad();v=this.access(a,n,'r');this.res={a:pa,n}}
      else if(fn===3){let yes=this.res&&this.res.a===pa&&this.res.n===n;this.res=null;if(yes)this.access(a,n,'w',b);v=yes?0n:1n}
      else{let old;try{old=this.access(a,n,'r')}catch(e){if(e instanceof Fault)e.cause=e.cause===13?15:e.cause===5?7:e.cause;throw e}let bv=b&mask(n*8),val;if(fn===0)val=old+bv;else if(fn===1)val=bv;else if(fn===4)val=old^bv;else if(fn===8)val=old|bv;else if(fn===12)val=old&bv;else if(fn===16)val=sext(old,n*8)<sext(bv,n*8)?old:bv;else if(fn===20)val=sext(old,n*8)>sext(bv,n*8)?old:bv;else if(fn===24)val=old<bv?old:bv;else if(fn===28)val=old>bv?old:bv;else bad();this.access(a,n,'w',val);v=old}if(n===4&&fn!==3)v=W(v)
    }
    else if(op===0x0f){if(f3!==0&&f3!==1)bad()}
    else if(op===0x73){
      if(f3){let cn=ins>>>20,imm=f3>=5,src=imm?BigInt(rs1):a,kind=f3&3;if(!kind)bad();let old=kind===1&&rd===0?0n:this.csrRead(cn);if(kind===1)this.csrWrite(cn,src);else if(rs1!==0)this.csrWrite(cn,kind===2?old|src:old&~src);v=old}
      else if(ins===0x00000073)throw new Fault(this.mode===0?8:this.mode===1?9:11,0n)
      else if(ins===0x00100073)throw new Fault(3,this.pc)
      else if(ins===0x30200073){if(this.mode!==3)bad();let ms=this.csr.get(0x300),to=Number(ms>>11n&3n);if(to===2)bad();this.csr.set(0x300,(ms&~(bit(3)|bit(7)|(3n<<11n)|(to!==3?bit(17):0n)))|((ms&bit(7))>>4n)|bit(7));this.mode=to;jump(this.csr.get(0x341))}
      else if(ins===0x10200073){let ms=this.csr.get(0x300);if(this.mode<1||this.mode===1&&(ms&bit(22)))bad();let to=(ms&bit(8))?1:0;this.csr.set(0x300,(ms&~(bit(1)|bit(5)|bit(8)|bit(17)))|((ms&bit(5))>>4n)|bit(5));this.mode=to;jump(this.csr.get(0x141))}
      else if(ins===0x10500073){if(this.mode<1||this.mode<3&&(this.csr.get(0x300)&bit(21)))bad();this.wfi=true}
      else if((ins&0xfe007fff)===0x12000073){if(this.mode<1||this.mode===1&&(this.csr.get(0x300)&bit(20)))bad()}
      else bad()
    }else bad()
    if(v!==null&&rd)this.x[rd]=U(v);this.pc=next;this.x[0]=0n
  }
  step(){
    if(this.tx)throw Error('cannot step inside open epoch');this.cycles=U(this.cycles+1n);this.time=U(this.time+this.tick);this.begin();let at=this.pc,mode=this.mode;this.insn=null;this.event=null
    try{this.service();if(!this.interrupt()&&!this.wfi){this.insn=Number(this.access(this.pc,4,'x'));if((this.insn&3)!==3)throw new Fault(2,this.insn);this.execute(this.insn);this.instret=U(this.instret+1n)}}
    catch(e){this.abort();if(!(e instanceof Fault))throw e;this.begin();this.trap(e.cause,e.value)}
    let receipt=this.commit();this.last={...receipt,at,from:mode,insn:this.insn,trap:this.event};return this.last
  }
  run(limit=100000,{until}={}){if(!Number.isSafeInteger(limit)||limit<0)throw Error('bad step limit');let n=0;for(;n<limit;n++){if(until?.(this))break;this.step()}return {steps:n,pc:this.pc,epoch:this.epoch,output:this.output,last:this.last}}
  loadElf(data,{entry=true}={}){
    let b=data instanceof Uint8Array?data:new Uint8Array(data),d=new DataView(b.buffer,b.byteOffset,b.byteLength)
    if(b.length<64||b[0]!==127||b[1]!==69||b[2]!==76||b[3]!==70||b[4]!==2||b[5]!==1||d.getUint16(18,true)!==243)throw Error('expected little-endian ELF64 RISC-V')
    let at=d.getBigUint64(32,true),size=d.getUint16(54,true),num=d.getUint16(56,true),segments=[];if(size<56||at+BigInt(size*num)>BigInt(b.length))throw Error('bad ELF headers')
    for(let i=0;i<num;i++){let p=Number(at)+i*size;if(d.getUint32(p,true)!==1)continue;let off=d.getBigUint64(p+8,true),va=d.getBigUint64(p+16,true),pa=d.getBigUint64(p+24,true)||va,fs=d.getBigUint64(p+32,true),ms=d.getBigUint64(p+40,true);if(fs>ms||off+fs>BigInt(b.length)||ms>BigInt(this.ram.size)||!this.range(pa,Number(ms)))throw Error('bad ELF segment');segments.push({address:pa,virtual:va,size:Number(ms),filesz:Number(fs),flags:d.getUint32(p+4,true),offset:Number(off)})}
    for(const z of segments){this.poke(z.address,b.subarray(z.offset,z.offset+z.filesz));for(let i=z.filesz;i<z.size;i++)this.ram.write(Number(z.address-BASE)+i,1,0n,this.tx?.ram)}
    let ep=d.getBigUint64(24,true);if(!segments.length)throw Error('ELF has no loadable segments');if(entry){if(!segments.some(z=>(z.flags&1)&&ep>=z.address&&ep<z.address+BigInt(z.size)))throw Error('ELF entry is not executable RAM');this.pc=ep;this.mode=3}return {entry:ep,segments}
  }
  snapshot(){if(this.tx)throw Error('snapshot requires committed epoch');return {version:1,ramSize:this.ram.size,diskSize:this.disk.size,x:this.x.map(String),pc:String(this.pc),mode:this.mode,csr:[...this.csr].map(([k,v])=>[k,String(v)]),time:String(this.time),cycles:String(this.cycles),instret:String(this.instret),tick:String(this.tick),epoch:this.epoch,res:this.res&&{a:String(this.res.a),n:this.res.n},wfi:this.wfi,dev:JSON.parse(JSON.stringify(this.dev,(_,v)=>typeof v==='bigint'?{$n:String(v)}:v)),ram:this.ram.save(),disk:this.disk.save()}}
  restore(s){if(this.tx||s.version!==1||s.ramSize!==this.ram.size||s.diskSize!==this.disk.size)throw Error('incompatible snapshot');this.x=s.x.map(BigInt);this.pc=BigInt(s.pc);this.mode=s.mode;this.csr=new Map(s.csr.map(([k,v])=>[k,BigInt(v)]));for(const k of ['time','cycles','instret','tick'])this[k]=BigInt(s[k]);this.epoch=s.epoch;this.res=s.res&&{a:BigInt(s.res.a),n:s.res.n};this.wfi=s.wfi;this.dev=JSON.parse(JSON.stringify(s.dev),(_,v)=>v&&typeof v==='object'&&'$n'in v?BigInt(v.$n):v);this.ram.load(s.ram);this.disk.load(s.disk);this.x[0]=0n;return this}
}

export function tests(){
  let count=0,eq=(a,b)=>{assert.deepEqual(a,b);count++},ok=x=>{assert(x);count++},m=new RV({ram:16<<20,disk:1<<20}),put=(m,ins)=>{m.write(m.pc,4,BigInt(ins>>>0));return m.step()},r=(op,rd,f3,a,b,f7=0)=>(f7<<25)|(b<<20)|(a<<15)|(f3<<12)|(rd<<7)|op,i=(op,rd,f3,a,imm)=>((imm&4095)<<20)|(a<<15)|(f3<<12)|(rd<<7)|op
  put(m,i(0x13,1,0,0,-1));eq(m.x[1],mask(64));put(m,i(0x13,2,0,0,3));put(m,r(0x33,3,0,1,2,1));eq(m.x[3],U(-3n));put(m,r(0x33,3,6,1,2,1));eq(m.x[3],mask(64));put(m,r(0x33,3,4,2,0,1));eq(m.x[3],mask(64));m.x[1]=0x8000000000000000n;m.x[2]=mask(64);put(m,r(0x33,3,4,1,2,1));eq(m.x[3],m.x[1]);put(m,r(0x33,3,6,1,2,1));eq(m.x[3],0n)
  m.x[1]=0xffffffffffffffffn;m.x[2]=2n;put(m,r(0x33,3,3,1,2,1));eq(m.x[3],1n);put(m,r(0x33,3,2,1,2,1));eq(m.x[3],mask(64));put(m,r(0x3b,3,0,1,2));eq(m.x[3],1n);m.x[1]=0x80000000n;put(m,i(0x1b,3,5,1,0x401));eq(m.x[3],0xffffffffc0000000n)
  let old=m.read(BASE+0x1000n,8);m.begin();m.write(BASE+0x1000n,8,0x123456789abcdef0n);eq(m.read(BASE+0x1000n,8),0x123456789abcdef0n);m.abort();eq(m.read(BASE+0x1000n,8),old);m.begin();m.write(BASE+0x1000n,8,9n);let c=m.commit();eq(c.ram.length,1);eq(m.read(BASE+0x1000n,8),9n)
  m.x[1]=BASE+0x1000n;put(m,r(0x2f,3,3,1,0,8));eq(m.x[3],9n);m.x[2]=19n;put(m,r(0x2f,3,3,1,2,12));eq(m.x[3],0n);eq(m.read(m.x[1],8),19n);put(m,r(0x2f,3,3,1,2,12));eq(m.x[3],1n);put(m,r(0x2f,3,3,1,2,0));eq(m.x[3],19n);eq(m.read(m.x[1],8),38n)
  let t=new RV({ram:16<<20,disk:1<<20});t.csrWrite(0x305,BASE+0x100n);put(t,0x00000073);eq(t.csrRead(0x342),11n);eq(t.pc,BASE+0x100n);eq(t.instret,0n);eq(t.csrRead(0x341),BASE);t.csrWrite(0x341,BASE+0x200n);t.csrWrite(0x300,1n<<11n);put(t,0x30200073);eq(t.mode,1);eq(t.pc,BASE+0x200n)
  t.csrWrite(0x3b0,0x3fffffffffffffn,false);t.csrWrite(0x3a0,15n,false);t.csrWrite(0x302,1n<<8n,false);t.csrWrite(0x105,BASE+0x300n,false);t.mode=0;t.pc=BASE+0x200n;put(t,0x00000073);eq(t.mode,1);eq(t.csrRead(0x142),8n);eq(t.csrRead(0x141),BASE+0x200n)
  t.csrWrite(0x30a,bit(63)|bit(61),false);t.csrWrite(0x306,2n,false);t.csrWrite(0x303,bit(5),false);t.csrWrite(0x304,bit(5),false);t.csrWrite(0x300,bit(1),false);t.csrWrite(0x14d,t.time+2n,false);put(t,0x10500073);ok(t.wfi);let tr=t.step();eq(tr.trap.cause,5);eq(tr.trap.irq,true);eq(t.wfi,false)
  let v=new RV({ram:16<<20,disk:1<<20});v.csrWrite(0x3b0,0x3fffffffffffffn);v.csrWrite(0x3a0,15n);v.csrWrite(0x30a,bit(61));let root=BASE+0x1000n,l1=BASE+0x2000n,l0=BASE+0x3000n,page=BASE+0x4000n;v.write(root,8,(l1>>12n)<<10n|1n);v.write(l1,8,(l0>>12n)<<10n|1n);v.write(l0+8n,8,(page>>12n)<<10n|31n);v.csrWrite(0x180,(8n<<60n)|(root>>12n));v.mode=0;v.access(0x1000n,8,'w',0xabcdef1234567890n);eq(v.access(0x1000n,8,'r'),0xabcdef1234567890n);eq(v.read(l0+8n,8)&192n,192n);assert.throws(()=>v.access(0x2000n,8,'r'),e=>e.cause===13);count++;v.mode=1;assert.throws(()=>v.access(0x1000n,4,'x'),e=>e.cause===12);count++;v.csrWrite(0x300,bit(18),false);eq(v.access(0x1000n,8,'r'),0xabcdef1234567890n)
  v.mode=0;v.res=null;v.write(l0+8n,8,(page>>12n)<<10n|95n);v.x[1]=0x1000n;v.x[2]=17n;v.begin();v.execute(r(0x2f,3,3,1,2,12));let failedsc=v.commit();eq(v.x[3],1n);eq(v.read(l0+8n,8)&128n,0n);eq(failedsc.stores.length,0);v.res={a:page,n:8};v.begin();v.execute(r(0x2f,3,3,1,2,12));v.commit();eq(v.x[3],0n);eq(v.read(l0+8n,8)&128n,128n);eq(v.read(page,8),17n)
  let p=new RV({ram:16<<20,disk:1<<20});p.write(0x10000001n,1,1n);p.write(0xc000028n,4,3n);p.write(0xc002080n,4,1024n);p.input('A');eq(p.claim(1,false),10);eq(p.read(0xc201004n,4),10n);eq(p.claim(1,false),0);eq(p.read(0x10000000n,1),65n);p.write(0xc201004n,4,10n);eq(p.claim(1,false),0);p.write(0x10000000n,1,66n);eq(p.output,'B')
  let z=p.dev.virt;Object.assign(z,{desc:BASE+0x1000n,avail:BASE+0x2000n,used:BASE+0x3000n,num:8,ready:1,status:4,notify:true});let hdr=BASE+0x4000n,data=BASE+0x5000n,status=BASE+0x6000n,desc=(j,a,n,f,next)=>{let q=z.desc+BigInt(j*16);p.write(q,8,a);p.write(q+8n,4,BigInt(n));p.write(q+12n,2,BigInt(f));p.write(q+14n,2,BigInt(next))};desc(0,hdr,16,1,1);desc(1,data,512,3,2);desc(2,status,1,2,0);p.write(hdr,4,0n);p.write(hdr+8n,8,0n);p.write(z.avail+2n,2,1n);p.disk.write(0,4,0x12345678n);p.begin();p.service();eq(p.read(data,4),0x12345678n);eq(p.read(status,1),0n);eq(p.read(z.used+2n,2),1n);eq(z.irq,1);p.abort();eq(p.read(data,4),0n);eq(p.dev.virt.last,0);p.begin();p.service();p.commit();eq(p.read(data,4),0x12345678n)
  let snap=p.snapshot(),copy=new RV({ram:16<<20,disk:1<<20}).restore(JSON.parse(JSON.stringify(snap)));eq(copy.snapshot(),snap);copy.begin();copy.write(BASE+7n,1,255n);copy.abort();eq(copy.snapshot(),snap)
  let e=new Uint8Array(128),ed=new DataView(e.buffer);e.set([127,69,76,70,2,1,1]);ed.setUint16(18,243,true);ed.setBigUint64(24,BASE,true);ed.setBigUint64(32,64n,true);ed.setUint16(54,56,true);ed.setUint16(56,1,true);ed.setUint32(64,1,true);ed.setUint32(68,5,true);ed.setBigUint64(72,120n,true);ed.setBigUint64(80,BASE,true);ed.setBigUint64(88,BASE,true);ed.setBigUint64(96,8n,true);ed.setBigUint64(104,16n,true);ed.setUint32(120,i(0x13,10,0,0,42),true);let lm=new RV({ram:16<<20,disk:1<<20});eq(lm.loadElf(e).segments.length,1);lm.step();eq(lm.x[10],42n);eq(lm.read(BASE+8n,8),0n)
  return count
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]&&process.argv[2]==='test')console.log(`ok ${tests()} reference RV64 assertions`)
