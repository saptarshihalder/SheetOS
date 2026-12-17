import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {RV} from './rv.mjs'
import {PAGE, RAM, pack, unpack, memory} from './mem.mjs'
import {math} from './f.mjs'
import {step, initial, state} from './cpu.mjs'

const BASE=0x80000000n
export function loadColdElf(image) {
  const b=Buffer.from(image)
  if(b.length<64 || !b.subarray(0,7).equals(Buffer.from([127,69,76,70,2,1,1])) || b.readUInt16LE(16)!==2 || b.readUInt16LE(18)!==243) throw Error('not a RISC-V ELF64 little-endian executable')
  const ptr=b.readBigUInt64LE(32), stride=b.readUInt16LE(54), count=b.readUInt16LE(56)
  if(stride<56 || ptr+BigInt(stride*count)>BigInt(b.length)) throw Error('truncated program table')
  const map=new Map(), segments=[]
  for(let k=0;k<count;k++){
    const at=Number(ptr)+stride*k
    if(b.readUInt32LE(at)!==1)continue
    const flags=b.readUInt32LE(at+4), off=b.readBigUInt64LE(at+8), va=b.readBigUInt64LE(at+16), pa=b.readBigUInt64LE(at+24), n=b.readBigUInt64LE(at+32), m=b.readBigUInt64LE(at+40)
    if(pa!==va || pa<BASE || pa+m>BASE+BigInt(RAM) || n>m || off+n>BigInt(b.length)) throw Error('unsupported or truncated load segment')
    for(const s of segments)if(m>0n && s.m>0n && pa<s.pa+s.m && s.pa<pa+m)throw Error('overlapping load segments')
    segments.push({pa,n,m,flags})
    const start=Number(pa-BASE)
    for(let h=0;h<Number(n);){
      const p=Math.floor((start+h)/PAGE), pos=(start+h)%PAGE, len=Math.min(PAGE-pos,Number(n)-h)
      const slice=b.subarray(Number(off)+h,Number(off)+h+len)
      if(slice.some(Boolean)){
        if(!map.has(p))map.set(p,Buffer.alloc(PAGE))
        slice.copy(map.get(p),pos)
      }
      h+=len
    }
  }
  const entry=b.readBigUInt64LE(24)
  if(entry%4n || !segments.some(s=>(s.flags&1)&&entry>=s.pa&&entry<s.pa+s.n))throw Error('entry not in executable file bytes')
  return {entry,segments,pages:new Map([...map].map(([i,p])=>[i,pack(p)])),sha256:createHash('sha256').update(b).digest('hex')}
}

export function coldRegisterState(entry){const fields=initial().split(';');fields[0]=Number(entry&0xffffffffn)+'~'+Number(entry>>32n);return fields.join(';')}

export function coldStepFormula(row=3){
  assert(Number.isInteger(row)&&row>=3)
  const prior='D'+(row-1)
  const live=`INDEX(SPLIT(B${row-1},"@",FALSE,FALSE),1,1)`
  const seed=`_mb,LAMBDA(_k,_at,IF(OR(_k<>"r",_at<0,_at>=134217728),"FAULT~range",LET(_hex,INDEX('ELF'!$A$2:$A$32769,QUOTIENT(_at,4096)+1,1),IF(OR(_hex="",_hex="z"),0,HEX2DEC(MID(_hex,2+2*MOD(_at,4096),2))))))`
  const orig=memory(),helpers=orig.slice(orig.indexOf('_mbo,')).replace('_mbo,LAMBDA(_k,_at,_ov,','_mbo,LAMBDA(_k,_at,_current,LET(_ov,IF('+prior+'="-",_current,IF(_current="-",'+prior+','+prior+'&";"&_current)),').replace('"FAULT~overlay")),','"FAULT~overlay"))),')
  const f=`=LET(${math},_input,"",_inputseq,0,${seed},${helpers},${step},_step(${live}))`
  assert(f.length<50000);return f
}

export function traceRow(row){
  return [`=A${row-1}+1`,coldStepFormula(row),`=INDEX(SPLIT(B${row},"@",FALSE,FALSE),1,2)`,`=IF(C${row}="-",D${row-1},IF(D${row-1}="-",C${row},D${row-1}&";"&C${row}))`,`=INDEX(SPLIT(B${row},";",FALSE,FALSE),1,1)`,`=INDEX(SPLIT(B${row},";",FALSE,FALSE),1,2)`]
}

export function reference(image,n){
  const m=new RV();m.loadElf(image)
  const out=[]
  for(let i=0;i<n;i++){const r=m.step(),writes=r.stores.map(({a,n,v})=>{const off=Number(a-BASE), bytes=Buffer.alloc(n);for(let j=0;j<n;j++)bytes[j]=Number((v>>BigInt(8*j))&255n);return ['r',Math.floor(off/PAGE),off%PAGE,'x'+bytes.toString('hex').toUpperCase()].join(',')});out.push(state(m)+'@'+(writes.join(';')||'-'))}
  return out
}

if(process.argv[1] && fileURLToPath(import.meta.url)===process.argv[1]){
  const [action='test',path='outputs/rv/kernel.elf',arg]=process.argv.slice(2),b=fs.readFileSync(path),c=loadColdElf(b)
  if(action==='info')console.log(JSON.stringify({sha256:c.sha256,entry:c.entry.toString(16),pages:[...c.pages.keys()].sort((a,b)=>a-b),segments:c.segments.length,initial:coldRegisterState(c.entry)}))
  else if(action==='page')console.log(c.pages.get(Number(arg))??'z')
  else if(action==='row')console.log(JSON.stringify(traceRow(3)))
  else if(action==='reference')console.log(JSON.stringify(reference(b,Number(arg||58)).map(s=>createHash('sha256').update(s).digest('hex'))))
  else if(action==='test'){
    const m=new RV();m.loadElf(b)
    for(const [i,p] of m.ram.pages)assert.deepEqual(Buffer.from(unpack(c.pages.get(i)||'z')),Buffer.from(p))
    for(const i of c.pages.keys())assert(m.ram.pages.has(i))
    assert.equal(c.entry,m.pc);assert.equal(coldRegisterState(c.entry),state(m));assert.throws(()=>loadColdElf(b.subarray(0,80)))
    const invalid=Buffer.from(b);invalid.writeBigUInt64LE(BASE-4n,24);assert.throws(()=>loadColdElf(invalid))
    for(const [i,s] of reference(b,58).entries())assert.equal(s.split(';')[3],(i+1)+'~0')
    console.log('Host-only: sparse ELF bytes and BSS match RV loader; truncation and invalid entry rejected. 58-step baseline and spreadsheet formula generated.',c.pages.size,coldStepFormula().length)
  } else throw Error('unknown command')
}
