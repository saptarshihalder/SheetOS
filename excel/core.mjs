// The workbook stores integers as 16 hex digits, high limb first. Arithmetic
// never gives Excel a whole RV64 integer as a floating point number.
import {paging} from './paging.mjs'
import {devices} from './devices.mjs'

export const base = 0x80000000
export const pageCount = 2048
export const hex = (x,n=8) => BigInt.asUintN(4*n,BigInt(x)).toString(16).toUpperCase().padStart(n,'0')
export const literal = x => '"'+hex(x,16)+'"'
export const csrs = [0x300,0x341,0x180,0x302,0x303,0x304,0x3b0,0x3a0,0x30a,0x306,0x14d,0x105]
export const slot = csr => {
  if (!csrs.includes(csr)) throw Error('Unsupported CSR ' + csr.toString(16))
  return 32+csrs.indexOf(csr)
}
export const mode = 32+csrs.length
export const offset = reg => 17+16*reg // Excel string indices start at 1.
export const tail = offset(mode+1)
export function reset(entry) {
  const registers = Array(mode+1).fill(0)
  registers[mode] = 3
  registers[slot(0x14d)] = -1
  // Eight UART bytes (LSR=0x60), transmitted hex, !, then dirty RAM words.
  return hex(entry)+hex(0)+registers.map(x=>hex(x,16)).join('')+'0000600000000000!'
}

