import assert from 'node:assert/strict'
import fs from 'node:fs'
import {RV} from '../../rv.mjs'
import {hex} from '../core.mjs'
import {ram,fields,pos,cp,seed} from './layout.mjs'
import {image,sha,field,tag} from './image.mjs'
import {Machine,run} from './run.mjs'
import {systemImage} from './system-image.mjs'
import {guestDisk} from '../../build.mjs'

const model=image(), cpu=new Machine(model,128), f=cpu.f
const {io}=model
const word=x=>hex(x,16)
const replace=(s,p,value)=>s.slice(0,p-1)+value+s.slice(p-1+value.length)
const set=(s,k,v)=>replace(s,pos[k],hex(v,fields[k]))

const {programs}=JSON.parse(fs.readFileSync('outputs/rv/build.json'))
assert.equal(sha((await guestDisk(programs)).finish()),model.disk)
for (const [name,expr] of Object.entries(model.names)){
  assert(expr.length<8192,name)
  assert(!/INDIRECT|WEBSERVICE|HYPERLINK|RTD\(/i.test(expr))
}
const checks=JSON.parse(fs.readFileSync(new URL('./boot.json',import.meta.url)))
for(const [cycle,expected] of Object.entries(checks)){
  cpu.step(true)
  assert.equal(cpu.cycles,+cycle)
  assert.equal(sha(cpu.state),expected.stateSha256)
  assert.equal(f.lv_stamp(cpu.state),expected.cpuAdler32)
  const changed={}
  for(const [i,page] of cpu.banks.entries()){
    if(page!==model.banks[i])changed[tag(i)]=sha(page)
  }
  assert.deepEqual(changed,expected.changedPages)
}
console.log('ok package inputs, cold reset and page handshakes')

// Integer division covers the overflow and divide-by-zero cases in both widths.
const rv=new RV()
for(const a of [0n,1n,-1n,-2147483648n,1n<<63n,0xf103000034d58113n])
for(const b of [0n,1n,-1n,3n,-19n,0x8012350912n,1n<<63n])
for(const w of [0,1])for(let fun=0;fun<8;fun++){
  if(w&&fun>0&&fun<4)continue
  rv.x[1]=BigInt.asUintN(64,a)
  rv.x[2]=BigInt.asUintN(64,b)
  rv.execute((1<<25)|(2<<20)|(1<<15)|(fun<<12)|(3<<7)|(w?59:51))
  assert.equal(f.lv_alu(word(a),word(b),fun,w,1,false),word(rv.x[3]))
}
console.log('ok RV64M products, quotients and remainders')

// Reverse replay, read-after-write, repeated writes and one delayed page.
const m=new Machine(model), g=m.f
let writes=g.lv_store('',ram+4096,8,'1122334455667788')
writes=g.lv_store(writes,ram+4098,2,word(0xabcd))
writes=g.lv_store(writes,ram+8192,4,word(99))
assert.equal(g.lv_ram(writes,ram+4096),'11223344ABCD7788')
const state=set(seed(),'time',1)+writes
m.commit(state,true)
assert.equal(g.lv_ram('',ram+4096),'11223344ABCD7788')
assert.equal(g.lv_load('',ram+8192,4),99)
assert.equal(g.lv_apply(m.banks[3],writes,'00000001',tag(3)),m.banks[3])
assert.equal(g.lv_advance(state,128,1,0,'',0,0,true),state)
assert.equal(g.lv_output(g.lv_prefix(state)+'2420!'),'$ ')
console.log('ok mixed-width stores, duplicate commits and cycle limit')

// Construct an actual frame publication via SW and test the mailbox.
let s=g.lv_prefix(seed())
const publish=g.lv_access(s,'',ram+4,0,word(io),word(1),16,35,2,0)
assert.equal(field(publish,'frame'),1)
assert(g.lv_stop(publish,1000,0))
const first=g.lv_input(g.lv_prefix(publish),0,'',1,5)
let log=g.lv_log(first)
assert.equal(g.lv_load(log,io+20,4),1)
assert.equal(g.lv_load(log,io+32,4),1)
assert.equal(g.lv_load(log,io+52,4),1)
assert.equal(g.lv_load(log,io+56,4),5)
assert.equal(g.lv_keyboard(log,-5),log)
log=g.lv_keyboard(g.lv_store(log,io+36,4,word(1)),-5)
assert.equal(g.lv_load(log,io+52,4),0)
assert.equal(g.lv_load(log,io+56,4),5)
for(let k=0;k<256;k++){
  const v=k+((255-k)<<8)+(k<<16)+0xff000000
  assert.equal(g.lv_color(v),Math.round(k/51)*37+Math.round((255-k)/51)*6)
}
const pixels=g.lv_line(ram)
const bytes=Buffer.from(model.banks[0].slice(8,8+640),'hex').swap64()
for(let i=0;i<320;i++)assert.equal(parseInt(pixels.slice(2*(i^7),2*(i^7)+2),16),bytes[i])
console.log('ok frame barrier, key press and release, scanline and palette')

// Find a real fill, then force the timer, the run limit and a modified SD
// to interrupt the shortcut. The normal path must remain available.
const fast=new Machine(model,128)
let start,bulk
while(fast.cycles<40000){
  start=fast.state
  fast.step()
  if(fast.fills){bulk=fast.state;break}
}
assert(bulk)
const h=fast.f
let x=h.lv_prefix(start)+'!'
while(h.lv_fill(x,2000000)==='')x=h.lv_tick(x)
const current=field(x,'time'), pc=field(x,'pc')
assert.equal(h.lv_fill(x,current+703),'')
assert.equal(h.lv_fill(replace(x,cp(0x14d),word(current+704)),2000000),'')
assert.equal(h.lv_fill(h.lv_prefix(x)+'!'+h.lv_store(h.lv_log(x),pc+4,4,word(0)),2000000),'')
assert.equal(h.lv_fill(x,2000000),bulk+'~')
console.log('ok verified page fill and fallback conditions')

const result=run({limit:60000,size:128,diff:true})
assert(result.fills>0)
assert.equal(result.ret,59996)
console.log('ok 60,000 cycles against rv.mjs including the first disk interrupt')
const system=await systemImage()
const shell=run({dir:system,limit:2000000,size:256,workbook:process.argv[2]})
assert.equal(shell.uart,'\nxv6 kernel is booting\n\ninit: starting sh\n$ ')
assert.equal(shell.prompts.length,1)
// Debug paths in a local Zig build can affect the number of disk blocks.
if(shell.disk==='a9e1c69ed7bc9e8b566cfd98d5e581801b95496c11e687723798845b47025d6b')
  assert.deepEqual([shell.cycles,shell.stamp],[1765742,'497A30DF'])
console.log('ok system disk boot',shell.cycles,'cycles',shell.fills,'page fills')
