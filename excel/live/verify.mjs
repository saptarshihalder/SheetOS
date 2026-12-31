// Long tests. They boot from the ELF and the selected disk on every run.
// A timeout, a missing prompt or an absent frame counts as a failure.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {run} from './run.mjs'
import {systemImage} from './system-image.mjs'

const measurements=JSON.parse(fs.readFileSync(new URL('../measurements.json',import.meta.url)))
const ref=measurements.reference.afterFirstFrame
const target=process.argv[2]
let result
if(target==='unix'){
  const dir=await systemImage()
  result=run({dir,limit:110000000,lines:['ls','check'],size:128,fast:false})
  assert.deepEqual(result.prompts.slice(0,2),[1765742,5340922])
  assert.equal(result.prompts.length,3)
  assert.match(result.uart,/check: PASS\n\$ $/)
  assert(!result.uart.includes('failed'))
}else if(target==='shell'){
  result=run({diff:true,size:256,limit:2000000})
  assert.deepEqual(result.prompts,[measurements.reference.afterShell.steps])
  assert.equal(result.stamp,'58DE2FFB')
}else if(target==='keys'){
  const trace=JSON.parse(fs.readFileSync(new URL('./keyboard.json',import.meta.url)))
  result=run({dir:'outputs/private/guest',workbook:'outputs/private/SheetOS-Live.xlsx',
    limit:68000000,lines:[trace.command],size:96,frames:trace.frames.length+1,input:trace.input})
  // Each trace line is printed after publication. Step to frame nine
  // so the eighth line has reached the UART when we inspect it.
  assert.equal(result.frames.length,trace.frames.length+1)
  const levels=[...result.uart.matchAll(/^level 1 1 (\d+) -?\d+ -?\d+ (\d+) \d+\r?$/gm)]
  assert.equal(levels.length,trace.frames.length)
  for(const [i,expected] of trace.frames.entries()){
    const frame=result.frames[i]
    assert.equal(frame.ack,expected.expectedAck,'key acknowledgement at frame '+(i+1))
    assert.equal(frame.sha256,expected.sha256,'pixels at frame '+(i+1))
    assert.equal(+levels[i][1],expected.tick)
    assert.equal(+levels[i][2],expected.angle)
  }
  assert.notEqual(result.frames[2].sha256,measurements.qemu.frames[2].rgbaSha256)
}else if(target==='frames'||target==='scalar'||target==='private'){
  const local=target==='private'
  const fast=target!=='scalar', frames=fast?2:1
  const source=local?{dir:'outputs/private/guest',workbook:'outputs/private/SheetOS-Live.xlsx'}:{}
  result=run({...source,limit:52000000,lines:[measurements.command],size:fast?96:128,frames,fast})
  assert.equal(result.kernel,ref.kernelSha256)
  if(!local)assert.equal(result.disk,ref.diskSha256)
  assert.deepEqual(result.prompts,[measurements.reference.afterShell.steps])
  assert.equal(result.frames.length,frames)
  assert.equal(result.frames[0].cycles,ref.steps)
  assert.equal(result.frames[0].sha256,ref.rgbaSha256)
  for(const [i,frame] of result.frames.entries()){
    assert.equal(frame.version,2)
    assert.equal(frame.sha256,measurements.qemu.frames[i].rgbaSha256)
  }
}else{
  throw Error('Use node excel/live/verify.mjs shell | unix | scalar | frames | private | keys')
}
fs.mkdirSync('outputs/live',{recursive:true})
fs.writeFileSync('outputs/live/'+target+'.json',JSON.stringify(result,null,2)+'\n')
console.log('ok',target,result.cycles,'cycles',result.ret,'instructions',result.stamp)