// Excel uses future-function prefixes and parameter namespaces in OOXML.
// Local names always begin with an underscore, including LET bindings.
export function excel(source) {
  const formula = source.replace(/\s+/g,'')
    .replace(/\b(LET|LAMBDA|REDUCE|SEQUENCE|BITAND|BITXOR|BITOR)\(/g,'_xlfn.$1(')
    .replace(/\b(_[a-z]\w*)\b(?!\.)/g,'_xlpm.$1')
  if (formula.length > 8192) throw Error('Formula exceeds Excel limit: '+formula.slice(0,120))
  return formula
}

export function library() {
  const f = {}
  const add = (name,body) => { f['rv_'+name] = excel('LAMBDA('+body+')') }
  paging(add)
  devices(add)
  add('lo','_v,HEX2DEC(RIGHT(_v,8))')
  add('hi','_v,HEX2DEC(LEFT(_v,8))')
  add('pack','_h,_l,DEC2HEX(MOD(_h,4294967296),8)&DEC2HEX(MOD(_l,4294967296),8)')
  add('word','_n,LET(_l,MOD(_n,4294967296),rv_pack(IF(_l>=2147483648,-1,0),_l))')
  add('add','_a,_b,LET(_l,rv_lo(_a)+rv_lo(_b),rv_pack(rv_hi(_a)+rv_hi(_b)+INT(_l/4294967296),_l))')
  add('addi','_a,_i,LET(_l,rv_lo(_a)+_i,rv_pack(rv_hi(_a)+INT(_l/4294967296),_l))')
  add('sub','_a,_b,LET(_l,rv_lo(_a)-rv_lo(_b),rv_pack(rv_hi(_a)-rv_hi(_b)+INT(_l/4294967296),_l))')
  for (const op of ['and','or','xor']) {
    const bit = 'BIT'+op.toUpperCase()
    add(op,'_a,_b,rv_pack('+bit+'(rv_hi(_a),rv_hi(_b)),'+bit+'(rv_lo(_a),rv_lo(_b)))')
  }
  add('lt',`_a,_b,_sign,LET(
    _x,BITXOR(rv_hi(_a),_sign),_y,BITXOR(rv_hi(_b),_sign),
    IF(_x=_y,rv_lo(_a)<rv_lo(_b),_x<_y))`)
  // Four base-65536 limbs. Each partial sum fits well below 2^53.
  add('mul',`_a,_b,LET(
    _al,rv_lo(_a),_bl,rv_lo(_b),_ah,rv_hi(_a),_bh,rv_hi(_b),
    _u,MOD(_al,65536),_v,INT(_al/65536),_w,MOD(_bl,65536),_z,INT(_bl/65536),
    _p,_u*_w,_q,_v*_w+_u*_z+INT(_p/65536),
    _h,_v*_z+INT(_q/65536)+MOD(_ah,65536)*_w+MOD(_bh,65536)*_u,
    _cross,INT(_ah/65536)*_w+INT(_bh/65536)*_u+MOD(_ah,65536)*_z+MOD(_bh,65536)*_v,
    rv_pack(_h+MOD(_cross,65536)*65536,MOD(_p,65536)+MOD(_q,65536)*65536))`)
  const limbs = []
  for (const operand of ['_a','_b']) for (let i=0; i<4; i++)
    limbs.push(operand+i+',HEX2DEC(MID('+operand+','+(13-4*i)+',4))')
  for (let n=0; n<=6; n++) {
    const terms = n ? ['INT(_p'+(n-1)+'/65536)'] : []
    for (let i=0; i<=3; i++) if (n-i>=0 && n-i<=3) terms.push('_a'+i+'*_b'+(n-i))
    limbs.push('_p'+n+','+terms.join('+'))
  }
  add('mulhu',`_a,_b,LET(${limbs.join(',')},
    rv_pack(_p6,MOD(_p4,65536)+MOD(_p5,65536)*65536))`)
  add('sll',`_a,_n,LET(_h,rv_hi(_a),_l,rv_lo(_a),
    IF(_n<32,rv_pack(MOD(_h,2^(32-_n))*2^_n+INT(_l/2^(32-_n)),MOD(_l,2^(32-_n))*2^_n),
    rv_pack(MOD(_l,2^(64-_n))*2^(_n-32),0)))`)
  add('shr',`_a,_n,_arith,LET(_raw,rv_hi(_a),_l,rv_lo(_a),
    _h,_raw-IF(AND(_arith,_raw>=2147483648),4294967296,0),
    IF(_n<32,rv_pack(INT(_h/2^_n),INT(_l/2^_n)+MOD(_h,2^_n)*2^(32-_n)),
    rv_pack(IF(_h<0,-1,0),INT(_h/2^(_n-32)))))`)

  // A ROM page is one 8192-character cell, 512 little-endian words
  // represented as register values. The overlay has one #address/value per
  // dirty word. @page/value means the entire page was filled with one
  // pattern. Later single-word overrides take precedence over a page fill.
  add('addr',`_a,_off,IF(rv_hi(_a)=0,rv_lo(_a)+_off,NA())`)
  add('tag','_a,"#"&DEC2HEX(_a-MOD(_a,8),8)')
  add('read',`_m,_a,IF(AND(_a>=268435456,_a<268435464),LEFT(_m,16),
    IF(OR(_a<${base},_a>=${base+pageCount*4096}),NA(),
    LET(_pos,IFERROR(FIND(rv_tag(_a),_m),0),_r,_a-${base},
    IF(_pos>0,MID(_m,_pos+9,16),
       LET(_fill,IFERROR(FIND("@"&LEFT(DEC2HEX(_a,8),5),_m),0),
         IF(_fill>0,MID(_m,_fill+6,16),
           MID(INDEX(Pages!$B$2:$B$${pageCount+1},1+INT(_r/4096)),1+16*INT(MOD(_r,4096)/8),16)))))))`)
  add('load',`_m,_a,_n,IF(MOD(_a,_n)<>0,NA(),
    IF(AND(_a<${base},_n=4),rv_ioread(_m,_a),MID(rv_read(_m,_a),17-2*(MOD(_a,8)+_n),2*_n)))`)
  add('store',`_m,_a,_n,_v,IF(MOD(_a,_n)<>0,NA(),
    IF(AND(_a<${base},_n=4),rv_iowrite(_m,_a,_v),LET(_old,rv_read(_m,_a),_new,REPLACE(_old,17-2*(MOD(_a,8)+_n),2*_n,RIGHT(_v,2*_n)),
    IF(_a<${base},
      IF(_n<>1,NA(),IF(AND(_a=268435456,HEX2DEC(MID(_old,9,2))<128),
        REPLACE(_m,FIND("!",_m),0,RIGHT(_v,2)),REPLACE(_m,1,16,_new))),
      LET(_key,rv_tag(_a),_pos,IFERROR(FIND(_key,_m),0),
        IF(_pos=0,_m&_key&_new,REPLACE(_m,_pos+9,16,_new)))))))`)
  add('console',`_s,LET(_p,${tail+16},_size,FIND("!",_s)-_p,
    IF(_size=0,"",REDUCE("",SEQUENCE(_size/2),
      LAMBDA(_txt,_i,_txt&CHAR(HEX2DEC(MID(_s,_p+2*(_i-1),2)))))))`)
  return f
}
