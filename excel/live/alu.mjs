import {zero,one,lit,choices} from './layout.mjs'

export function arithmetic(add) {
  // Restoring division. Keep the remainder and quotient as a pair of
  // registers throughout. The top bit lost to the shift is a carry.
  add('udiv',`_a,_b,IF(AND(rv_hi(_a)=0,rv_hi(_b)=0),
    LET(_x,rv_lo(_a),_y,rv_lo(_b),_q,INT(_x/_y),rv_pack(0,_x-_q*_y)&rv_pack(0,_q)),
    REDUCE(${zero}&_a,SEQUENCE(64),LAMBDA(_pair,_i,LET(
      _r,LEFT(_pair,16),_q,RIGHT(_pair,16),
      _t,rv_addi(rv_sll(_r,1),INT(rv_hi(_q)/2147483648)),
      _take,OR(rv_hi(_r)>=2147483648,NOT(rv_lt(_t,_b,0))),
      IF(_take,rv_sub(_t,_b),_t)&rv_addi(rv_sll(_q,1),IF(_take,1,0))))))`)
  add('div',`_a,_b,_f,_word,LET(
    _signed,MOD(_f,2)=0,_rem,_f>=6,
    _x,IF(_word,IF(_signed,rv_word(rv_lo(_a)),rv_pack(0,rv_lo(_a))),_a),
    _y,IF(_word,IF(_signed,rv_word(rv_lo(_b)),rv_pack(0,rv_lo(_b))),_b),
    _nx,AND(_signed,rv_hi(_x)>=2147483648),_ny,AND(_signed,rv_hi(_y)>=2147483648),
    IF(_y=${zero},IF(_rem,_x,${lit(-1)}),LET(
      _pair,lv_udiv(IF(_nx,rv_sub(${zero},_x),_x),IF(_ny,rv_sub(${zero},_y),_y)),
      _v,IF(_rem,LEFT(_pair,16),RIGHT(_pair,16)),
      IF(IF(_rem,_nx,_nx<>_ny),rv_sub(${zero},_v),_v))))`)
  add('muldiv',`_a,_b,_f,_word,IF(_f=0,rv_mul(_a,_b),
    IF(_f>=4,lv_div(_a,_b,_f,_word),LET(
      _h,rv_mulhu(_a,_b),_t,IF(AND(_f<>3,rv_hi(_a)>=2147483648),rv_sub(_h,_b),_h),
      IF(AND(_f=1,rv_hi(_b)>=2147483648),rv_sub(_t,_a),_t))))`)
  add('alu',`_a,_b,_f,_w,_ext,_imm,LET(
    _sub,AND(NOT(_imm),_ext=32),_ar,BITAND(_ext,32),
    _v,IF(AND(NOT(_imm),_ext=1),lv_muldiv(_a,_b,_f,_w),
    ${choices('_f',[
      'IF(_sub,rv_sub(_a,_b),rv_add(_a,_b))',
      'rv_sll(_a,MOD(rv_lo(_b),IF(_w,32,64)))',
      `IF(rv_lt(_a,_b,2147483648),${one},${zero})`,
      `IF(rv_lt(_a,_b,0),${one},${zero})`,
      'rv_xor(_a,_b)',
      'IF(_w,rv_shr(IF(_ar,rv_word(rv_lo(_a)),rv_pack(0,rv_lo(_a))),MOD(rv_lo(_b),32),_ar),rv_shr(_a,MOD(rv_lo(_b),64),_ar))',
      'rv_or(_a,_b)','rv_and(_a,_b)'
    ])}),IF(_w,rv_word(rv_lo(_v)),_v))`)
  add('branch',`_a,_b,_f,_i,IF(${choices('_f',[
    '_a=_b','_a<>_b','NA()','NA()','rv_lt(_a,_b,2147483648)','NOT(rv_lt(_a,_b,2147483648))',
    'rv_lt(_a,_b,0)','NOT(rv_lt(_a,_b,0))'])},
    IF(_i>=2147483648,-4096,0)+BITAND(_i,128)*16+BITAND(INT(_i/1048576),2016)+BITAND(INT(_i/128),30),4)`)
}
