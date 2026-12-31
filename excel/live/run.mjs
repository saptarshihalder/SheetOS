import assert from 'node:assert/strict'
import fs from 'node:fs'
import {pathToFileURL} from 'node:url'
import {adler} from '../../view/io.mjs'
import {RV} from '../../rv.mjs'
import {packetBytes,unpackFrame} from '../../frame.mjs'
import {hex} from '../core.mjs'
import {csr,pos,cp,ram} from './layout.mjs'
import {image,field,tag,sha} from './image.mjs'
import {compile} from './eval.mjs'
import {coldPackage} from './package.mjs'

export class Machine {
  constructor(model,size=256){
    this.model=model
    this.banks=model.banks.slice()
    this.f=compile(model.names,this.banks)
    this.state=model.initial
    this.args=[size,4000000000,0,'',0,0,true]
    this.peak=0
    this.fills=0
  }
  get cycles(){return field(this.state,'time')}
  get console(){return this.f.lv_output(this.state)}
  send(line){
    this.args[2]++
    this.args[3]=Buffer.from(line+'\n').toString('hex').toUpperCase()
  }
  commit(state,check=false){
    const f=this.f, log=f.lv_log(state), id=f.lv_epoch(state)
    if(log.slice(6,9)==='001')this.fills++
    const touched=new Set()
    assert.equal(log.length%25,0)
    for(let p=1;p<log.length;p+=25)touched.add(parseInt(log.slice(p,p+5),16)-(ram>>>12))
    for(const i of touched){
      if(check)assert.equal(f.lv_advance(state,...this.args),state)
      this.banks[i]=f.lv_apply(this.banks[i],log,id,tag(i))
      if(check)assert.equal(f.lv_apply(this.banks[i],log,id,tag(i)),this.banks[i])
    }
    assert(f.lv_ready(log,id))
    this.peak=Math.max(this.peak,state.length)
    assert(this.peak<=32767)
    this.state=state
    return touched
  }
  step(check){
    return this.commit(this.f.lv_advance(this.state,...this.args),check)
  }
  frame(){
    const io=this.model.io,f=this.f, u32=offset=>f.lv_load('',io+offset,4)
    const version=u32(4),front=u32(24),checksum=u32(28),packet=Buffer.alloc(packetBytes(version))
    const start=io+816+front*256000
    for(let i=0;i<packet.length;i+=8)
      packet.writeBigUInt64LE(BigInt('0x'+f.lv_ram('',start+i)),i)
    return {version,checksum,sha256:sha(unpackFrame(version,packet,checksum))}
  }
}

export function referenceStamp(m){
  const raw=hex(m.pc,10)+hex(m.time)+hex(m.instret)+hex(m.mode,1)+hex(+m.wfi,1)+
    [...m.x,...csr.map(n=>m.csr.get(n))].map(v=>hex(v,16)).join('')
  return adler(Buffer.from(raw,'hex')).toUpperCase()
}

function compare(cpu,m,touched){
  const s=cpu.state
  const check=(p,n,v,name)=>assert.equal(s.slice(p-1,p+n-1),hex(v,n),name+' at '+m.time)
  check(pos.pc,10,m.pc,'PC')
  check(pos.mode,1,m.mode,'mode')
  check(pos.ret,8,m.instret,'instret')
  check(pos.idle,1,+m.wfi,'idle')
  for(let i=0;i<32;i++)check(pos.regs+i*16,16,m.x[i],'x'+i)
  for(const n of csr)check(cp(n),16,m.csr.get(n),'csr '+hex(n,3))
  const {uart,virt,plic}=m.dev
  const device={lcr:uart.lcr,ier:uart.ier,uartPriority:plic.priority[10],diskPriority:plic.priority[1],
    enable:plic.enable[1],threshold:plic.threshold[1],claim:plic.claimed[1]}
  for(const k of ['status','ready','num','desc','avail','used','last','irq','notify','featureSel'])
    device[k]=Number(virt[k])
  for(const [name,v] of Object.entries(device))assert.equal(field(s,name),v,name+' at '+m.time)
  assert.equal(cpu.console,m.output.slice(-1024))
  assert.equal(cpu.f.lv_stamp(s),referenceStamp(m))
  for(const i of touched){
    const page=(i<32768?m.ram:m.disk).pages.get(i%32768)
    const expected=Buffer.from(page||Buffer.alloc(4096)).swap64().toString('hex').toUpperCase()
    if(cpu.banks[i].slice(8)!==expected)throw Error('Bad page '+tag(i)+' at '+m.time)
  }
}

