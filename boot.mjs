import {elf} from './elf.mjs'
import {packetBytes,unpackFrame} from './frame.mjs'
import fs from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {RV} from './rv.mjs'
const args=process.argv.slice(2),pos=args.filter(x=>!x.startsWith('--')),base='outputs/rv/',kernel=pos[0]||base+'kernel.elf',disk=pos[1]||base+'fs.img',limit=Number(pos[2]||30000000)
const kb=await fs.readFile(kernel),db=await fs.readFile(disk),hash=b=>createHash('sha256').update(b).digest('hex'),identity={kernel:hash(kb),disk:hash(db)},resume=args.includes('--resume'),save=args.includes('--save'),command=args.find(x=>x.startsWith('--cmd='))?.slice(6),frame=args.includes('--frame')
const m=new RV({disk:new Uint8Array(db)});if(resume){const s=JSON.parse(gunzipSync(await fs.readFile(base+'reference.gz')));if(s.identity.kernel!==identity.kernel||s.identity.disk!==identity.disk)throw Error('Reference snapshot belongs to different images');m.restore(s.machine)}else m.loadElf(kb)
const io=frame?BigInt(elf(kb).symbol('sheet_io').start):0n
const checkpoint=async()=>fs.writeFile(base+'reference.gz',gzipSync(Buffer.from(JSON.stringify({referenceOnly:true,identity,machine:m.snapshot()}))))
let shown=0,start=performance.now(),sent=false,mark=0,last=''
console.log('Reference test only. This process is not Google Sheets execution.')
if(resume){shown=m.output.length;if(command){m.input(command+'\n');sent=true;mark=m.output.length}}
for(let i=0;i<limit;i++){
  const r=m.step()
  if(m.output.length>shown){process.stdout.write(m.output.slice(shown));shown=m.output.length}
  if(m.output.includes('panic:')&&m.output.slice(m.output.indexOf('panic:')).includes('\n')){console.log('\ntrap',r);process.exitCode=1;break}
  if(frame&&m.read(io+16n,4)>0n){const seq=Number(m.read(io+16n,4)),front=m.read(io+24n,4),version=Number(m.read(io+4n,4)),checksum=Number(m.read(io+28n,4))
    if(front>1n)throw Error('Invalid guest framebuffer bank')
    const bytes=unpackFrame(version,m.bytes(io+816n+front*256000n,packetBytes(version)),checksum)
    const record={referenceOnly:true,identity,frame:seq,version,checksum,sha256:hash(bytes),steps:i+1,cycles:m.cycles.toString(),ms:performance.now()-start,uart:m.output};await fs.writeFile(base+'reference-frame.rgba',bytes);await fs.writeFile(base+'reference-frame.json',JSON.stringify(record,null,2));console.log('\nreference frame',record);if(save)await checkpoint();break}
  if(m.output.endsWith('$ ')&&(!sent||m.output.length>mark)){
    if(command&&!sent){if(save)await checkpoint();m.input(command+'\n');sent=true;mark=m.output.length;continue}
    const record={referenceOnly:true,identity,steps:i+1,instret:m.instret.toString(),ms:performance.now()-start,uart:m.output,pc:m.pc.toString(16),mode:m.mode,ramPages:m.ram.pages.size}
    console.log('\nreference shell reached',record);await fs.writeFile(base+(sent?'check.json':'boot.json'),JSON.stringify(record,null,2));if(save)await checkpoint();break
  }
  if(i&&i%1000000===0){last='steps '+i+' pc '+m.pc.toString(16)+' mode '+m.mode+' time '+m.time+' pages '+m.ram.pages.size;console.log('\n'+last)}
  if(i===limit-1){console.log('\nstep limit reached / '+last);if(save)await checkpoint();process.exitCode=2}
}
