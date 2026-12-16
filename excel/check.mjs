import assert from 'node:assert/strict'
import fs from 'node:fs'
import {RV} from '../rv.mjs'
import {base,hex,mode,offset,slot,csrs,tail} from './core.mjs'
import {compile} from './compiler.mjs'
import {loop,burst} from './burst.mjs'
import {loopWords,fillCount} from './fill.mjs'
import {createHash} from 'node:crypto'
import {evaluate} from './evaluator.mjs'

const kernel = fs.readFileSync('outputs/rv/kernel.elf')
const model = compile(kernel)
const banner = '\nxv6 kernel is booting\n\n'

function compare(m, instructionCount, state, dirty) {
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
  const seen = new Set()
  for (let i=0; i<ram.length;) {
    const page = ram[i]==='@'
    assert(page || ram[i]==='#')
    const start = i+(page?6:9)
    const addr = Number.parseInt(ram.slice(i+1,start),16)*(page?4096:1)
    for (let j=addr;j<addr+(page?4096:8);j+=8) {
      assert(!seen.has(j))
      seen.add(j)
      assert.equal(ram.slice(start,start+16),dirty.get(j),hex(j))
    }
    i=start+16
  }
  assert.equal(seen.size,dirty.size)
}

function differential(spec,fast) {
  const functions = evaluate(spec,fast), cpu = new RV()
  const trace = createHash('sha256').update(spec.seed)
  let beforeFill, fused=0
  cpu.loadElf(kernel)
  const dirty = new Map()
  const code = new Map(spec.blocks.map(b=>[b.pc,b]))
  let state = spec.seed, calls=0, count=0
  compare(cpu,count,state,dirty)
  while (state.slice(0,8)!==spec.stop) {
    const block = code.get(Number(cpu.pc))
    assert(block && !block.unsupported,'unsupported PC '+hex(cpu.pc))
    const useFill = fast && block.fill
    if (useFill) { beforeFill=state; fused++ }
    state = functions.rv_next(state)
    trace.update('\n'+state)
    calls++
    const words = useFill ? fillCount : block.code.length
    for (let i=0;i<words;i++) {
      const word = useFill ? loopWords[i%loopWords.length] : block.code[i]
      const step = cpu.step()
      assert.equal(step.insn,word)
      assert(!step.trap)
      for (const {a} of step.stores) {
        const addr = a & ~7n
        dirty.set(Number(addr),hex(cpu.read(addr,8),16))
      }
    }
    count+=words
    compare(cpu,count,state,dirty)
    assert(count<=10000 && state.length<=32767)
  }
  assert.equal(cpu.output,banner)
  assert.equal(functions.rv_console(state),banner)
  assert.equal(functions.rv_next(state),state)
  assert.equal(fused,fast?1:0)
  assert.equal(count,4828)
  if (spec.width>1) {
    assert(calls<=2048)
    for (let i=calls;i<2048;i++) trace.update('\n'+state)
    console.log('Clock state SHA-256',trace.digest('hex'))
  }
  console.log(`ok width ${spec.width}, fill ${fast}: ${count} instructions, ${calls} dispatches, ${dirty.size} dirty words`)
  return {state,calls,functions,beforeFill}
}

const {state,calls,functions:f,beforeFill} = differential(model,true)
const slow = differential(model,false)
assert.equal(differential(compile(kernel,1),false).state,slow.state)
assert.equal(slow.calls-calls,575)
assert.equal(state.split('!')[0],slow.state.split('!')[0])

// A nonzero fill must affect the first and last words as well. A subsequent
// store overrides just that word. Reject the fast path on a dirty page,
// a partial fill or an imminent timer deadline.
const change = (s,reg,value) => s.slice(0,offset(reg)-1)+hex(value,16)+s.slice(offset(reg)+15)
const addr = parseInt(beforeFill.slice(offset(12)-1,offset(12)+15),16)
const pattern = 0xfeedfacecafebeefn
const painted = f.rv_next(change(beforeFill,14,pattern)).slice(tail-1)
for (let i=0;i<4096;i+=8) {
  assert.equal(f.rv_load(painted,addr+i,8),hex(pattern,16))
  assert.equal(f.rv_load(state.slice(tail-1),addr+i,8),hex(0,16))
}
const edited = f.rv_store(painted,addr+4,4,hex(123,16))
assert.equal(f.rv_load(edited,addr,8),'0000007BCAFEBEEF')
assert.equal(f.rv_load(edited,addr+8,8),hex(pattern,16))
for (const s of [change(beforeFill,13,4032),change(beforeFill,12,addr+8),
    change(beforeFill,slot(0x14d),4500),beforeFill+'#'+hex(addr)+hex(1,16)])
  assert.equal(f.rv_next(s),slow.functions.rv_next(s))
assert(model.blocks.every(b=>!b.unsupported))
assert.throws(()=>f.rv_next('DEADBEEF'+state.slice(8)),/Unknown PC/)
assert.throws(()=>f.rv_load(model.seed.slice(tail-1),base+3,4),/Invalid|#N\/A/)
assert.throws(()=>f.rv_store(model.seed.slice(tail-1),base+model.pageCount*4096,8,hex(0,16)),/#N\/A/)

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
for (let i=0; i<calls; i++) current=patched.rv_next(current)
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
