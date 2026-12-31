// In QEMU fbwrite can block on the *next* frame before the host polls.
// Submit each event one frame early while that write is waiting. Read the
// guest's own angle after every publication to verify actual tick timing.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import fs from 'node:fs/promises'
import {setTimeout as delay} from 'node:timers/promises'

export async function keyTrace(vm,send,until,hashes,log){
  const command='doom -warp 1 1 -nosound -step -trace'
  const frames=[], input=[{after:2,key:4},{after:6,key:-4}]
  send(command+'\n')
  await until(async()=>{
    const f=await vm.frame()
    if(!f.buf)return false
    // DG_DrawFrame prints a trace after the kernel publishes each frame.
    const levels=()=>[...log().matchAll(/^level 1 1 (\d+) -?\d+ -?\d+ (\d+) \d+\r?$/gm)]
    await until(()=>levels().length>=f.id,'level record '+f.id)
    const [,tick,angle]=levels()[f.id-1]
    assert.equal(Number(tick),f.id+1)
    const expectedAck=input.filter(e=>e.after<f.id).length
    const previous=frames.at(-1)
    if(previous){
      const turning=expectedAck===1
      assert.equal(previous.angle-Number(angle),turning?320*65536:0,
        'QEMU input missed the expected game tick')
    }
    frames.push({id:f.id,tick:Number(tick),angle:Number(angle),expectedAck,sha256:createHash('sha256').update(f.buf).digest('hex')})
    if(f.id===8)return true
    const event=input.find(e=>e.after===f.id+1)
    if(event){
      await delay(150)
      assert.equal((await vm.frame()).input,vm.sent)
      await vm.keys([[event.key>0?1:0,Math.abs(event.key)]])
    }
    await vm.ack(f.id)
    return false
  },'keyboard trace',120000)
  assert.equal((await vm.frame()).input,2)
  const report={oracle:'QEMU',kernel:hashes['kernel.elf'],disk:hashes['fs.img'],command,input,frames}
  await fs.writeFile('outputs/rv/keyboard.json',JSON.stringify(report,null,2)+'\n')
  console.log('Keyboard trace',input)
}
