import assert from 'node:assert/strict'
import fs from 'node:fs'
import {RV,Fault} from '../rv.mjs'
import {readable} from './devices.mjs'
import {media,notice} from './dma.mjs'
import {elf} from '../elf.mjs'
import {base,hex,mode,offset,slot,csrs,tail} from './core.mjs'
import {compile} from './compiler.mjs'
import {loop,burst} from './burst.mjs'
import {loopWords,fillCount} from './fill.mjs'
import {createHash} from 'node:crypto'
import {evaluate} from './evaluator.mjs'

const expected = JSON.parse(fs.readFileSync(new URL('./trace.json',import.meta.url),'utf8'))
const kernel = fs.readFileSync('outputs/rv/kernel.elf')
const model = compile(kernel)
const disk = fs.readFileSync('outputs/rv/fs.img')
const banner = '\nxv6 kernel is booting\n\n'

function compare(m, instructionCount, state, dirty, unchanged=false) {
  const reg = n => state.slice(offset(n)-1,offset(n)+15)
  assert.equal(state.slice(0,8),hex(m.pc))
  assert.equal(state.slice(8,16),hex(m.instret))
  assert.equal(m.instret, BigInt(instructionCount))
  assert.equal(reg(mode),hex(m.mode,16))
  for (const [i,x] of m.x.entries()) assert.equal(reg(i),hex(x,16),'x'+i)
  for (const n of csrs) assert.equal(reg(slot(n)),hex(m.csr.get(n),16),'CSR '+hex(n))
  const [uart,ram] = state.slice(tail-1).split('!')
  const dev = m.dev.uart
  assert.equal(uart.slice(8,10),hex(dev.lcr,2))
  assert.equal(Buffer.from(uart.slice(16),'hex').toString(),m.output)
  if (unchanged) return // same overlay and no reference stores
  // Compare every device register, including those still at reset.
  const mmio = new Map(), words = new Map(), fills = new Map()
  for (let i=0; i<ram.length;) {
    const tag = ram[i]
    assert(['#','@','~'].includes(tag))
    const start = i+(tag==='@'?6:9), end = start+(tag==='~'?8:16)
    const addr = parseInt(ram.slice(i+1,start),16)
    const target = tag==='@'?fills:tag==='~'?mmio:words
    assert(!target.has(addr))
    target.set(addr,ram.slice(start,end))
    i=end
  }
  for (const addr of mmio.keys()) assert(readable.includes(addr))
  for (const addr of readable) {
    assert.equal(mmio.get(addr)??hex(0),hex(m.read(BigInt(addr),4)),hex(addr))
  }
  // A changed word overrides an earlier full-page pattern. Every dirty
  // address must be covered and every overlay record must be accounted for.
  let covered = fills.size*512
  for (const addr of words.keys()) if (!fills.has(addr>>>12)) covered++
  assert.equal(covered,dirty.size)
  for (const [addr,value] of dirty) {
    const actual = words.get(addr)??fills.get(addr>>>12)
    if (actual!==value) assert.equal(actual,value,hex(addr))
  }
}

function differential(spec,fast) {
  const functions = evaluate(spec,fast), cpu = new RV({disk})
  const trace = createHash('sha256').update(spec.seed)
  let beforeFill, first, firstCalls, fused=0
  cpu.loadElf(kernel)
  const dirty = new Map()
  const code = new Map(spec.blocks.map(b=>[b.pc,b]))
  let state = spec.seed, calls=0, count=0
  compare(cpu,count,state,dirty)
  while (fast ? !state.endsWith(notice) : state.slice(0,8)!==spec.shortStop) {
    const block = code.get(Number(cpu.pc))
    assert(block && !block.unsupported,'unsupported PC '+hex(cpu.pc))
    const previous = state
    state = functions.rv_next(state)
    const words = parseInt(state.slice(8,16),16)-count
    if (words===fillCount) {
      assert(fast && block.fill)
      beforeFill ??= previous
      fused++
    } else assert.equal(words,block.code.length)
    trace.update('\n'+state)
    calls++
    let wrote = false
    for (let i=0;i<words;i++) {
      const word = words===fillCount ? loopWords[i%loopWords.length] : block.code[i]
      const step = cpu.step()
      assert.equal(step.insn,word)
      assert(!step.trap)
      for (const {a} of step.stores) {
        wrote = true
        const addr = a & ~7n
        dirty.set(Number(addr),hex(cpu.read(addr,8),16))
      }
    }
    count+=words
    compare(cpu,count,state,dirty,!wrote && state.slice(tail-1)===previous.slice(tail-1))
    assert(count<=33000 && state.length<=32767)
    if (!first && state.slice(0,8)===spec.shortStop) {
      first=state
      firstCalls=calls
    }
  }
  assert.equal(cpu.output,banner)
  assert.equal(functions.rv_console(state),banner)
  assert.equal(functions.rv_next(state),state)
  assert.equal(fused,fast?12:0)
  assert.equal(count,fast?32303:4828)
  if (spec.width>1) {
    assert(calls<=spec.rows)
    for (let i=calls;i<spec.rows;i++) trace.update('\n'+state)
    const digest = trace.digest('hex')
    assert.equal(spec.rows,expected.rows)
    assert.equal(digest,expected.clockSha256[fast?'ON':'OFF'])
    console.log('Clock state SHA-256',digest)
  }
  console.log(`ok width ${spec.width}, fill ${fast}: ${count} instructions, ${calls} dispatches, ${dirty.size} dirty words, ${state.length} chars`)
  return {state,calls,functions,beforeFill,first,firstCalls,cpu,dirty}
}

