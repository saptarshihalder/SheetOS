import {fillCount,loopWords} from '../fill.mjs'
import {reg,read,num,zero,lit,disk,pos} from './layout.mjs'

// The ELF supplies a hint for a single hot PC. Live instruction bytes,
// page tables, register values and pending devices decide each time.
export function findFill(kernel){
  const {start,size}=kernel.symbol('memset')
  for(let pc=start;pc+4*loopWords.length<=start+size;pc+=4)
    if(loopWords.every((x,i)=>kernel.word(pc+4*i)===x))return pc
  return -1
}

export function pageFill(add,pc,minimum){
  const code=loopWords.map((x,i)=>`lv_load(_m,${pc+4*i},4)=${x}`).join(',')
  // For the kernel's three-level direct map, a fill must not modify
  // either walk. Reject superpages and non-RAM intermediate tables here.
  add('safe',`_m,_root,_va,_dst,IF(_root=${zero},TRUE,LET(
    _base,rv_lo(_root)*4096,_hi,lv_walk_table(_m,_base,_va,1073741824),
    _lo,lv_walk_table(_m,_hi,_va,2097152),
    AND(_lo>0,_dst<>_base,_dst<>_hi,_dst<>_lo)))`)
  add('walk_table',`_m,_base,_va,_size,IF(OR(_base<2147483648,_base>=${disk}),0,LET(
    _pte,lv_ram(_m,_base+MOD(INT(_va/_size),512)*8),
    IF(MOD(rv_lo(_pte),16)=1,INT(rv_lo(_pte)/1024)*4096,0)))`)
  add('fill',`_state,_limit,LET(_s,lv_prefix(_state),_m,lv_log(_state),
    _ptr,${reg(12)},_addr,rv_lo(_ptr),_end,${num('time')}+${fillCount},_root,${read(0x180)},
    _ok,AND(${num('pc')}=${pc},${num('mode')}=1,${num('idle')}=0,
      _end<=_limit,rv_lt(rv_pack(0,_end),${read(0x14d)},0),
      ${num('notify')}=0,lv_pending(_s)=0,${num('width')}=0,
      rv_hi(_ptr)=0,_addr>=${minimum},_addr<${disk},MOD(_addr,4096)=0,
      ${reg(13)}=${lit(4096)},${reg(15)}=${lit(63)}),
    IF(_ok,LET(_it,lv_translate(_s,_m,${pc},8),_dt,lv_translate(_s,_m,_addr,4),
      IF(AND(LEFT(_it,8)=DEC2HEX(${pc},8),LEFT(_dt,8)=DEC2HEX(_addr,8),
          lv_safe(_m,_root,${pc},_addr),lv_safe(_m,_root,_addr,_addr),${code}),
        LET(_t,REPLACE(_s,1,26,DEC2HEX(${pc+44},10)&DEC2HEX(_end,8)&DEC2HEX(${num('ret')}+${fillCount},8)),
          _u,REPLACE(_t,${pos.regs+16*12},32,rv_addi(_ptr,4096)&${zero}),
          _u&"!#"&DEC2HEX(_addr+1,8)&${reg(14)}&lv_mark(lv_mark(_m,_it),_dt)&"~"),"")),""))`)
  // An aligned 64-bit word can never have page offset 001. That tag
  // replaces a whole page. End the batch here to avoid a second read path.
  add('fast',`_x,_limit,IF(${num('pc','_x')}=${pc},LET(_y,lv_fill(_x,_limit),IF(_y="",lv_tick(_x),_y)),lv_tick(_x))`)
}
