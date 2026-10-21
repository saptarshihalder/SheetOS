import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {math,lit} from './f.mjs'
import {RV} from './rv.mjs'

export const decode=`
_op,MOD(_i,128),_fun,MOD(QUOTIENT(_i,4096),8),_fun7,QUOTIENT(_i,33554432),_dst,MOD(QUOTIENT(_i,128),32),
_ii,_sx(QUOTIENT(_i,1048576),12),_sh,MOD(_lo(_z),64),_shi,MOD(QUOTIENT(_i,1048576),64),_word,OR(_op=27,_op=59),
_wa,_mk(_lo(_a),IF(_lo(_a)>=2147483648,4294967295,0)),_wz,_mk(_lo(_z),IF(_lo(_z)>=2147483648,4294967295,0)),
_aa,IF(_word,_wa,_a),_zz,IF(_word,_wz,_z),_shamt,IF(_word,MOD(_sh,32),_sh),_simm,IF(_word,MOD(_shi,32),_shi),
_sextword,LAMBDA(_v,_mk(_lo(_v),IF(_lo(_v)>=2147483648,4294967295,0))),
_immu,_sx(_i-MOD(_i,4096),32),
_immb,_sx(QUOTIENT(_i,2147483648)*4096+MOD(QUOTIENT(_i,128),2)*2048+MOD(QUOTIENT(_i,33554432),64)*32+MOD(QUOTIENT(_i,256),16)*2,13),
_immj,_sx(QUOTIENT(_i,2147483648)*1048576+MOD(QUOTIENT(_i,4096),256)*4096+MOD(QUOTIENT(_i,1048576),2)*2048+MOD(QUOTIENT(_i,2097152),1024)*2,21),
_branch,SWITCH(_fun,0,_eq(_a,_z),1,NOT(_eq(_a,_z)),4,_slt(_a,_z),5,NOT(_slt(_a,_z)),6,_lt(_a,_z),7,NOT(_lt(_a,_z)),FALSE),
_val,SWITCH(_op,
55,_immu,23,_add(_pc,_immu),111,_add(_pc,"4~0"),103,_add(_pc,"4~0"),
19,SWITCH(_fun,0,_add(_a,_ii),2,_mk(IF(_slt(_a,_ii),1,0),0),3,_mk(IF(_lt(_a,_ii),1,0),0),4,_xor(_a,_ii),6,_or(_a,_ii),7,_and(_a,_ii),1,_shl(_a,_shi),5,IF(QUOTIENT(_i,67108864)=16,_sar(_a,_shi),_shr(_a,_shi)),"0~0"),
27,_sextword(SWITCH(_fun,0,_add(_a,_ii),1,_shl(_a,MOD(_shi,32)),5,IF(_fun7=32,_sar(_wa,MOD(_shi,32)),_shr(_mk(_lo(_a),0),MOD(_shi,32))),"0~0")),
51,IF(_fun7=1,SWITCH(_fun,0,_mul(_a,_z),1,_mhs(_a,_z),2,_mhsu(_a,_z),3,_mhu(_a,_z),4,_sdiv(_a,_z),5,_div(_a,_z),6,_srem(_a,_z),7,_rem(_a,_z)),SWITCH(_fun,0,IF(_fun7=32,_sub(_a,_z),_add(_a,_z)),1,_shl(_a,_sh),2,_mk(IF(_slt(_a,_z),1,0),0),3,_mk(IF(_lt(_a,_z),1,0),0),4,_xor(_a,_z),5,IF(_fun7=32,_sar(_a,_sh),_shr(_a,_sh)),6,_or(_a,_z),7,_and(_a,_z))),
59,_sextword(IF(_fun7=1,SWITCH(_fun,0,_mul(_wa,_wz),4,_sdiv(_wa,_wz),5,_div(_mk(_lo(_a),0),_mk(_lo(_z),0)),6,_srem(_wa,_wz),7,_rem(_mk(_lo(_a),0),_mk(_lo(_z),0)),"0~0"),SWITCH(_fun,0,IF(_fun7=32,_sub(_wa,_wz),_add(_wa,_wz)),1,_shl(_wa,MOD(_sh,32)),5,IF(_fun7=32,_sar(_wa,MOD(_sh,32)),_shr(_mk(_lo(_a),0),MOD(_sh,32))),"0~0"))),"0~0"),
_next,SWITCH(_op,111,_add(_pc,_immj),103,_and(_add(_a,_ii),"4294967294~4294967295"),99,IF(_branch,_add(_pc,_immb),_add(_pc,"4~0")),_add(_pc,"4~0")),
_valid,SWITCH(_op,55,TRUE,23,TRUE,111,TRUE,103,_fun=0,99,OR(_fun=0,_fun=1,_fun>=4),19,IF(_fun=1,QUOTIENT(_i,67108864)=0,IF(_fun=5,OR(QUOTIENT(_i,67108864)=0,QUOTIENT(_i,67108864)=16),TRUE)),27,OR(_fun=0,AND(_fun=1,_fun7=0),AND(_fun=5,OR(_fun7=0,_fun7=32))),51,OR(_fun7=0,_fun7=1,AND(_fun7=32,OR(_fun=0,_fun=5))),59,OR(AND(_fun7=0,OR(_fun=0,_fun=1,_fun=5)),AND(_fun7=32,OR(_fun=0,_fun=5)),AND(_fun7=1,OR(_fun=0,_fun>=4))),FALSE),
IF(NOT(_valid),"TRAP~2",IF(MOD(_lo(_next),4)<>0,"TRAP~0",IF(_dst=0,"0~0",_val)&"|"&_next))`.replace(/\n/g,'')

