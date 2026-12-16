import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {elf} from '../elf.mjs'

const csv = 'outputs/rv/dispatch.csv'

export async function plugin(kernel) {
  const doom = elf(await fs.readFile('outputs/rv/doom'))
  const {start,size} = kernel.symbol('fbwrite')
  const exits = []
  for (let pc=start; pc < start+size; pc+=4) {
    if (kernel.word(pc) === 0x8067) exits.push(pc) // jalr zero,0(ra)
  }
  assert.equal(exits.length,1,'expected one fbwrite return site')
  const marks = [kernel.symbol('consoleread').start,doom.symbol('G_Ticker').start,exits[0]]
  return ['-plugin',['outputs/count.so',...marks.map(pc=>'pc='+pc),'log='+csv].join(',')]
}

export async function profile(vm, send, until, hashes) {
  const command = 'doom -warp 1 1 -nosound -step'
  send(command + '\n')
  const frames = []
  await until(async () => {
    const f = await vm.frame()
    if (!f.buf) return false
    frames.push(createHash('sha256').update(f.buf).digest('hex'))
    if (frames.length === 13) return true
    await vm.ack(f.id)
    return false
  },'13 complete frames',120000)
  // Publication precedes return. The next write must wait for our final ack.
  const samples = async () => (await fs.readFile(csv,'utf8')).trim().split('\n')
  await until(async () => (await samples()).length >= frames.length+1,'last fbwrite return')
  const [shell,...rows] = (await samples()).map(line => {
    const [stage,total,kernel,ticks] = line.split(',')
    return {stage,total:+total,kernel:+kernel,ticks:+ticks}
  })
  assert.equal(shell.stage,'shell')
  assert.equal(rows.length,frames.length)
  for (const [i,row] of rows.entries()) {
    const previous = i ? rows[i-1] : shell
    assert.equal(row.stage,'frame')
    assert(row.total > previous.total)
    if (i) assert.equal(row.ticks - previous.ticks,1,'expected one G_Ticker per frame')
    row.instructions = row.total - previous.total
    row.kernelInstructions = row.kernel - previous.kernel
    row.rgbaSha256 = frames[i]
  }
  const mean = rows.slice(1).reduce((sum,r) => sum + r.instructions,0) / (rows.length-1)
  const report = {referenceOnly:true, metric:'QEMU TCG instruction dispatches', command, hashes, shell, rows, mean}
  await fs.writeFile('outputs/rv/profile.json',JSON.stringify(report,null,2)+'\n')
  console.log('QEMU dispatches', {shell:shell.total, shellToFrame:rows[0].instructions, laterMean:mean})
}
