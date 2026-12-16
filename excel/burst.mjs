// RV32I throughput probe. Specialize a single basic block with a back edge.
// The only live input across iterations is SRAM[0]. x5 and x6 are both
// overwritten before being read again. The page is in register hex order.
import {excel} from './core.mjs'

export const loop = [
  ['00002283','lw x5, 0(x0)'],
  ['00D29313','slli x6, x5, 13'],
  ['0062C2B3','xor x5, x5, x6'],
  ['0112D313','srli x6, x5, 17'],
  ['0062C2B3','xor x5, x5, x6'],
  ['00529313','slli x6, x5, 5'],
  ['0062C2B3','xor x5, x5, x6'],
  ['00502023','sw x5, 0(x0)'],
  ['FE1FF06F','jal x0, -32']
]

export const burst = excel(`LAMBDA(_seed,_rounds,
  REDUCE(_seed,SEQUENCE(_rounds),LAMBDA(_page,_tick,LET(
    _a,HEX2DEC(LEFT(_page,8)),
    _b,BITXOR(_a,MOD(_a,524288)*8192),
    _c,BITXOR(_b,INT(_b/131072)),
    _d,BITXOR(_c,MOD(_c,134217728)*32),
    REPLACE(_page,1,8,DEC2HEX(_d,8))))))`)
