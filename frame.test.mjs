import assert from 'node:assert/strict'
import {packetBytes,unpackFrame} from './frame.mjs'
import {SIZE,adler} from './view/io.mjs'

const pixels = SIZE / 4, packet = Buffer.alloc(packetBytes(2)), rgba = Buffer.alloc(SIZE)
for (let i = 0; i < pixels; i++) {
  const index = i & 255
  packet[i] = index
  const color = [index, 255 - index, index ^ 123, 255]
  packet.set(color, pixels + index * 4)
  rgba.set(color, i * 4)
}
const sum = b => Number.parseInt(adler(b),16)
assert.deepEqual(unpackFrame(1,rgba,sum(rgba)),rgba)
const checksum = sum(packet)
assert.deepEqual(unpackFrame(2,packet,checksum),rgba)
packet[pixels + 1] ^= 1
assert.throws(() => unpackFrame(2,packet,checksum),/checksum/)
assert.throws(() => unpackFrame(2,packet.subarray(1),checksum),/Truncated/)
assert.throws(() => packetBytes(3),/version/)
console.log('ok RGBA and indexed mailbox, all palette entries, corruption and length checks')
