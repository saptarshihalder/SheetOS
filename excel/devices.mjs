// Only the registers used during cold initialization. A queue-zero
// notification ends the CPU run and transfers control to the DMA sheet.
import {hex} from './core.mjs'

const virt = 0x10001000
const plic = [0xc000004,0xc000028,0xc002080,0xc201000]
export const writable = [...plic,...[32,48,56,68,80,112,128,132,144,148,160,164].map(n=>virt+n)]
export const readable = [...writable,virt+96]
const fixed = {0:0x74726976,4:2,8:2,12:0x554d4551,16:0,52:256}

export function devices(add) {
  const allowed=list=>'OR('+list.map(addr=>'_a='+addr).join(',')+')'
  let read='NA()'
  for (const [offset,value] of Object.entries(fixed)) {
    read=`IF(_a=${virt+Number(offset)},"${hex(value)}",${read})`
  }
  add('ioread',`_m,_a,IF(${allowed(readable)},
    IFERROR(MID(_m,FIND("~"&DEC2HEX(_a,8),_m)+9,8),"00000000"),${read})`)
  add('iowrite',`_m,_a,_v,LET(_x,rv_lo(_v),_key,"~"&DEC2HEX(_a,8),
    _pos,IFERROR(FIND(_key,_m),0),
    _data,DEC2HEX(IF(AND(_a<${virt},_a<>${plic[2]}),BITAND(_x,7),IF(_a=${virt+68},BITAND(_x,1),_x)),8),
    IF(AND(${allowed(writable)},OR(AND(_a<>${virt+48},_a<>${virt+80}),_x=0),
       OR(_a<>${virt+112},_x<>0,_pos=0)),
      IF(_pos=0,_m&_key&_data,REPLACE(_m,_pos+9,8,_data)),NA()))`)
}
