import fs from "node:fs/promises"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const rq=createRequire(import.meta.url)
let wf
for(const x of [typeof process!=="undefined"?process.env.WABT:null,"wabt","../ref/wasm-node/node_modules/wabt"].filter(Boolean)){try{wf=rq(x);break}catch{}}
if(!wf)throw new Error("install wabt: npm i wabt")
const wabt=await wf()

function n(x){return Number(x)}
function clean(x){return x.replace(/;;.*/,"").replace(/\(;(.*?)\)/g,"").trim()}

export function wat(t){
  const ty=[],fn=[],ex={},gl=[],tab=[]
  for(const raw of t.split(/\r?\n/)){
    let x=clean(raw)
    let m=x.match(/^\(type\s+\(func(.*?)\)\)$/)
    if(m){ty.push({p:[...(m[1].matchAll(/\(param\s+([^)]*)\)/g))].flatMap(z=>z[1].trim().split(/\s+/).filter(Boolean)),r:[...(m[1].matchAll(/\(result\s+([^)]*)\)/g))].flatMap(z=>z[1].trim().split(/\s+/).filter(Boolean))});continue}
    m=x.match(/^\(global\s+(?:\(mut\s+(\w+)\)|(\w+))\s+\((\w+\.const)\s+([^)]*)\)\)$/)
    if(m){gl.push({t:m[1]||m[2],v:n(m[4]),mut:!!m[1]});continue}
    m=x.match(/^\(export\s+"([^"]+)"\s+\(func\s+(\d+)\)\)$/)
    if(m){ex[m[1]]=n(m[2]);continue}
    m=x.match(/^\(elem\s+\(i32\.const\s+(\d+)\)\s+func\s+(.*)\)$/)
    if(m){let at=n(m[1]);for(const q of m[2].trim().split(/\s+/))tab[at++]=n(q);continue}
  }
  const ls=t.split(/\r?\n/)
  for(let i=0;i<ls.length;i++){
    let x=clean(ls[i]),m=x.match(/^\(func\s+\(type\s+(\d+)\)/)
    if(!m)continue
    const f={t:n(m[1]),l:[],z:[]};let dep=(x.match(/\(/g)||[]).length-(x.match(/\)/g)||[]).length
    if(dep===0){f.z.push("return");fn.push(f);continue}
    for(i++;i<ls.length;i++){
      x=clean(ls[i])
      if(x.startsWith("(local ")){f.l.push(...x.slice(7,-1).trim().split(/\s+/));continue}
      dep+=(x.match(/\(/g)||[]).length-(x.match(/\)/g)||[]).length
      let done=dep===0
      if(done)x=x.slice(0,-1).trim()
      if(x)f.z.push(x)
      if(done)break
    }
    f.z.push("return")
    const st=[]
    for(let j=0;j<f.z.length;j++){
      let [o]=f.z[j].split(/\s+/)
      if(o==="block"||o==="loop"||o==="if")st.push(j)
      else if(o==="else"){
        let k=st[st.length-1];f.z[k]+=" else="+(j+1);st.push(j)
      }else if(o==="end"){
        let k=st.pop()
        if(f.z[k].startsWith("else")){f.z[k]+=" end="+(j+1);k=st.pop()}
        f.z[k]+=" end="+(j+1)
      }
    }
    if(st.length)throw new Error("blocks "+fn.length+" "+st)
    fn.push(f)
  }
  return {ty,fn,ex,gl,tab}
}

function sx(x,b){let m=2**b;return ((x%m)+m)%m>=m/2?((x%m)+m)%m-m:((x%m)+m)%m}
function u32(x){return x>>>0}
function i32(x){return x|0}
function tz(x){return x<0?Math.ceil(x):Math.floor(x)}
function ar(s,c=1){return c?s.v.splice(-c):[]}

