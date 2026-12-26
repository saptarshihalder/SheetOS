import {serial,csr,cp,read,low,write,num,put,get,zero,lit,cases} from './layout.mjs'
const status=0x80000003000de162n
const irq=0xaaa
const ms=read(0x300)
const invert=x=>`rv_xor(${x},${lit(-1)})`

export function system(add) {
  add('finish',`_s,_m,_next,_rd,_v,LET(
    _base,REPLACE(_s,1,26,DEC2HEX(_next,10)&${get('time')}&DEC2HEX(${num('ret')}+1,8)),
    IF(_rd,REPLACE(_base,29+16*_rd,16,_v),_base)&"!"&_m)`)
  add('address','_v,HEX2DEC(RIGHT(_v,10))')
  add('pending',`_s,BITAND(${low(0x344)},2)+
    IF(AND(BITAND(rv_hi(${read(0x30a)}),2147483648),rv_hi(${read(0x14d)})=0,
      ${num('time')}>=${low(0x14d)}),32,0)+
    IF(OR(${num('irq')},MID(_s,${(serial)},1)<>":"),IF(lv_claim(_s),512,0),0)`)
  add('trap',`_s,_m,_cause,_val,_irq,LET(
    _mode,${num('mode')},_super,AND(_mode<>3,BITAND(IF(_irq,${low(0x303)},${low(0x302)}),2^_cause)),
    _ms,${ms},_x,rv_lo(_ms),_vec,lv_address(IF(_super,${read(0x105)},${read(0x305)})),
    _pc,_vec-MOD(_vec,4)+IF(AND(_irq,MOD(_vec,4)=1),4*_cause,0),
    _stat,rv_pack(rv_hi(_ms),IF(_super,BITAND(_x,${0xffffffff-290})+16*BITAND(_x,2)+_mode*256,
      BITAND(_x,${0xffffffff-0x1888})+16*BITAND(_x,8)+_mode*2048)),
    _t,REPLACE(${write('_s',0x300,'_stat')},IF(_super,${cp(0x141)},${cp(0x341)}),48,
      "000000"&${get('pc')}&rv_pack(IF(_irq,2147483648,0),_cause)&_val),
    _u,REPLACE(${put('_t','pc','_pc')},27,2,IF(_super,"10","30")),
    ${put('_u','width',0)}&"!"&_m)`)
  const slot = Object.fromEntries(csr.map(n=>[n,cp(n)]))
  add('slot',`_n,${cases('_n',slot,0)}`)
  const aliases={
    256:`rv_and(${ms},${lit(status)})`,260:`rv_and(${read(0x304)},${read(0x303)})`,
    324:`rv_pack(0,BITAND(lv_pending(_s),${low(0x303)}))`,
    836:'rv_pack(0,lv_pending(_s))',769:lit(0x8000000000141101n),
    3072:`rv_pack(0,${num('time')})`,3073:`rv_pack(0,${num('time')})`,
    3074:`rv_pack(0,${num('ret')})`,3860:zero
  }
  add('cr',`_s,_n,_at,IF(AND(_at,_n<>836),MID(_s,_at,16),${cases('_n',aliases)})`)
  const updates={
    256:write('_s',0x300,`rv_or(rv_and(${ms},${lit(~status)}),rv_and(_v,${lit(status)}))`),
    260:write('_s',0x304,`rv_or(rv_and(${read(0x304)},${invert(read(0x303))}),rv_and(_v,${read(0x303)}))`),
    324:write('_s',0x344,`rv_and(_v,${lit(2)})`)
  }
  const masks={0x302:0xb3ff,0x303:irq,0x304:irq,0x30a:0xa000000000000000n,0x341:-2,0x141:-2,
    0x344:2,0x3b0:0x3fffffffffffffn}
  for(const [n,mask] of Object.entries(masks))
    updates[n]=write('_s',+n,`rv_and(_v,${lit(mask)})`)
  add('cw',`_s,_n,_at,_v,${cases('_n',updates,'REPLACE(_s,_at,16,_v)')}`)
  add('csr',`_s,_m,_next,_n,_f,_rs,_a,_rd,_i,LET(
    _kind,MOD(_f,4),_src,IF(_f>=5,rv_pack(0,_rs),_a),_at,lv_slot(_n),
    _wr,OR(_kind=1,_rs<>0),_priv,MOD(INT(_n/256),4),
    IF(OR(_kind=0,_priv>${num('mode')},AND(_wr,_n>=3072),
       AND(_at=0,NOT(OR(${Object.keys(aliases).map(n=>'_n='+n).join(',')})))),
      lv_trap(_s,_m,2,rv_pack(0,_i),FALSE),LET(
        _old,lv_cr(_s,_n,_at),_v,IF(_kind=1,_src,IF(_kind=2,rv_or(_old,_src),rv_and(_old,${invert('_src')}))),
        lv_finish(IF(_wr,lv_cw(_s,_n,_at,_v),_s),_m,_next,_rd,_old))))`)
  add('xret',`_s,_m,_sup,LET(_ms,${ms},_x,rv_lo(_ms),
    _to,IF(_sup,INT(BITAND(_x,256)/256),INT(BITAND(_x,6144)/2048)),
    _bits,IF(_sup,BITAND(_x,${0xffffffff-0x20122})+BITAND(_x,32)/16+32,
      BITAND(_x,IF(_to=3,${0xffffffff-0x1888},${0xffffffff-0x21888}))+BITAND(_x,128)/16+128),
    _t,${write('_s',0x300,'rv_pack(rv_hi(_ms),_bits)')},
    lv_finish(${put('_t','mode','_to')},_m,lv_address(IF(_sup,${read(0x141)},${read(0x341)})),0,${zero}))`)
  add('system',`_s,_m,_next,_i,_f,_rs,_a,_rd,IF(_f,lv_csr(_s,_m,_next,INT(_i/1048576),_f,_rs,_a,_rd,_i),
    IF(_i=115,lv_trap(_s,_m,8+${num('mode')},${zero},FALSE),
    IF(_i=1048691,lv_trap(_s,_m,3,"000000"&${get('pc')},FALSE),
    IF(AND(${num('mode')}>0,OR(_i=${0x10200073},AND(_i=${0x30200073},${num('mode')}=3))),
      lv_xret(_s,_m,_i=${0x10200073}),
    IF(AND(${num('mode')}>0,OR(_i=${0x10500073},BITAND(_i,${0xfe007fff})=${0x12000073})),
      lv_finish(IF(_i=${0x10500073},${put('_s','idle',1)},_s),_m,_next,0,${zero}),
      lv_trap(_s,_m,2,rv_pack(0,_i),FALSE))))))`)
}
