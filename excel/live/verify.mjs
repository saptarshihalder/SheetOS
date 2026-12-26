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
}else if(target==='frames'||target==='scalar'){
  const fast=target==='frames', frames=fast?2:1
  result=run({limit:52000000,lines:[measurements.command],size:fast?96:128,frames,fast})
  assert.equal(result.kernel,ref.kernelSha256)
  assert.equal(result.disk,ref.diskSha256)
  assert.deepEqual(result.prompts,[measurements.reference.afterShell.steps])
  assert.equal(result.frames.length,frames)
  assert.equal(result.frames[0].cycles,ref.steps)
  assert.equal(result.frames[0].sha256,ref.rgbaSha256)
  for(const [i,frame] of result.frames.entries()){
    assert.equal(frame.version,2)
    assert.equal(frame.sha256,measurements.qemu.frames[i].rgbaSha256)
  }
}else{
  throw Error('Use node excel/live/verify.mjs shell | unix | scalar | frames')
}
fs.mkdirSync('outputs/live',{recursive:true})
fs.writeFileSync('outputs/live/'+target+'.json',JSON.stringify(result,null,2)+'\n')
console.log('ok',target,result.cycles,'cycles',result.ret,'instructions',result.stamp)