export const formula=(i,a,b,pc=0x80000000n)=>`=LET(${math},_i,${i>>>0},_a,${lit(a)},_z,${lit(b)},_pc,${lit(pc)},${decode})`
export function cases(){
  const out=[],r=(o,f,f7=0)=>(f7<<25)|(2<<20)|(1<<15)|(f<<12)|(3<<7)|o,im=(o,f,imm)=>((imm&4095)<<20)|(1<<15)|(f<<12)|(3<<7)|o,pair=x=>lit(x).slice(1,-1)
  const add=(name,ins,a,b)=>{const m=new RV({ram:1<<20,disk:1<<20});m.x[1]=BigInt.asUintN(64,a);m.x[2]=BigInt.asUintN(64,b);let expected;try{m.execute(ins>>>0);expected=pair(m.x[3])+'|'+pair(m.pc)}catch(e){expected='TRAP~'+e.cause}out.push({name,i:ins>>>0,a:a.toString(),b:b.toString(),expected,formula:formula(ins,a,b)})}
  const values=[[0n,0n],[-1n,3n],[0x8000000000000000n,-1n],[0x123456789abcdef0n,33n]]
  for(const [a,b] of values){for(let f=0;f<8;f++){add(`alu ${f}/${a}`,r(0x33,f),a,b);add(`muldiv ${f}/${a}`,r(0x33,f,1),a,b)}for(const f of [0,5])add(`signed ${f}/${a}`,r(0x33,f,32),a,b);for(const f of [0,1,5])add(`word ${f}/${a}`,r(0x3b,f),a,b);for(const f of [0,4,5,6,7])add(`word muldiv ${f}/${a}`,r(0x3b,f,1),a,b)}
  for(const imm of [-2048,-1,0,1,2047])for(const f of [0,2,3,4,6,7])add(`immediate ${f}/${imm}`,im(0x13,f,imm),0x123456789abcdef0n,0n)
  add('illegal',0xffffffff,0n,0n);add('zero register',0x13,0n,0n);return out
}
export function tests(){for(const c of cases()){assert(c.formula.length<50000);assert(!c.expected.includes('undefined'))}return cases().length}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){if(process.argv[2]==='test')console.log(`ok ${tests()} instruction fixtures (reference oracle)`);if(process.argv[2]==='emit')console.log(JSON.stringify({decode,cases:cases().map(({formula,...c})=>c)}))}