export function run({limit=2000000,size=256,diff=false,lines=[],dir='outputs/rv',frames=1,fast=true,workbook,input=[]}={}){
  assert(Number.isSafeInteger(size)&&size>0&&size<=4096,'batch size must be in 1..4096')
  assert(Number.isSafeInteger(limit)&&limit>0&&limit<=4000000000,'cycle limit must be in 1..4000000000')
  assert(Number.isSafeInteger(frames)&&frames>0,'positive frame count required')
  const model=workbook?coldPackage(workbook,dir):image(dir)
  const cpu=new Machine(model,size)
  const ref=diff?new RV({disk:fs.readFileSync(dir+'/fs.img')}):null
  if(ref)ref.loadElf(fs.readFileSync(dir+'/kernel.elf'))
  const start=performance.now()
  let report=100000, printed='', batches=0
  cpu.args[1]=limit
  cpu.args[6]=fast
  const result={fast,kernel:model.kernel,disk:model.disk,size,prompts:[],frames:[]}
  try{
    while(cpu.cycles<limit){
      const at=cpu.cycles, touched=cpu.step(diff)
      assert(cpu.cycles>at,'CPU stalled')
      batches++
      if(ref){
        while(ref.time<cpu.cycles){
          const receipt=ref.step()
          for(const i of receipt.ram)touched.add(i)
          for(const i of receipt.disk)touched.add(i+32768)
        }
        compare(cpu,ref,touched)
      }
      if(cpu.cycles>=report){
        const uart=cpu.console
        console.error(cpu.cycles,'cycles',Math.round(1000*cpu.cycles/(performance.now()-start)),'cycles/s',
          'pc',hex(field(cpu.state,'pc'),10),uart===printed?'':JSON.stringify(uart.slice(-100)))
        printed=uart
        report+=1000000
      }
      if(field(cpu.state,'prompt')){
        result.prompts.push(cpu.cycles)
        console.error('CPU checksum',cpu.f.lv_stamp(cpu.state))
        console.error('shell',cpu.cycles,JSON.stringify(cpu.console.slice(-500)))
        if(!lines.length)break
        const line=lines.shift()
        cpu.send(line)
        if(ref)ref.input(line+'\n')
      }
      if(field(cpu.state,'frame')>cpu.args[4]){
        const seq=field(cpu.state,'frame')
        assert.equal(seq,result.frames.length+1)
        const frame={cycles:cpu.cycles,...cpu.frame()}
        if(input.length)frame.ack=cpu.f.lv_load('',model.io+36,4)
        result.frames.push(frame)
        console.error(frame)
        if(result.frames.length>=frames)break
        cpu.args[4]=seq
        cpu.args[5]=input.find(e=>e.after===seq)?.key||0
      }
    }
  } catch(e){
    console.error('cycle',cpu.cycles,'pc',hex(field(cpu.state,'pc'),10),'UART',cpu.console.slice(-300))
    throw e
  }
  return {...result,stamp:cpu.f.lv_stamp(cpu.state),cycles:cpu.cycles,batches,fills:cpu.fills,peak:cpu.peak,ret:field(cpu.state,'ret'),
    uart:cpu.console,ms:Math.round(performance.now()-start)}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const [limit,size,...lines]=process.argv.slice(2)
  const result=run({limit:+limit||2000000,size:+size||256,diff:!!process.env.DIFF,
    lines,fast:!process.env.SCALAR,dir:process.env.GUEST,frames:Number(process.env.FRAMES??1)})
  console.log(JSON.stringify(result,null,2))
}
