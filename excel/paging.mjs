// Supervisor Sv39 for the low half used by xv6. A pending walk contains
// @, the table base, ten hex digits of VA and a permission bit (R/W/X).
// A finished walk carries the physical address and optional A/D writeback.
import {base,literal,mode,offset,pageCount,slot,tail} from './core.mjs'

export function paging(add) {
  const reg = n => 'MID(_s,'+offset(n)+',16)'
  const satp = reg(slot(0x180))
  add('request',`_s,_va,_kind,LET(_root,${satp},
    IF(_root=${literal(0)},IF(AND(_va>=0,_va<4294967296),DEC2HEX(_va,8),NA()),
       IF(AND(_va>=0,_va<274877906944,${reg(mode)}=${literal(1)},
              LEFT(_root,11)="80000000000",${reg(slot(0x3a0))}=${literal(15)},
              ${reg(slot(0x3b0))}=${literal(0x3fffffffffffffn)},
              BITAND(rv_lo(${reg(slot(0x300))}),786432)=0),
          "@"&DEC2HEX(rv_lo(_root)*4096,8)&DEC2HEX(_va,10)&_kind,NA())))`)
  // Each level is a separate clock column. Recursively passing entire
  // expressions as LAMBDA arguments can expand earlier walks many times.
  add('walk',`_s,_req,_size,IF(LEFT(_req,1)<>"@",_req,LET(
    _table,HEX2DEC(MID(_req,2,8)),_va,HEX2DEC(MID(_req,10,10)),_kind,HEX2DEC(RIGHT(_req,1)),
    _at,_table+8*MOD(INT(_va/_size),512),_raw,rv_read(MID(_s,${tail},32767),_at),
    _pte,rv_lo(_raw),_base,INT(_pte/1024)*4096,
    IF(OR(_table<${base},_table>=${base+pageCount*4096},rv_hi(_raw)<>0,_pte>=1073741824,
          BITAND(_pte,17)<>1,BITAND(_pte,6)=4),NA(),
      IF(BITAND(_pte,10)=0,
        IF(OR(_size=4096,BITAND(_pte,192)<>0),NA(),"@"&DEC2HEX(_base,8)&RIGHT(_req,11)),
        IF(OR(MOD(_base,_size)<>0,BITAND(_pte,_kind)=0),NA(),
          LET(_new,BITOR(_pte,IF(_kind=4,192,64)),
             DEC2HEX(_base+MOD(_va,_size),8)&
             IF(_new=_pte,"",IF(BITAND(rv_hi(${reg(slot(0x30a))}),536870912),
                 DEC2HEX(_at,8)&rv_pack(0,_new),NA()))))))))`)
  add('mark',`_s,_token,LEFT(_s,${tail-1})&
    rv_store(MID(_s,${tail},32767),HEX2DEC(MID(_token,9,8)),8,RIGHT(_token,16))`)
  add('va', '_a,_off,IF(rv_hi(_a)<64,rv_hi(_a)*4294967296+rv_lo(_a)+_off,NA())')
}

// Emit exactly the same formulas for the Excel rows and differential tests.
// Only A/D changes materialize an extra copy of the state. The instruction
// and data ports may touch the same leaf so writeback is ordered.
export function pipeline(count) {
  const field = col => `INDEX(Blocks!$${col}$2:$${col}$${count+1},_index)`
  const fetch = 'IF(_K="",_state,_K)'
  return {
    G: 'IF(_index=0,"",rv_request(_state,HEX2DEC(LEFT(_state,8)),8))',
    H: 'IF(LEFT(_G,1)="@",rv_walk(_state,_G,1073741824),_G)',
    I: 'IF(LEFT(_H,1)="@",rv_walk(_state,_H,2097152),_H)',
    J: 'IF(LEFT(_I,1)="@",rv_walk(_state,_I,4096),_I)',
    K: 'IF(_index=0,"",IF(LEFT(_J,8)<>LEFT(_state,8),NA(),IF(LEN(_J)>8,rv_mark(_state,_J),"")))',
    L: `IF(_index=0,"",IF(${field('I')}=0,"",rv_request(${fetch},rv_va(MID(_state,17+16*${field('G')},16),${field('H')}),${field('I')})))`,
    M: `IF(LEFT(_L,1)="@",rv_walk(${fetch},_L,1073741824),_L)`,
    N: `IF(LEFT(_M,1)="@",rv_walk(${fetch},_M,2097152),_M)`,
    O: `IF(LEFT(_N,1)="@",rv_walk(${fetch},_N,4096),_N)`,
    P: `IF(LEN(_O)>8,rv_mark(${fetch},_O),_K)`,
    Q: 'IF(_O="",0,HEX2DEC(LEFT(_O,8)))'
  }
}