const {state,calls,functions:f,beforeFill,first,firstCalls,cpu,dirty} = differential(model,true)
const slow = differential(model,false)
assert.equal(differential(compile(kernel,1),false).state,slow.state)
assert.equal(slow.calls-firstCalls,575)
assert.equal(first.split('!')[0],slow.state.split('!')[0])
assert.equal(firstCalls,2665)
assert.equal(calls,14369)

// A nonzero fill must affect the first and last words as well. A subsequent
// store overrides just that word. Reject the fast path on a dirty page,
// a partial fill or an imminent timer deadline.
const change = (s,reg,value) => s.slice(0,offset(reg)-1)+hex(value,16)+s.slice(offset(reg)+15)
const addr = parseInt(beforeFill.slice(offset(12)-1,offset(12)+15),16)
const pattern = 0xfeedfacecafebeefn
const painted = f.rv_next(change(beforeFill,14,pattern)).slice(tail-1)
for (let i=0;i<4096;i+=8) {
  assert.equal(f.rv_load(painted,addr+i,8),hex(pattern,16))
  assert.equal(f.rv_load(first.slice(tail-1),addr+i,8),hex(0,16))
}
const edited = f.rv_store(painted,addr+4,4,hex(123,16))
assert.equal(f.rv_load(edited,addr,8),'0000007BCAFEBEEF')
assert.equal(f.rv_load(edited,addr+8,8),hex(pattern,16))
for (const s of [change(beforeFill,13,4032),change(beforeFill,12,addr+8),
    change(beforeFill,slot(0x14d),4500),beforeFill+'#'+hex(addr)+hex(1,16)])
  assert.equal(f.rv_next(s),slow.functions.rv_next(s))
