// Read the unstripped, little-endian RISC-V ELF64 images from build.mjs.
import assert from 'node:assert/strict'

export function elf(bytes) {
  const u16 = p => bytes.readUInt16LE(p), u32 = p => bytes.readUInt32LE(p)
  function u64(p) {
    const n = Number(bytes.readBigUInt64LE(p))
    assert(Number.isSafeInteger(n))
    return n
  }
  assert.equal(u32(0),0x464c457f)
  assert.equal(u16(4),0x0102)
  assert.equal(u16(18),243)
  const loads = []
  for (let i=0, p=u64(32); i<u16(56); i++, p+=u16(54)) {
    if (u32(p) !== 1) continue
    const start = u64(p+16), offset = u64(p+8), size = u64(p+32)
    assert(offset + size <= bytes.length && size <= u64(p+40))
    loads.push({start, data:bytes.subarray(offset,offset+size), size:u64(p+40)})
  }
  const table = new Map()
  const section = i => u64(40) + i * u16(58)
  for (let i=0; i<u16(60); i++) {
    const h = section(i)
    if (u32(h+4) !== 2) continue
    const strings = u64(section(u32(h+40))+24), stride = u64(h+56)
    assert(stride >= 24)
    for (let p=u64(h+24), end=p+u64(h+32); p<end; p+=stride) {
      if (!u16(p+6) || !u32(p)) continue
      const begin = strings + u32(p), name = bytes.toString('utf8',begin,bytes.indexOf(0,begin))
      if (!name.startsWith('.')) table.set(name,{start:u64(p+8),size:u64(p+16),name})
    }
  }
  function symbol(name) {
    const sym = table.get(name)
    if (!sym) throw Error('Missing ELF symbol ' + name)
    return sym
  }
  function word(pc) {
    const segment = loads.find(l => pc >= l.start && pc+4 <= l.start+l.data.length)
    if (!segment || pc % 4) throw Error('Invalid instruction address ' + pc.toString(16))
    return segment.data.readUInt32LE(pc-segment.start)
  }
  return {entry:u64(24),loads,word,symbol}
}