export class W{
  constructor(m,mem){this.m=m;this.mem=new Uint8Array(mem);this.g=m.gl.map(x=>x.v);this.v=[];this.cs=[];this.f=null;this.fb=0;this.pc=0;this.ctl=[];this.tick=0;this.done=0}
  call(k,args=[]){if(this.f!==null)this.cs.push({f:this.f,pc:this.pc,l:this.l,ctl:this.ctl,fb:this.fb});this.fb=this.v.length;let f=this.m.fn[k],q=this.m.ty[f.t];this.f=k;this.pc=0;this.l=[...args,...f.l.map(()=>0)];this.ctl=[];this.done=0}
  ret(){let q=this.m.ty[this.m.fn[this.f].t],r=q.r.length?this.v.pop():undefined,c=this.cs.pop();this.v.length=this.fb;if(!c){if(q.r.length)this.v.push(r);this.done=1;this.f=null;return}this.f=c.f;this.pc=c.pc;this.l=c.l;this.ctl=c.ctl;this.fb=c.fb;if(q.r.length)this.v.push(r)}
  grow(p){let old=this.mem.length/65536,b=new Uint8Array(this.mem.length+p*65536);b.set(this.mem);this.mem=b;return old}
  step(){
    if(this.done)return
    let z=this.m.fn[this.f].z[this.pc++],a=z.split(/\s+/),o=a[0],x,y,d=new DataView(this.mem.buffer)
    this.tick++
    if(o==="i32.const"||o==="i64.const"||o==="f64.const")this.v.push(n(a[1]))
    else if(o==="local.get")this.v.push(this.l[n(a[1])])
    else if(o==="local.set")this.l[n(a[1])]=this.v.pop()
    else if(o==="local.tee")this.l[n(a[1])]=this.v.at(-1)
    else if(o==="global.get")this.v.push(this.g[n(a[1])])
    else if(o==="global.set")this.g[n(a[1])]=this.v.pop()
    else if(o==="drop")this.v.pop()
    else if(o==="select"){let c=this.v.pop(),b=this.v.pop(),aa=this.v.pop();this.v.push(c?aa:b)}
    else if(o==="call"){let k=n(a[1]),q=this.m.ty[this.m.fn[k].t];this.call(k,ar(this,q.p.length))}
    else if(o==="call_indirect"){let ti=n(a.find(x=>/^\d+$/.test(x))||0),k=this.m.tab[this.v.pop()],q=this.m.ty[ti];if(k==null||this.m.fn[k].t!==ti)throw new Error("bad indirect "+k);this.call(k,ar(this,q.p.length))}
    else if(o==="return")this.ret()
    else if(o==="block"||o==="loop"){let e=n((z.match(/end=(\d+)/)||[])[1]);this.ctl.push({o,at:this.pc,base:this.v.length,r:/\(result /.test(z)?1:0,end:e})}
    else if(o==="if"){let c=this.v.pop(),e=n((z.match(/end=(\d+)/)||[])[1]),el=n((z.match(/else=(\d+)/)||[])[1]);this.ctl.push({o,at:this.pc,base:this.v.length,r:/\(result /.test(z)?1:0,end:e});if(!c){if(el)this.pc=el;else{this.ctl.pop();this.pc=e}}}
    else if(o==="else"){this.ctl.pop();this.pc=n((z.match(/end=(\d+)/)||[])[1])}
    else if(o==="end")this.ctl.pop()
    else if(o==="br"||o==="br_if"||o==="br_table"){
      let go=o==="br"?1:o==="br_if"?this.v.pop():1,dep
      if(o==="br_table"){let q=a.slice(1).filter(x=>/^\d+$/.test(x)).map(n),ix=u32(this.v.pop());dep=q[Math.min(ix,q.length-1)]}
      else dep=n(a[1])
      if(go){let k=this.ctl.length-1-dep,c=this.ctl[k],rv=c.r?this.v.pop():0;this.v.length=c.base;if(c.r)this.v.push(rv);if(c.o==="loop"){this.ctl.length=k+1;this.pc=c.at}else{this.ctl.length=k;this.pc=c.end}}
    }
    else if(o.startsWith("i32.load")||o==="i64.load"){
      let off=n((z.match(/offset=(\d+)/)||[])[1]||0),p=u32(this.v.pop()+off)
      if(o==="i32.load")x=d.getInt32(p,true);else if(o==="i32.load8_u")x=d.getUint8(p);else if(o==="i32.load8_s")x=d.getInt8(p);else if(o==="i32.load16_u")x=d.getUint16(p,true);else if(o==="i32.load16_s")x=d.getInt16(p,true);else x=Number(d.getBigInt64(p,true));this.v.push(x)
    }
    else if(o.startsWith("i32.store")||o==="i64.store"){
      let off=n((z.match(/offset=(\d+)/)||[])[1]||0);x=this.v.pop();let p=u32(this.v.pop()+off)
      if(p>=this.mem.length)throw new Error("mem "+p+"/"+this.mem.length+" f="+this.f+" pc="+(this.pc-1)+" "+z+" v="+this.v.slice(-8))
      if(o==="i32.store")d.setInt32(p,i32(x),true);else if(o==="i32.store8")d.setUint8(p,x);else if(o==="i32.store16")d.setUint16(p,x,true);else d.setBigInt64(p,BigInt(tz(x)),true)
    }
    else if(o==="memory.copy"){let q=this.v.pop(),s=this.v.pop(),p=this.v.pop();this.mem.copyWithin(p,s,s+q)}
    else if(o==="memory.fill"){let q=this.v.pop(),b=this.v.pop(),p=this.v.pop();this.mem.fill(b,p,p+q)}
    else if(o==="memory.grow")this.v.push(this.grow(this.v.pop()))
    else if(o==="i32.eqz")this.v.push(this.v.pop()===0?1:0)
    else if(o==="i32.extend8_s")this.v.push(sx(this.v.pop(),8))
    else if(o==="i32.extend16_s")this.v.push(sx(this.v.pop(),16))
    else if(o==="i32.trunc_sat_f64_s")this.v.push(i32(Math.max(-2147483648,Math.min(2147483647,tz(this.v.pop())))))
    else if(o==="i32.trunc_sat_f64_u")this.v.push(u32(Math.max(0,Math.min(4294967295,tz(this.v.pop())))))
    else if(o==="i32.wrap_i64")this.v.push(i32(this.v.pop()))
    else if(o==="i64.extend_i32_u")this.v.push(u32(this.v.pop()))
    else if(o==="i64.extend_i32_s"||o==="f64.convert_i32_s")this.v.push(i32(this.v.pop()))
    else {
      ;[x,y]=ar(this,2)
      if(o==="i32.add")this.v.push(i32(x+y));else if(o==="i32.sub")this.v.push(i32(x-y));else if(o==="i32.mul")this.v.push(Math.imul(x,y));
      else if(o==="i32.div_s")this.v.push(i32(tz(i32(x)/i32(y))));else if(o==="i32.div_u")this.v.push(u32(tz(u32(x)/u32(y))));else if(o==="i32.rem_s")this.v.push(i32(x)%i32(y));else if(o==="i32.rem_u")this.v.push(u32(x)%u32(y));
      else if(o==="i32.and")this.v.push(x&y);else if(o==="i32.or")this.v.push(x|y);else if(o==="i32.xor")this.v.push(x^y);else if(o==="i32.shl")this.v.push(i32(x<<y));else if(o==="i32.shr_s")this.v.push(x>>y);else if(o==="i32.shr_u")this.v.push(x>>>y);
      else if(o==="i32.eq")this.v.push(x===y?1:0);else if(o==="i32.ne")this.v.push(x!==y?1:0);else if(o==="i32.lt_s")this.v.push(i32(x)<i32(y)?1:0);else if(o==="i32.lt_u")this.v.push(u32(x)<u32(y)?1:0);else if(o==="i32.gt_s")this.v.push(i32(x)>i32(y)?1:0);else if(o==="i32.gt_u")this.v.push(u32(x)>u32(y)?1:0);else if(o==="i32.le_s")this.v.push(i32(x)<=i32(y)?1:0);else if(o==="i32.le_u")this.v.push(u32(x)<=u32(y)?1:0);else if(o==="i32.ge_s")this.v.push(i32(x)>=i32(y)?1:0);else if(o==="i32.ge_u")this.v.push(u32(x)>=u32(y)?1:0);
      else if(o==="i64.shl")this.v.push(x*2**y);else if(o==="i64.shr_u")this.v.push(Math.floor(x/2**y));else if(o==="i64.mul")this.v.push(x*y);else if(o==="i64.div_u")this.v.push(Math.floor(x/y));else if(o==="f64.div")this.v.push(x/y);else if(o==="f64.mul")this.v.push(x*y);else if(o==="f64.ge")this.v.push(x>=y?1:0);else if(o==="f64.lt")this.v.push(x<y?1:0);else throw new Error("op "+o+" f="+this.f+" pc="+(this.pc-1)+" z="+z)
    }
  }
  run(k,args=[],lim=1e9){this.call(k,args);while(!this.done&&this.tick<lim)this.step();return this.v.at(-1)}
}

export async function load(wasm,wad){
  let b=await fs.readFile(wasm),w=await fs.readFile(wad),q=await WebAssembly.instantiate(b),e=q.instance.exports,p=e.wasmdoom_wad_alloc(w.length)
  new Uint8Array(e.memory.buffer,p,w.length).set(w)
  let m=wabt.readWasm(b,{}),t=m.toText({foldExprs:false,inlineExport:false}),mod=wat(t)
  return {mod,mem:new Uint8Array(e.memory.buffer).slice(),wad:p}
}

export function flat(m){
  const at=[],z=[]
  let p=0
  for(const f of m.fn){at.push(p);p+=f.z.length}
  for(let k=0;k<m.fn.length;k++){
    const f=m.fn[k]
    for(let j=0;j<f.z.length;j++){
      const raw=f.z[j],a=raw.split(/\s+/),o=a[0]
      let x=0,y=0,q=""
      if(o==="call"){y=n(a[1]);x=at[y]}
      else if(o==="call_indirect")x=n(a.find(v=>/^\d+$/.test(v))||0)
      else if(o==="block"||o==="loop"||o==="if"){
        x=at[k]+n((raw.match(/end=(\d+)/)||[])[1]||0)
        const el=(raw.match(/else=(\d+)/)||[])[1];y=el==null?0:at[k]+n(el)
        q=/\(result /.test(raw)?"1":"0"
      }else if(o==="else")x=at[k]+n((raw.match(/end=(\d+)/)||[])[1]||0)
      else if(o==="br"||o==="br_if")x=n(a[1])
      else if(o==="br_table")q=a.slice(1).filter(v=>/^\d+$/.test(v)).join(",")
      else if(/\.const$/.test(o)||/^(local|global)\.(get|set|tee)$/.test(o))x=n(a[1])
      else if(/^i(32|64)\.(load|store)/.test(o))x=n((raw.match(/offset=(\d+)/)||[])[1]||0)
      z.push([z.length,o,x,y,q,k,j,raw])
    }
  }
  const fn=m.fn.map((f,k)=>[k,f.t,at[k],m.ty[f.t].p.length,m.ty[f.t].r.length,f.l.length,f.l.length+m.ty[f.t].p.length])
  return {z,fn,ty:m.ty.map((t,k)=>[k,t.p.length,t.r.length]),tab:Array.from(m.tab.entries()).filter(v=>v[1]!=null).map(([k,v])=>[k,v,at[v]??-1]),at}
}

export async function snap(wasm,wad,ticks=5){
  const b=await fs.readFile(wasm),d=await fs.readFile(wad),q=await WebAssembly.instantiate(b),e=q.instance.exports
  const p=e.wasmdoom_wad_alloc(d.length);new Uint8Array(e.memory.buffer,p,d.length).set(d);e.wasmdoom_init()
  for(let i=0;i<ticks;i++)e.wasmdoom_tick()
  return {mem:new Uint8Array(e.memory.buffer).slice(),fb:e.wasmdoom_get_framebuffer(),pal:e.wasmdoom_get_palette(),ticks,wad:p}
}

export function pages(mem,size=2048){
  const z=[]
  for(let p=0;p<mem.length;p+=size){
    const b=mem.subarray(p,Math.min(mem.length,p+size));let on=0
    for(const x of b)if(x){on=1;break}
    if(on)z.push([p/size,String.fromCharCode(...Array.from(b,x=>x+256))])
  }
  return z
}

function ss(base,...z){
  let q=base
  for(let i=0;i<z.length;i+=2)q=`_ss(${q},${z[i]},${z[i+1]})`
  return q
}

export function formula(batch=256){
  const one=(v)=>ss("_st",4,"_pc+1",5,`_push(${v},_vs)`)
  const pop=(v,n=1)=>ss("_st",4,"_pc+1",5,`_push(${v},_cut(_vs,${n}))`)
  const bin=(v)=>pop(v,2)
  const cmp=(v)=>bin(`--(${v})`)
  const cases=[]
  const c=(o,x)=>cases.push(`"${o}",${x}`)
  c("i32.const",one("_a"));c("i64.const",one("_a"));c("f64.const",one("_a"))
  c("local.get",one("_get(_ls,_a+1)"))
  c("local.set",ss("_st",4,"_pc+1",5,"_cut(_vs,1)",6,"_sl(_ls,_a,_y)"))
  c("local.tee",ss("_st",4,"_pc+1",6,"_sl(_ls,_a,_y)"))
  c("global.get",one("_g"));c("global.set",ss("_st",4,"_pc+1",5,"_cut(_vs,1)",25,"_y"))
  c("drop",ss("_st",4,"_pc+1",5,"_cut(_vs,1)"))
  c("select",pop("IF(_y<>0,_w,_x)",3))
  c("call","_calld")
  c("call_indirect","_calli")
  c("return","_ret")
  c("block","_blk")
  c("loop","_lop")
  c("if","_iff")
  c("else",ss("_st",4,"_a",7,"_skip(_ct,1,\"~\")"))
  c("end",ss("_st",4,"_pc+1",7,"_skip(_ct,1,\"~\")"))
  c("br","_branch")
  c("br_if","_branch")
  c("br_table","_branch")
  c("i32.load",pop("_i32(_ld(_x+_a,4))"))
  c("i32.load8_u",pop("_ld(_x+_a,1)"));c("i32.load8_s",pop("_sx(_ld(_x+_a,1),8)"))
  c("i32.load16_u",pop("_ld(_x+_a,2)"));c("i32.load16_s",pop("_sx(_ld(_x+_a,2),16)"))
  c("i64.load",pop("IF(_ld(_x+_a,8)>=2^63,_ld(_x+_a,8)-2^64,_ld(_x+_a,8))"))
  c("i32.store",ss("_st",4,"_pc+1",5,"_cut(_vs,2)",14,"_wr(_x+_a,_y,4)"))
  c("i32.store8",ss("_st",4,"_pc+1",5,"_cut(_vs,2)",14,"_wr(_x+_a,_y,1)"))
  c("i32.store16",ss("_st",4,"_pc+1",5,"_cut(_vs,2)",14,"_wr(_x+_a,_y,2)"))
  c("i64.store",ss("_st",4,"_pc+1",5,"_cut(_vs,2)",14,"_wr(_x+_a,_y,8)"))
  c("memory.copy","_mcp");c("memory.fill","_mfl")
  c("memory.grow",pop("627"))
  c("i32.eqz",pop("--(_y=0)"))
  c("i32.extend8_s",pop("_sx(_y,8)"));c("i32.extend16_s",pop("_sx(_y,16)"))
  c("i32.trunc_sat_f64_s",pop("_i32(MAX(-2147483648,MIN(2147483647,TRUNC(_y))))"))
  c("i32.trunc_sat_f64_u",pop("_u(MAX(0,MIN(4294967295,TRUNC(_y))))"))
  c("i32.wrap_i64",pop("_i32(_y)"));c("i64.extend_i32_u",pop("_u(_y)"))
  c("i64.extend_i32_s",pop("_i32(_y)"));c("f64.convert_i32_s",pop("_i32(_y)"))
  c("i32.add",bin("_i32(_x+_y)"));c("i32.sub",bin("_i32(_x-_y)"));c("i32.mul",bin("_i32(_mul(_x,_y))"))
  c("i32.div_s",bin("_i32(TRUNC(_i32(_x)/_i32(_y)))"));c("i32.div_u",bin("_u(TRUNC(_u(_x)/_u(_y)))"))
  c("i32.rem_s",bin("MOD(_i32(_x),_i32(_y))"));c("i32.rem_u",bin("MOD(_u(_x),_u(_y))"))
  c("i32.and",bin("_i32(BITAND(_u(_x),_u(_y)))"));c("i32.or",bin("_i32(BITOR(_u(_x),_u(_y)))"));c("i32.xor",bin("_i32(BITXOR(_u(_x),_u(_y)))"))
  c("i32.shl",bin("_i32(MOD(_u(_x)*2^MOD(_y,32),4294967296))"));c("i32.shr_s",bin("FLOOR(_i32(_x)/2^MOD(_y,32))"));c("i32.shr_u",bin("QUOTIENT(_u(_x),2^MOD(_y,32))"))
  c("i32.eq",cmp("_x=_y"));c("i32.ne",cmp("_x<>_y"));c("i32.lt_s",cmp("_i32(_x)<_i32(_y)"));c("i32.lt_u",cmp("_u(_x)<_u(_y)"))
  c("i32.gt_s",cmp("_i32(_x)>_i32(_y)"));c("i32.gt_u",cmp("_u(_x)>_u(_y)"));c("i32.le_s",cmp("_i32(_x)<=_i32(_y)"));c("i32.le_u",cmp("_u(_x)<=_u(_y)"));c("i32.ge_s",cmp("_i32(_x)>=_i32(_y)"));c("i32.ge_u",cmp("_u(_x)>=_u(_y)"))
  c("i64.shl",bin("_x*2^_y"));c("i64.shr_u",bin("FLOOR(_x/2^_y)"));c("i64.mul",bin("_x*_y"));c("i64.div_u",bin("FLOOR(_x/_y)"))
  c("f64.div",bin("_x/_y"));c("f64.mul",bin("_x*_y"));c("f64.ge",cmp("_x>=_y"));c("f64.lt",cmp("_x<_y"))
  c("unreachable",ss("_st",2,"0",17,'"unreachable f="&_fn&" pc="&_pc'))
  let sw="_bad"
  for(let i=cases.length;i>0;i-=40)sw=`SWITCH(_op,${cases.slice(Math.max(0,i-40),i).join(",")},${sw})`
  let f=`=LET(
_old,B2,_run,N('DOOM'!$A$3)<>0,_pulse,N('DOOM'!$G$3),_key,SWITCH('DOOM'!$M$3,"ENTER",13,"ESC",27,"UP",173,"DOWN",175,"LEFT",172,"RIGHT",174,"CTRL",157,"SPACE",32,"SHIFT",182,"ALT",184,"TAB",9,0),
_sp,LAMBDA(_s,_i,IFERROR(INDEX(SPLIT(_s,"|",FALSE,FALSE),1,_i),"")),
_ini,TEXTJOIN("|",FALSE,0,0,0,0,"","","",0,"","","","","","",0,0,"","",0,0,0,0,0,0,1048576),
_start,IF(OR(_old="",_old=0),_ini,_old),
_bo,_sp(_start,14),
_ss,LAMBDA(_s,_i,_v,SUBSTITUTE(REGEXREPLACE(_s,"^((?:[^|]*[|]){"&(_i-1)&"})[^|]*","$1"&CHAR(1)&TO_TEXT(_v)),CHAR(1),"")),
_seed,_ss(_start,14,""),
IF(NOT(_run),_ini,REDUCE(_seed,SEQUENCE(${batch}),LAMBDA(_st,_ii,LET(
_p,LAMBDA(_i,_sp(_st,_i)),_n,LAMBDA(_i,IFERROR(VALUE(_p(_i)),0)),
_tok,_n(1),_on,_n(2),_fn,_n(3),_pc,_n(4),_vs,_p(5),_ls,_p(6),_ct,_p(7),_fb,_n(8),
_cf,_p(9),_cp,_p(10),_cb,_p(11),_cl,_p(12),_cc,_p(13),_ov,_p(14),_ins,_n(15),_frs,_n(16),_fault,_p(17),_qu,_p(18),
_bk,_n(19),_bd,_n(20),_bs,_n(21),_bn,_n(22),_bv,_n(23),_dl,_n(24),_g,_n(25),
_cnt,LAMBDA(_s,IF(_s="",0,COUNTA(SPLIT(_s,",")))),
_get,LAMBDA(_s,_i,IFERROR(VALUE(REGEXEXTRACT(_s,"^(?:[^,]*,){"&(_i-1)&"}([^,]*)")),0)),
_word,LAMBDA(_s,_d,_i,IFERROR(INDEX(SPLIT(INDEX(SPLIT(_s,_d,FALSE,FALSE),1,1),",",FALSE,FALSE),1,_i),"")),
_cut,LAMBDA(_s,_k,IF(_k=0,_s,IFERROR(REGEXREPLACE(_s,"^(?:[^,]+,?){"&_k&"}",""),""))),
_skip,LAMBDA(_s,_k,_d,IF(_k=0,_s,IFERROR(REGEXREPLACE(_s,"^(?:[^"&_d&"]+"&_d&"?){"&_k&"}",""),""))),
_push,LAMBDA(_v,_s,TO_TEXT(_v)&IF(_s<>"",","&_s,"")),
_pre,LAMBDA(_v,_s,_d,_v&IF(_s<>"",_d&_s,"")),
_u,LAMBDA(_v,MOD(_v,4294967296)),_i32,LAMBDA(_v,LET(_q,_u(_v),IF(_q>=2147483648,_q-4294967296,_q))),
_sx,LAMBDA(_v,_b,LET(_q,MOD(_v,2^_b),IF(_q>=2^(_b-1),_q-2^_b,_q))),
_mul,LAMBDA(_aa,_bb,MOD(MOD(_u(_aa),65536)*MOD(_u(_bb),65536)+65536*(QUOTIENT(_u(_aa),65536)*MOD(_u(_bb),65536)+MOD(_u(_aa),65536)*QUOTIENT(_u(_bb),65536)),4294967296)),
LET(
_sl,LAMBDA(_s,_i,_v,SUBSTITUTE(REGEXREPLACE(IF(_s="","0",_s),"^((?:[^,]*,){"&_i&"})[^,]*","$1"&CHAR(1)&TO_TEXT(_v)),CHAR(1),"")),
_rd,LAMBDA(_ad,IFERROR(VALUE(REGEXEXTRACT(_ov,"(?:^|,)"&TO_TEXT(_ad)&":([0-9]+)")),IFERROR(VALUE(REGEXEXTRACT(_bo,"(?:^|,)"&TO_TEXT(_ad)&":([0-9]+)")),IFERROR(VALUE(REGEXEXTRACT(INDEX('RAM'!$B$1:$B$512,1+MOD(_ad,512)),"(?:^|,)"&TO_TEXT(_ad)&":([0-9]+)")),IFERROR(CODE(MID(VLOOKUP(QUOTIENT(_ad,2048),'IMAGE'!$A$2:$B$4000,2,FALSE),1+MOD(_ad,2048),1))-256,0))))),
_ld,LAMBDA(_ad,_sz,SUM(MAP(SEQUENCE(1,_sz,0),LAMBDA(_k,_rd(_ad+_k)*256^_k)))),
_wr,LAMBDA(_ad,_v,_sz,TEXTJOIN(",",FALSE,MAP(SEQUENCE(1,_sz,0),LAMBDA(_k,(_ad+_k)&":"&MOD(QUOTIENT(MOD(_v,256^_sz),256^_k),256))))&IF(_ov<>"",","&_ov,"")),
_ft,LAMBDA(_f,_c,IFERROR(INDEX('WASM'!$A$2:$G$704,_f+1,_c),0)),
_mk,LAMBDA(_f,_vv,LET(_np,_ft(_f,4),_nt,_ft(_f,7),IF(_nt=0,"",TEXTJOIN(",",FALSE,MAKEARRAY(1,_nt,LAMBDA(_r,_c,IF(_c<=_np,_get(_vv,_np-_c+1),0))))))),
_root,LAMBDA(_s,_f,_arg,_argc,_qq,LET(_t,_ft(_f,7),_ll,IF(_t=0,"",TEXTJOIN(",",FALSE,MAKEARRAY(1,_t,LAMBDA(_r,_c,IF(_c<=_argc,_arg,0))))),
  _ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_s,2,1),3,_f),4,_ft(_f,3)),5,""),6,_ll),7,""),8,0),9,""),10,""),11,""),12,""),13,""),18,_qq))),
_boot,IF(_key=0,_root(_st,633,0,0,""),_root(_st,639,_key,1,"633,0,0~640,"&_key&",1")),
_raw,IFERROR(INDEX('CODE'!$A$2:$A$67513,_pc+1),"unreachable;0;0;"),_rz,SPLIT(_raw,";",FALSE,FALSE),_op,IFERROR(INDEX(_rz,1,1),"unreachable"),_a,IFERROR(VALUE(INDEX(_rz,1,2)),0),_b,IFERROR(VALUE(INDEX(_rz,1,3)),0),_q,IFERROR(INDEX(_rz,1,4),""),
_y,_get(_vs,1),_x,_get(_vs,2),_w,_get(_vs,3),
_calld,LET(_nf,_b,_np,_ft(_nf,4),_vv,_cut(_vs,_np),_ns,_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_st,3,_nf),4,_a),5,_vv),6,_mk(_nf,_vs)),7,""),8,_cnt(_vv)),9,_pre(_fn,_cf,",")),10,_pre(_pc+1,_cp,",")),11,_pre(_fb,_cb,",")),
  _ss(_ss(_ns,12,_pre(IF(_ls="","_",_ls),_cl,"!")),13,_pre(IF(_ct="","_",_ct),_cc,"!"))),
_calli,LET(_ix,_y,_nf,IFERROR(VLOOKUP(_ix,'TABLE'!$A$2:$B$143,2,FALSE),-1),_np,IFERROR(INDEX('TYPE'!$B$2:$B$18,_a+1),0),_vi,_cut(_vs,1),_vv,_cut(_vi,_np),_ns,_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_st,3,_nf),4,_ft(_nf,3)),5,_vv),6,_mk(_nf,_vi)),7,""),8,_cnt(_vv)),9,_pre(_fn,_cf,",")),10,_pre(_pc+1,_cp,",")),11,_pre(_fb,_cb,",")),
  _ss(_ss(_ns,12,_pre(IF(_ls="","_",_ls),_cl,"!")),13,_pre(IF(_ct="","_",_ct),_cc,"!"))),
_ret,LET(_nr,_ft(_fn,5),_base,_cut(_vs,MAX(0,_cnt(_vs)-_fb)),_vr,IF(_nr=1,_push(_y,_base),_base),
  IF(_cf<>"",LET(_rl,IFERROR(REGEXEXTRACT(_cl,"^[^!]*"),"_"),_rc,IFERROR(REGEXEXTRACT(_cc,"^[^!]*"),"_"),_ns,_ss(_ss(_ss(_ss(_ss(_ss(_ss(_ss(_st,3,_get(_cf,1)),4,_get(_cp,1)),5,_vr),6,IF(_rl="_","",_rl)),7,IF(_rc="_","",_rc)),8,_get(_cb,1)),9,_cut(_cf,1)),10,_cut(_cp,1)),
    _ss(_ss(_ss(_ns,11,_cut(_cb,1)),12,_skip(_cl,1,"!")),13,_skip(_cc,1,"!"))),
  IF(_qu<>"",LET(_j,IFERROR(REGEXEXTRACT(_qu,"^[^~]+"),""),_nf,VALUE(INDEX(SPLIT(_j,","),1,1)),_na,VALUE(INDEX(SPLIT(_j,","),1,2)),_nc,VALUE(INDEX(SPLIT(_j,","),1,3)),_root(_st,_nf,_na,_nc,_skip(_qu,1,"~"))),
    _ss(_ss(_ss(_ss(_st,1,_pulse),2,0),5,_vr),16,_frs+1)))),
LET(
_frame,LAMBDA(_k,_at,_ba,_rr,_en,_k&","&_at&","&_ba&","&_rr&","&_en&IF(_ct<>"","~"&_ct,"")),
_blk,_ss(_ss(_st,4,_pc+1),7,_frame("B",_pc+1,_cnt(_vs),_q,_a)),
_lop,_ss(_ss(_st,4,_pc+1),7,_frame("L",_pc+1,_cnt(_vs),_q,_a)),
_iff,LET(_vb,_cut(_vs,1),_nf,_frame("I",_pc+1,_cnt(_vb),_q,_a),IF(_y<>0,_ss(_ss(_ss(_st,4,_pc+1),5,_vb),7,_nf),IF(_b<>0,_ss(_ss(_ss(_st,4,_b),5,_vb),7,_nf),_ss(_ss(_st,4,_a),5,_vb)))),
_dep,IF(_op="br_table",LET(_ix,_u(_y),_aa,SPLIT(_q,",",FALSE,FALSE),VALUE(INDEX(_aa,1,MIN(_ix+1,COUNTA(_aa))))),_a),
_go,IF(_op="br",1,_y<>0),_vb,IF(_op="br",_vs,_cut(_vs,1)),_tf,IFERROR(INDEX(SPLIT(_ct,"~",FALSE,FALSE),1,_dep+1),"B,0,0,0,0"),
_tk,INDEX(SPLIT(_tf,","),1,1),_ta,VALUE(INDEX(SPLIT(_tf,","),1,2)),_tb,VALUE(INDEX(SPLIT(_tf,","),1,3)),_tr,VALUE(INDEX(SPLIT(_tf,","),1,4)),_te,VALUE(INDEX(SPLIT(_tf,","),1,5)),
_tv,_cut(_vb,MAX(0,_cnt(_vb)-_tb)),_branch,IF(NOT(_go),_ss(_ss(_st,4,_pc+1),5,_vb),LET(_vv,IF(_tr=1,_push(_get(_vb,1),_tv),_tv),IF(_tk="L",_ss(_ss(_ss(_st,4,_ta),5,_vv),7,_skip(_ct,_dep,"~")),_ss(_ss(_ss(_st,4,_te),5,_vv),7,_skip(_ct,_dep+1,"~"))))),
_mcp,LET(_nn,_y,_sr,_x,_ds,_w,_back,AND(_ds>_sr,_ds<_sr+_nn),_ss(_ss(_ss(_ss(_ss(_ss(_ss(_st,4,_pc+1),5,_cut(_vs,3)),19,IF(_nn>0,1,0)),20,IF(_back,_ds+_nn-1,_ds)),21,IF(_back,_sr+_nn-1,_sr)),22,_nn),24,IF(_back,-1,1))),
_mfl,LET(_nn,_y,_vl,_x,_ds,_w,_ss(_ss(_ss(_ss(_ss(_ss(_ss(_st,4,_pc+1),5,_cut(_vs,3)),19,IF(_nn>0,2,0)),20,_ds),22,_nn),23,_vl),24,1)),
_bulk,LET(_byte,IF(_bk=1,_rd(_bs),_bv),_no,_wr(_bd,_byte,1),_ns,_ss(_ss(_ss(_ss(_st,14,_no),20,_bd+_dl),21,_bs+_dl),22,_bn-1),IF(_bn=1,_ss(_ns,19,0),_ns)),
_bad,_ss(_ss(_st,2,0),17,"bad op "&_op&" f="&_fn&" pc="&_pc),
IF(_fault<>"",_st,IF(AND(_on=0,_tok<>_pulse),_boot,IF(_on=0,_st,IF(_bn>0,_bulk,LET(_next,${sw},_ss(_next,15,_ins+1))))))
)))))))`.replace(/\n\s*/g,"")
  let i=f.indexOf("REDUCE(_seed"),j=i,d=0,q=0
  for(;j<f.length;j++){if(f[j]==='"')q=!q;else if(!q&&f[j]==="(")d++;else if(!q&&f[j]===")"&&!--d)break}
  let r=f.slice(i,j+1)
  return f.slice(0,i)+`IF(_sp(_seed,1)=_pulse,_seed,_ss(${r},1,_pulse))`+f.slice(j+1)
}

if(typeof process!=="undefined"&&process.argv[1]===fileURLToPath(import.meta.url)){
  let {mod,mem,wad}=await load(process.argv[2],process.argv[3]),w=new W(mod,mem)
  console.log({fn:mod.fn.length,types:mod.ty.length,globals:mod.gl.length,table:mod.tab.length,mem:mem.length,wad,init:mod.ex.wasmdoom_init})
  w.run(mod.ex.wasmdoom_init,[],2e8)
  console.log({done:w.done,tick:w.tick,mem:w.mem.length,stack:w.v.length,fb:w.run(mod.ex.wasmdoom_get_framebuffer,[],w.tick+10000),pal:w.run(mod.ex.wasmdoom_get_palette,[],w.tick+10000)})
}
