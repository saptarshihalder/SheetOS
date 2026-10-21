import fs from 'node:fs/promises'
import {gzipSync,gunzipSync} from 'node:zlib'
import {createHash} from 'node:crypto'
import {RV} from './rv.mjs'
const args=process.argv.slice(2),pos=args.filter(x=>!x.startsWith('--')),base='outputs/rv/',kernel=pos[0]||base+'kernel.elf',disk=pos[1]||base+'fs.img',limit=Number(pos[2]||30000000)
const kb=await fs.readFile(kernel),db=await fs.readFile(disk),hash=b=>createHash('sha256').update(b).digest('hex'),identity={kernel:hash(kb),disk:hash(db)},resume=args.includes('--resume'),save=args.includes('--save'),command=args.find(x=>x.startsWith('--cmd='))?.slice(6),frame=args.includes('--frame')
const m=new RV({disk:new Uint8Array(db)});if(resume){const s=JSON.parse(gunzipSync(await fs.readFile(base+'reference.gz')));if(s.identity.kernel!==identity.kernel||s.identity.disk!==identity.disk)throw Error('Reference snapshot belongs to different images');m.restore(s.machine)}else m.loadElf(kb)
function symbol(name){const d=new DataView(kb.buffer,kb.byteOffset,kb.byteLength),sh=Number(d.getBigUint64(40,true)),ss=d.getUint16(58,true),nn=d.getUint16(60,true);for(let i=0;i<nn;i++){let s=sh+i*ss;if(d.getUint32(s+4,true)!==2)continue;let p=Number(d.getBigUint64(s+24,true)),n=Number(d.getBigUint64(s+32,true)),size=Number(d.getBigUint64(s+56,true)),str=sh+d.getUint32(s+40,true)*ss,off=Number(d.getBigUint64(str+24,true));for(let j=p;j<p+n;j+=size){let at=off+d.getUint32(j,true),end=at;while(kb[end])end++;if(kb.toString('utf8',at,end)===name)return d.getBigUint64(j+8,true)}}throw Error('missing kernel symbol '+name)}
const io=frame?symbol('sheet_io'):0n
const checkpoint=async()=>fs.writeFile(base+'reference.gz',gzipSync(Buffer.from(JSON.stringify({referenceOnly:true,identity,machine:m.snapshot()}))))
let shown=0,start=performance.now(),sent=false,mark=0,last=''
console.log('Reference test only. This process is not Google Sheets execution.')
if(resume){shown=m.output.length;if(command){m.input(command+'\n');sent=true;mark=m.output.length}}
for(let i=0;i<limit;i++){
  const r=m.step()
  if(m.output.length>shown){process.stdout.write(m.output.slice(shown));shown=m.output.length}
  if(m.output.includes('panic:')&&m.output.slice(m.output.indexOf('panic:')).includes('\n')){console.log('\ntrap',r);process.exitCode=1;break}
  if(frame&&m.read(io+16n,4)>0n){const seq=Number(m.read(io+16n,4)),front=m.read(io+24n,4),bytes=m.bytes(io+816n+front*256000n,256000),record={referenceOnly:true,identity,frame:seq,checksum:Number(m.read(io+28n,4)),sha256:hash(bytes),steps:i+1,cycles:m.cycles.toString(),ms:performance.now()-start,uart:m.output};await fs.writeFile(base+'reference-frame.rgba',bytes);await fs.writeFile(base+'reference-frame.json',JSON.stringify(record,null,2));console.log('\nreference frame',record);if(save)await checkpoint();break}
  if(m.output.endsWith('$ ')&&(!sent||m.output.length>mark)){
    if(command&&!sent){if(save)await checkpoint();m.input(command+'\n');sent=true;mark=m.output.length;continue}
    const record={referenceOnly:true,identity,steps:i+1,ms:performance.now()-start,uart:m.output,pc:m.pc.toString(16),mode:m.mode,ramPages:m.ram.pages.size}
    console.log('\nreference shell reached',record);await fs.writeFile(base+(sent?'check.json':'boot.json'),JSON.stringify(record,null,2));if(save)await checkpoint();break
  }
  if(i&&i%1000000===0){last='steps '+i+' pc '+m.pc.toString(16)+' mode '+m.mode+' time '+m.time+' pages '+m.ram.pages.size;console.log('\n'+last)}
  if(i===limit-1){console.log('\nstep limit reached / '+last);if(save)await checkpoint();process.exitCode=2}
}