assert(model.blocks.every(b=>!b.unsupported))
assert.throws(()=>f.rv_next('DEADBEEF'+first.slice(8)),/Unknown PC/)
assert.throws(()=>f.rv_load(model.seed.slice(tail-1),base+3,4),/Invalid|#N\/A/)
assert.throws(()=>f.rv_store(model.seed.slice(tail-1),base+model.pageCount*4096,8,hex(0,16)),/#N\/A/)

// Probe the live tables without letting permission checks change the guest.
// Roll back even successful walks so each trial starts with the same A/D bits.
const mem = state.slice(tail-1)
function walk(s,va,kind) {
  let token = f.rv_request(s,va,kind)
  for (const size of [2**30,2**21,4096]) token=f.rv_walk(s,token,size)
  return token
}

function compareWalk(va,kind) {
  const bit = {r:2,w:4,x:8}[kind]
  cpu.begin()
  try {
    let pa
    try {
      pa = cpu.translate(BigInt(va),kind)
    } catch (e) {
      assert(e instanceof Fault && [12,13,15].includes(e.cause))
      assert.throws(()=>walk(state,va,bit),/#N\/A/)
      return
    }
    const token = walk(state,va,bit)
    assert.equal(token.slice(0,8),hex(pa))
    const writes = cpu.tx.stores
    assert.equal(writes.length,token.length===8?0:1)
    if (writes.length) {
      const [{a,v}] = writes
      assert.equal(token.slice(8),hex(a)+hex(v,16))
      const marked = f.rv_mark(state,token)
      assert.equal(f.rv_load(marked.slice(tail-1),Number(a),8),hex(v,16))
      assert.equal(walk(marked,va,bit),hex(pa))
    }
  } finally {
    cpu.abort()
  }
}

const trampoline = 2**38-4096
const addresses = [0,0x10000000,0x10001000,0xc002080,0xc201000,trampoline]
for (let i=0; i<64; i++) addresses.push(base+i*2**21+0x1234)
for (let i=0; i<16; i++) {
  const stack=trampoline-(i+1)*8192
  addresses.push(stack+4095,stack-1)
  assert.throws(()=>walk(state,stack-1,2),/#N\/A/)
  assert.equal(walk(state,stack,4).slice(0,8),hex(0x80297000+i*4096))
}
for (const addr of addresses) for (const kind of ['r','w','x']) compareWalk(addr,kind)
assert.throws(()=>walk(state,2**38,2),/#N\/A/)
assert.throws(()=>walk(change(state,slot(0x30a),0),trampoline,8),/#N\/A/)
assert.throws(()=>f.rv_iowrite(mem,0x10001050,hex(1,16)),/#N\/A/) // queue notification
assert.throws(()=>f.rv_ioread(mem,0x10001054),/#N\/A/)
assert.equal(f.rv_load(mem,model.proc+24,4),hex(4)) // RUNNING
assert.equal(f.rv_load(mem,model.proc+48,4),hex(1)) // pid
assert.equal(f.rv_ioread(mem,0x10001070),hex(15))
assert.equal(f.rv_ioread(mem,0x10001038),hex(8))
assert.equal(f.rv_ioread(mem,0x10001044),hex(1))
assert.equal(f.rv_load(mem,elf(kernel).symbol('cpus').start,8),hex(model.proc,16))
assert.equal(cpu.x[2]>>12n,0x3fffffdn)
assert.equal(cpu.csr.get(0x105),BigInt(elf(kernel).symbol('kernelvec').start))
console.log('ok '+addresses.length*3+' Sv39 access checks, PTE writebacks, PLIC, virtqueue and PID 1')

// A synthetic root leaf exercises 1 GiB mappings, malformed superpages,
// unsupported upper address bits and execute permission independently of
// xv6's two lower levels. Remapping a compiled instruction page must fail.
const root = Number(cpu.csr.get(0x180)&0xfffffn)*4096
const rootLeaf = pte => state.slice(0,tail-1)+f.rv_store(mem,root+16,8,hex(pte,16))
assert.equal(walk(rootLeaf(0x2000004b),base+0x202040,8),hex(base+0x202040))
for (const pte of [0x2000044b,0x20000045,0x2000005b,0x20000047,0x100000000000004bn]) {
  assert.throws(()=>walk(rootLeaf(pte),base,8),/#N\/A/)
}
const remapped = rootLeaf(0x0000004b)
assert.throws(()=>f.rv_next(hex(elf(kernel).symbol('procinit').start)+remapped.slice(8,-notice.length)),/#N\/A/)

// Service the guest's real notification separately from the next fetch.
// Compare response bytes, used ring, status, pending interrupt and every
// other dirty word, including any changes outside the DMA target.
assert.equal(cpu.dev.virt.notify,true)
const rom = media(disk)
const bus = f.rv_dma(state,rom)
assert.equal(bus.B28,2)
assert.equal(bus.B166,'10203040')
assert.equal(bus.B167,65536)
assert.equal(bus.B168,1025)
assert.equal(bus.B169,1)
cpu.begin()
cpu.service()
for (const {a} of cpu.commit().stores) {
  const word = a&~7n
  dirty.set(Number(word),hex(cpu.read(word,8),16))
}
assert.equal(cpu.dev.virt.notify,false)
assert.equal(cpu.dev.virt.last,bus.B165)
assert.equal(cpu.dev.virt.irq,bus.B169)
assert(bus.B164.length<=32767)
compare(cpu,32303,bus.B164,dirty)
const transferred = createHash('sha256').update(bus.B164).digest('hex')
assert.equal(transferred,expected.dmaSha256)
console.log('ok superblock DMA',bus.B18.toString(16),bus.B164.length,'chars',transferred)
// Change only the on-disk magic. The new value must come back through RAM.
const changedDisk = Buffer.from(disk.subarray(0,4096))
changedDisk.writeUInt32LE(0x89abcdef,1024)
const patch = f.rv_dma(state,media(changedDisk))
assert.equal(patch.B166,'89ABCDEF')
assert.equal(patch.B167,bus.B167)
assert.equal(f.rv_dma(first,rom).B164,'')
for (const [addr,size,value] of [
  [bus.B13+8,8,7], // read would cross the end of the embedded medium
  [bus.B13,4,1], // write request
  [bus.B12+14,2,bus.B11], // cyclic chain
  [bus.B17+12,2,1], // data buffer not writable
  [bus.B17,8,base+model.pageCount*4096], // destination outside RAM
  [bus.B17+8,4,512], // short buffer
  [bus.B6+4,2,8] // invalid descriptor index
]) {
  const modified = state.slice(0,tail-1)+f.rv_store(bus.B4,addr,size,hex(value,16))+notice
  assert.throws(()=>f.rv_dma(modified,rom),/#N\/A/)
}

// Perturb the ELF data, without changing the instructions, and ensure the
// formula UART displays the altered byte. There is no stored console trace.
const changed = Buffer.from(kernel)
const at = changed.indexOf(Buffer.from('xv6 kernel is booting\n\0'))
assert(at>0)
changed[at] = 88
const other = compile(changed)
assert.deepEqual(other.names,model.names)
const patched = evaluate(other)
let current = other.seed
for (let i=0; i<firstCalls; i++) current=patched.rv_next(current)
assert.equal(f.rv_console(current),banner.replace('x','X'))

const inputs = [0n,1n,0xffffffffn,0x100000000n,0x123456789abcdef0n,1n<<63n,-1n,-2n]
for (const a of inputs) {
  const h = hex(a,16), u = BigInt.asUintN(64,a), s = BigInt.asIntN(64,a)
  for (const b of inputs) {
    const j = hex(b,16)
    assert.equal(f.rv_add(h,j),hex(a+b,16))
    assert.equal(f.rv_sub(h,j),hex(a-b,16))
    assert.equal(f.rv_mul(h,j),hex(a*b,16))
    assert.equal(f.rv_mulhu(h,j),hex(u*BigInt.asUintN(64,b)>>64n,16))
    assert.equal(f.rv_lt(h,j,0),u<BigInt.asUintN(64,b))
    assert.equal(f.rv_lt(h,j,2147483648),s<BigInt.asIntN(64,b))
  }
  for (let n=0; n<64; n++) {
    assert.equal(f.rv_sll(h,n),hex(u<<BigInt(n),16))
    assert.equal(f.rv_shr(h,n,0),hex(u>>BigInt(n),16))
    assert.equal(f.rv_shr(h,n,1),hex(s>>BigInt(n),16))
  }
}
console.log('ok formula evaluator: exact RV64 limbs, branch dispatch, REDUCE and altered ROM')

// Independently decode and run the probe words. In particular, SLLI must
// truncate to XLEN=32 before the next logical shift.
const run = evaluate({...model,names:{...model.names,rv_burst:burst}}).rv_burst
const page = '00000001'+'0'.repeat(8184)
const x = new Uint32Array(32)
let memory = 1, pc = 0
for (let n=1;n<=32767;n++) {
  for (let j=0;j<loop.length;j++) {
    assert.equal(pc,j*4)
    const word = parseInt(loop[j][0],16), rd=word>>>7&31, rs=word>>>15&31, rt=word>>>20&31
    pc+=4
    switch (word&127) {
      case 3: assert.equal(word,0x2283); x[rd]=memory; break
      case 0x13: x[rd]=(word>>>12&7)===1 ? x[rs]<<rt : x[rs]>>>rt; break
      case 0x33: x[rd]=x[rs]^x[rt]; break
      case 0x23: assert.equal(word,0x502023); memory=x[rt]; break
      case 0x6f: pc+=((word>>31<<20)|(word&0xff000)|((word>>>20&1)<<11)|((word>>>21&1023)<<1))-4; break
      default: throw Error('Invalid probe instruction')
    }
  }
  assert.equal(pc,0)
  if ([1,64,256,1024,4096,16384,32767].includes(n)) {
    assert.equal(run(page,n),hex(memory)+page.slice(8))
  }
}
console.log('ok RV32I probe, 32767 iterations, final word '+hex(memory))
