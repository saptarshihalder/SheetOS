// Static translation only. This file never steps the VM or consults a PC
// trace. A conditional branch in the ELF becomes an IF in the workbook.
import {createHash} from 'node:crypto'
import {elf} from '../elf.mjs'
import {specialize} from './fill.mjs'
import {base,csrs,excel,hex,library,literal,mode,offset,pageCount,reset,slot,tail} from './core.mjs'

const symbols = [
  'start','main','cpuid','mycpu','consoleinit','uartinit','printkinit',
  'printk','consputc','uartputc_sync','initlock','initsleeplock',
  'acquire','release','push_off','pop_off','holding',
  'kinit','kvminit','kvmmake','kalloc','memset'
]
const target = (pc,i) => (i & 127) === 0x6f
  ? pc + ((i>>31<<20) | (i&0xff000) | ((i>>>20&1)<<11) | ((i>>>21&1023)<<1))
  : pc + ((i>>31<<12) | ((i>>>7&1)<<11) | ((i>>>25&63)<<5) | ((i>>>8&15)<<1))

function partition(image, width) {
  const functions = symbols.map(image.symbol)
  // Assembly _entry has no st_size. Its end is the start of start.c.
  functions.push({name:'_entry',start:image.entry,size:image.symbol('start').start-image.entry})
  functions.sort((a,b)=>a.start-b.start)
  const labels = new Set(), blocks = []
  for (const {start,size} of functions) {
    for (let pc=start; pc < start+size; pc+=4) {
      const ins = image.word(pc), op = ins & 127
      if (op===0x63 || op===0x6f) labels.add(target(pc,ins))
    }
  }
  for (const {name,start,size} of functions) {
    let block
    for (let pc=start; pc < start+size; pc+=4) {
      if (!block || labels.has(pc) || block.code.length===width) {
        block = {pc, symbol:name, code:[]}
        blocks.push(block)
      }
      const ins = image.word(pc)
      block.code.push(ins)
      // End at stores too. Some engines expand repeated use of a string
      // LET binding instead of caching it, especially across nested writes.
      if ([0x23,0x2f,0x63,0x67,0x6f].includes(ins&127) || ins===0x30200073) block = null
    }
  }
  return blocks
}

const zero = literal(0)
const statusMask = 0x80000003000de162n
const logic = (op,a,b) => 'rv_'+op+'('+a+','+b+')'
const mask = (a,bits) => logic('and',a,literal(bits))

