import {base,excel,hex,literal,mode,offset,pageCount,slot} from './core.mjs'

// The pinned compiler emits 8 SDs, two ADDIs and BLTU for word_fill.
// Match machine words, never a symbol address or a measured trace. Enter
// only at the first SD. All 10 interior PCs retain ordinary semantics.
export const loopWords = [
  0x00e63023, 0x00e63423, 0x00e63823, 0x00e63c23, // sd a4, 0..24(a2)
  0x02e63023, 0x02e63423, 0x02e63823, 0x02e63c23, // sd a4, 32..56(a2)
  0xfc068693, 0x04060613, 0xfcd7ece3 // a3 -= 64, a2 += 64, bltu a5,a3,-40
]
export const fillCount = loopWords.length * 64

export function specialize(image,block,names) {
  if (block.code[0]!==loopWords[0] ||
      !loopWords.every((word,i)=>image.word(block.pc+i*4)===word)) return

  // The ordinary first SD remains the fallback for partial, misaligned,
  // previously written, out-of-range or interruptible fills.
  const original = 'rv_sd_'+hex(block.pc)
  names[original] = names[block.name]
  const r = n => `MID(_s,${offset(n)},16)`
  const exit = hex(block.pc+loopWords.length*4)
  names[block.name] = excel(`LAMBDA(_s,LET(
    _ptr,${r(12)},_addr,rv_lo(_ptr),_page,LEFT(RIGHT(_ptr,8),5),
    _end,HEX2DEC(MID(_s,9,8))+${fillCount},
    _can,AND(Timing!$B$24="ON",
      ${r(mode)}=${literal(1)},${r(slot(0x180))}=${literal(0)},
      ${r(slot(0x300))}=${literal(128)},${r(slot(0x3a0))}=${literal(15)},
      ${r(slot(0x3b0))}=${literal(0x3fffffffffffffn)},
      rv_lo(${r(slot(0x14d))})>_end,
      rv_hi(_ptr)=0,_addr>=${base},_addr<${base+pageCount*4096},MOD(_addr,4096)=0,
      ${r(13)}=${literal(4096)},${r(15)}=${literal(63)},
      IFERROR(FIND("#"&_page,_s),0)=0,IFERROR(FIND("@"&_page,_s),0)=0),
    IF(_can,"${exit}"&DEC2HEX(_end,8)&MID(_s,17,192)&rv_addi(_ptr,4096)&${literal(0)}
        &MID(_s,${offset(14)},32767)&"@"&_page&${r(14)},${original}(_s))))`)
  block.fill = true
}
