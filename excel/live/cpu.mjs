import {excel,library} from '../core.mjs'
import {ram,disk,reg,get,num,put,set,low,zero,one,cases} from './layout.mjs'
import {arithmetic} from './alu.mjs'
import {system} from './system.mjs'
import {memory} from './memory.mjs'
import {devices} from './devices.mjs'
import {pageFill} from './fill.mjs'
import {clock} from './clock.mjs'

export function formulas(io,fillPC,minimum) {
  const names={}, core=library()
  for(const k of 'lo hi pack word add addi sub and or xor lt mul mulhu sll shr'.split(' '))
    names['rv_'+k]=core['rv_'+k]
  function add(k,body){
    names['lv_'+k]=excel('LAMBDA('+body+')')
  }
  memory(add)
  arithmetic(add)
  devices(add)
  system(add)
  pageFill(add,fillPC,minimum)
  clock(add,io)
  add('extend',`_v,_f,_n,IF(AND(_f<4,_v>=2^(8*_n-1)),rv_pack(-1,_v-2^(8*_n)),rv_pack(0,_v))`)
  add('amo',`_s,_m,_next,_rd,_p,_n,_b,_fn,LET(
    _old,IF(_n=4,rv_word(lv_load(_m,_p,4)),lv_ram(_m,_p)),_v,IF(_n=4,rv_word(rv_lo(_b)),_b),
    IF(_fn=2,lv_finish(${put(put('_s','reservation','_p'),'width','_n')},_m,_next,_rd,_old),
    IF(_fn=3,LET(_yes,AND(${num('width')}=_n,${num('reservation')}=_p),
      lv_finish(${put('_s','width',0)},IF(_yes,lv_store(_m,_p,_n,_b),_m),_next,_rd,IF(_yes,${zero},${one}))),
      LET(_new,${cases('_fn',{0:'rv_add(_old,_v)',1:'_v',4:'rv_xor(_old,_v)',8:'rv_or(_old,_v)',
        12:'rv_and(_old,_v)',16:'IF(rv_lt(_old,_v,2147483648),_old,_v)',20:'IF(rv_lt(_old,_v,2147483648),_v,_old)',
        24:'IF(rv_lt(_old,_v,0),_old,_v)',28:'IF(rv_lt(_old,_v,0),_v,_old)'})},
        lv_finish(${put('_s','width',0)},lv_store(_m,_p,_n,_new),_next,_rd,_old)))))`)
  add('access',`_s,_m,_next,_rd,_a,_b,_off,_op,_f,_fn,LET(
    _addr,rv_addi(_a,_off),_va,lv_address(_addr),_n,2^MOD(_f,4),_store,_op=35,
    _wr,OR(_store,AND(_op=47,_fn<>2)),
    _tok,IF(LEFT(_addr,6)="000000",lv_translate(_s,_m,_va,IF(_wr,4,2)),"?"),
    IF(MOD(_va,_n),lv_trap(_s,_m,IF(_wr,6,4),_addr,FALSE),
    IF(_tok="?",lv_trap(_s,_m,IF(_wr,15,13),_addr,FALSE),LET(
      _p,lv_pa(_tok),_log,lv_mark(_m,_tok),
      IF(_p<${ram},lv_io(_s,_log,_next,_rd,_p,_n,_b,_f,_store),
      IF(_p>=${disk},lv_trap(_s,_m,IF(_wr,7,5),_addr,FALSE),
      IF(_op=47,lv_amo(_s,_log,_next,_rd,_p,_n,_b,_fn),
      IF(_store,LET(_u,IF(_p=${io+16},${set('_s','frame','RIGHT(_b,8)')},_s),
        _t,IF(AND(${num('width')},_p<${num('reservation')}+${num('width')},_p+_n>${num('reservation')}),
            ${put('_u','width',0)},_u),
        lv_finish(_t,lv_store(_log,_p,_n,_b),_next,0,${zero})),
        lv_finish(_s,_log,_next,_rd,IF(_n=8,lv_ram(_log,_p),lv_extend(lv_load(_log,_p,_n),_f,_n)))))))))))`)
  const end=(v,next='_next',rd='_rd')=>`lv_finish(_s,_m,${next},${rd},${v})`
  const link='rv_pack(INT(_next/4294967296),_next)'
  const imm='rv_word(BITAND(_i,4294963200))'
  const bad='lv_trap(_s,_m,2,rv_pack(0,_i),FALSE)'
  const normal={
    55:end(imm),23:end(`rv_add("000000"&${get('pc')},${imm})`),
    111:end(link,'_pc+IF(_i>=2147483648,-1048576,0)+BITAND(_i,1044480)+BITAND(INT(_i/512),2048)+BITAND(INT(_i/1048576),2046)'),
    103:end(link,'2*INT(lv_address(rv_addi(_a,_ii))/2)'),
    99:end(zero,'_pc+lv_branch(_a,_b,_f,_i)','0'),
    115:'lv_system(_s,_m,_next,_i,_f,_rs,_a,_rd)',
    15:end(zero,'_next','0')
  }
  add('execute',`_s,_m,_pc,_i,LET(_op,MOD(_i,128),_next,_pc+4,
    _rd,MOD(INT(_i/128),32),_f,MOD(INT(_i/4096),8),_rs,MOD(INT(_i/32768),32),
    _u,INT(_i/1048576),_ii,_u-IF(_u>=2048,4096,0),_ext,INT(_u/32),
    _a,${reg('_rs')},_b,${reg('MOD(_u,32)')},
    IF(OR(_op=19,_op=27,_op=51,_op=59),
      IF(AND(_op=19,_f=0),${end('rv_addi(_a,_ii)')},
        ${end('lv_alu(_a,IF(_op<32,rv_word(_ii),_b),_f,BITAND(_op,8),_ext,_op<32)')}),
    IF(OR(_op=3,_op=35,_op=47),
      lv_access(_s,_m,_next,_rd,_a,_b,IF(_op=3,_ii,IF(_op=35,_ii-MOD(_u,32)+_rd,0)),_op,_f,INT(_ext/4)),
      ${cases('_op',normal,bad)})))`)
  add('fetch',`_s,_m,LET(_pc,${num('pc')},_tok,lv_translate(_s,_m,_pc,8),
    IF(_tok="?",lv_trap(_s,_m,12,"000000"&${get('pc')},FALSE),
      lv_execute(_s,lv_mark(_m,_tok),_pc,lv_load(_m,lv_pa(_tok),4))))`)
  add('run',`_s,_m,LET(_pending,BITAND(lv_pending(_s),${low(0x304)}),
    IF(_pending,LET(_mode,${num('mode')},_u,${put('_s','idle',0)},
      IF(OR(_mode=0,AND(_mode=1,BITAND(${low(0x300)},2))),
        lv_trap(_u,_m,IF(BITAND(_pending,512),9,IF(BITAND(_pending,2),1,5)),${zero},TRUE),
        lv_fetch(_u,_m))),IF(${num('idle')},_s&"!"&_m,lv_fetch(_s,_m))))`)
  add('tick',`_state,LET(_base,lv_prefix(_state),_m,lv_log(_state),
    _s,${put('_base','time',num('time','_base')+'+1')},
    IF(AND(${num('notify')},${num('ready')},BITAND(${num('status')},4)),
      LET(_d,lv_dma(_s,_m),lv_run(lv_prefix(_d),lv_log(_d))),lv_run(_s,_m)))`)
  return names
}