function translate(block) {
  // One LET binding per intermediate result. Only the last write to a
  // register is packed at exit. Operand reads use its most recent binding.
  const bindings = [], regs = new Map()
  const bind = expr => {
    const name = '_t'+bindings.length
    bindings.push(name+','+expr)
    return name
  }
  const get = reg => reg===0 ? zero : regs.get(reg) || `MID(_s,${offset(reg)},16)`
  const put = (reg,expr) => { if (reg) regs.set(reg,bind(expr)) }
  const csr = n => get(slot(n))
  let mem = `MID(_s,${tail},32767)`, next = '"'+hex(block.pc+4*block.code.length)+'"'

  // The early kernel runs without paging, asynchronous interrupts or
  // untrusted user code. Refuse other privileged operations at this boundary.
  function system(i,rd,rs,fun,index) {
    if (i===0x30200073) {
      const old = csr(0x300)
      next = `IF(AND(${get(mode)}=${literal(3)},BITAND(rv_lo(${old}),6144)=2048,${csr(0x180)}=${zero}),RIGHT(${csr(0x341)},8),NA())`
      put(slot(0x300),logic('or',mask(old,~0x21888n),`rv_pack(0,128+BITAND(rv_lo(${old}),128)/16)`))
      put(mode,literal(1))
      return true
    }
    const n = i>>>20, kind = fun&3, src = fun>=5 ? literal(rs) : get(rs)
    if (!kind) return false
    let old
    if (n===0xf14) old = zero // mhartid
    else if (n===0xc01) old = `rv_pack(0,HEX2DEC(MID(_s,9,8))+${index+1})`
    else if (n===0x100) old = mask(csr(0x300),statusMask)
    else if (n===0x104) old = logic('and',csr(0x304),csr(0x303))
    else if (csrs.includes(n)) old = csr(n)
    else return false
    put(rd,old)
    if (kind!==1 && rs===0) return true
    const v = kind===1 ? src : kind===2 ? logic('or',old,src)
      : logic('and',old,logic('xor',src,literal(-1)))
    if (n===0x100) put(slot(0x300),logic('or',mask(csr(0x300),~statusMask),mask(v,statusMask)))
    else if (n===0x104) put(slot(0x304),logic('and',csr(0x303),mask(v,0xaaa)))
    else if (n===0x180) put(slot(n),`IF(${v}=${zero},${zero},NA())`)
    else if (n===0x3a0) put(slot(n),`IF(${v}=${literal(15)},${v},NA())`)
    else if (csrs.includes(n)) {
      const masks = {0x341:~1n,0x302:0xb3ff,0x303:0xaaa,0x304:0xaaa,0x30a:0xa000000000000000n,0x3b0:0x3fffffffffffffn}
      put(slot(n),masks[n]===undefined ? v : mask(v,masks[n]))
    } else return false
    return true
  }

  for (const [index,i] of block.code.entries()) {
    const pc = block.pc+4*index, op = i&127, rd = i>>>7&31, f = i>>>12&7
    const rs = i>>>15&31, a = get(rs), b = get(i>>>20&31), top = i>>>25, imm = i>>20
    const storeImm = (i>>25<<5) | rd, sh = imm&63
    const address = delta => `rv_addr(${a},${delta})`
    const bin = {4:'xor',6:'or',7:'and'}[f]
    if (op===0x17) put(rd,literal(pc+(i&0xfffff000)))
    else if (op===0x37) put(rd,literal(i&0xfffff000))
    else if (op===0x13 && f===0) put(rd,imm ? `rv_addi(${a},${imm})` : a)
    else if (op===0x1b && f===0) put(rd,`rv_word(rv_lo(${a})+${imm})`)
    else if (op===0x13 && bin) put(rd,logic(bin,a,literal(imm)))
    else if (op===0x13 && f===1 && i>>>26===0) put(rd,`rv_sll(${a},${sh})`)
    else if (op===0x13 && f===5 && [0,16].includes(i>>>26)) put(rd,`rv_shr(${a},${sh},${i>>>30})`)
    else if (op===0x13 && f===3) put(rd,`IF(rv_lt(${a},${literal(imm)},0),${literal(1)},${zero})`)
    else if (op===0x33 && top===1 && f===3) put(rd,logic('mulhu',a,b))
    else if (op===0x33 && !top && bin) put(rd,logic(bin,a,b))
    else if (op===0x33 && !f && [0,1,32].includes(top)) put(rd,logic(top===0?'add':top===1?'mul':'sub',a,b))
    else if (op===0x63 && [0,1,4,5,6,7].includes(f)) {
      const take = f<=1 ? a+(f?'<>':'=')+b : `rv_lt(${a},${b},${f<6?2147483648:0})`
      const invert = f===5 || f===7
      next = `IF(${invert?'NOT('+take+')':take},"${hex(target(pc,i))}","${hex(pc+4)}")`
    } else if (op===0x6f || (op===0x67 && !f)) {
      next = op===0x6f ? '"'+hex(target(pc,i))+'"' : `DEC2HEX(BITAND(${address(imm)},4294967294),8)`
      put(rd,literal(pc+4))
    } else if (op===3 && [2,3,4,6].includes(f)) {
      const bytes = 1<<(f&3), read = `rv_load(${mem},${address(imm)},${bytes})`
      put(rd, f===3 ? read : f===2 ? `rv_word(HEX2DEC(${read}))` : `rv_pack(0,HEX2DEC(${read}))`)
    } else if (op===0x23 && f<=3) {
      mem = bind(`rv_store(${mem},${address(storeImm)},${1<<f},${b})`)
    } else if (op===0x2f && i>>>27===1 && f===2) {
      // AMOSWAP.W. The entire block is a single-hart data dependency.
      put(rd,`rv_word(HEX2DEC(rv_load(${mem},${address(0)},4)))`)
      mem = bind(`rv_store(${mem},${address(0)},4,${b})`)
    } else if (op===0x0f && !f) {
      // FENCE has no additional effect on this strictly ordered hart.
    } else if (op===0x73 && system(i,rd,rs,f,index)) {
      // CSR access or MRET.
    } else {
      // Reject unsupported blocks without publishing a partial result.
      block.unsupported = hex(pc)+' / '+hex(i)
      return excel('LAMBDA(_s,NA())')
    }
  }
  const parts = [next,`DEC2HEX(HEX2DEC(MID(_s,9,8))+${block.code.length},8)`]
  let start = 0
  for (let i=0; i<=mode+1; i++) {
    if (!regs.has(i) && i<=mode) continue
    if (i>start) parts.push(`MID(_s,${offset(start)},${16*(i-start)})`)
    if (i<=mode) parts.push(regs.get(i))
    start = i+1
  }
  parts.push(mem)
  const body = parts.join('&')
  return excel('LAMBDA(_s,'+(bindings.length?'LET('+bindings.join(',')+','+body+')':body)+')')
}

// Choose a named function before invoking it. Keep each CHOOSE below
// Excel's argument limit, including in the width-one differential test.
function dispatch(blocks, start=0) {
  const end = Math.min(start+160,blocks.length)
  const list = blocks.slice(start,end).map(b=>b.name).join(',')
  const selected = `CHOOSE(_index-${start},${list})(_state)`
  if (end===blocks.length) return selected
  return `IF(_index<=${end},${selected},${dispatch(blocks,end)})`
}

export function compile(bytes, width=12) {
  const image = elf(bytes), stop = image.symbol('kvmmap').start
  if (image.entry!==base || !Number.isInteger(width) || width<1 || width>16) throw Error('Invalid entry or block width')
  const blocks = partition(image,width), names = library()
  for (const b of blocks) {
    b.name = 'rv_block_'+hex(b.pc)
    names[b.name] = translate(b)
    if (width>1) specialize(image,b,names)
  }
  const select = `IF(_index=0,_state,${dispatch(blocks)})`
  const lookup = `IF(_pc="${hex(stop)}",0,MATCH(HEX2DEC(_pc),Blocks!$A$2:$A$${blocks.length+1},0))`
  let testByte
  const pages = {}
  for (const {start,data,size} of image.loads) {
    const at = data.indexOf('xv6 kernel is booting\n\0')
    if (at>=0) testByte = start-base+at
    if (start<base || start+size>base+4096*pageCount) throw Error('ELF does not fit')
    for (let i=0; i<data.length; i++) if (data[i]) {
      const addr = start-base+i
      const page = pages[addr>>>12] ??= Buffer.alloc(4096)
      page[addr%4096] = data[i]
    }
  }
  for (const [id,page] of Object.entries(pages)) pages[id] = page.swap64().toString('hex').toUpperCase()
  return {sha256:createHash('sha256').update(bytes).digest('hex'),names,blocks,pages,select,lookup,
    pageCount,seed:reset(image.entry),stop:hex(stop),width,tail,testByte}
}
