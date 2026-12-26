// Numeric PC, cycles and instret are stored as fixed-width hexadecimal.
// All register/CSR values are exact 64-bit strings. Offsets are one-based.
import {hex} from '../core.mjs'

export const ram = 0x80000000, disk = ram+(128<<20), end = disk+(64<<20)
export const cells = (end-ram)/4096
export const pages = 'Banks!$C$2:$C$'+(cells+1)
export const zero = '"0000000000000000"', one='"0000000000000001"'
export const csr = [0x300,0x302,0x303,0x304,0x305,0x306,0x30a,0x340,0x341,0x342,0x343,0x344,
  0x105,0x106,0x140,0x141,0x142,0x143,0x180,0x14d,0x3a0,0x3b0]
export const fields = {
  pc:10, time:8, ret:8, mode:1, idle:1, regs:512, cs:16*csr.length,
  lcr:8, ier:8, uartPriority:8, diskPriority:8, enable:8, threshold:8, claim:8,
  status:8, ready:8, num:8, desc:8, avail:8, used:8, last:8, irq:8, notify:8,
  featureSel:8, prompt:1, command:8, key:8, frame:8, reservation:8, width:1
}
export const pos = {}
let p=1
for(const [k,n] of Object.entries(fields)){pos[k]=p;p+=n}
export const serial=p
export const get=(k,s='_s')=>`MID(${s},${pos[k]},${fields[k]})`
export const num=(k,s)=>'HEX2DEC('+get(k,s)+')'
export const set=(s,k,v)=>`REPLACE(${s},${pos[k]},${fields[k]},${v})`
export const put=(s,k,v)=>set(s,k,`DEC2HEX(${v},${fields[k]})`)
export const cp=n=>{if(!csr.includes(n))throw Error('CSR '+n);return pos.cs+16*csr.indexOf(n)}
export const read=(n,s='_s')=>`MID(${s},${cp(n)},16)`
export const low=(n,s)=>`rv_lo(${read(n,s)})`
export const write=(s,n,v)=>`REPLACE(${s},${cp(n)},16,${v})`
export const reg=r=>`MID(_s,${pos.regs}+16*(${r}),16)`
export const lit=x=>'"'+hex(x,16)+'"'
export function seed(entry=ram) {
  const values={pc:entry,mode:3,cs:csr.map(n=>hex(n===0x14d?-1:0,16)).join('')}
  return Object.entries(fields).map(([k,n])=>k==='cs'?values.cs:hex(values[k]||0,n)).join('')+':!'
}
export function choices(index,items) {
  return `CHOOSE(1+(${index}),${items.join(',')})`
}
// Balanced dispatch keeps the nesting depth independent of opcode density.
export function cases(key,table,other='NA()') {
  const rows=Object.entries(table).sort((a,b)=>+a[0]-b[0])
  function tree(xs) {
    if(!xs.length)return other
    if(xs.length===1)return `IF(${key}=${xs[0][0]},${xs[0][1]},${other})`
    const n=xs.length>>1
    return `IF(${key}<${xs[n][0]},${tree(xs.slice(0,n))},${tree(xs.slice(n))})`
  }
  return tree(rows)
}
