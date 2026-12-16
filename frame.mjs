// Guest mailbox. The bank stride stays constant for existing RGBA clients.
// Even a palette-only change is covered by the indexed packet's checksum.
import {W,H,SIZE,adler} from './view/io.mjs'

export function packetBytes(version) {
  if (version === 1) return SIZE
  if (version === 2) return W * H + 256 * 4
  throw Error('Unknown guest framebuffer version ' + version)
}

export function unpackFrame(version, packet, checksum) {
  if (packet.length !== packetBytes(version)) throw Error('Truncated guest frame')
  if (adler(packet) !== checksum.toString(16).padStart(8,'0')) throw Error('Guest frame checksum mismatch')
  if (version === 1) return packet

  const rgba = Buffer.allocUnsafe(SIZE)
  for (let i = 0; i < W * H; i++) {
    const at = W * H + packet[i] * 4
    for (let j = 0; j < 4; j++) rgba[i * 4 + j] = packet[at + j]
  }
  return rgba
}
