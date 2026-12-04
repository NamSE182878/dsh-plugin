// Free dry-run provider: placeholder media with the right shape, no key, no network.
// Every asset it makes is tagged provider "mock" so compliance_check refuses to publish it.
import zlib from 'node:zlib'

export const MOCK_INFO = Object.freeze({ provider: 'mock', model: 'mock', license: 'placeholder', commercialUse: false, mock: true })

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

/** Distinct, calm colour per scene number. */
export function sceneColor(index) {
  const hue = ((Number(index) || 0) * 67) % 360
  const f = (n) => {
    const k = (n + hue / 30) % 12
    return Math.round(255 * (0.55 - 0.25 * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
  }
  return [f(0), f(8), f(4)]
}

/**
 * Solid-colour RGB PNG with a darker band in the middle third (so pan/zoom is visible).
 * @returns {Buffer}
 */
export function placeholderPng(width, height, [r, g, b]) {
  if (!(width > 0 && height > 0 && width <= 4096 && height <= 4096)) throw new RangeError('bad size')
  const rowLen = 1 + width * 3
  const light = Buffer.alloc(rowLen); const dark = Buffer.alloc(rowLen)
  for (let x = 0; x < width; x++) {
    light.set([r, g, b], 1 + x * 3)
    dark.set([r >> 1, g >> 1, b >> 1], 1 + x * 3)
  }
  const rows = []
  for (let y = 0; y < height; y++) rows.push(y > height / 3 && y < (2 * height) / 3 ? dark : light)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Read width/height from a PNG header (used by review checks too). */
export function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('ascii', 12, 16) !== 'IHDR') return null
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

/** Rough speaking time for Vietnamese text: ~3.2 syllables per second, plus a short breath. */
export function estimateSpeechSeconds(text) {
  const syllables = String(text ?? '').trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round((syllables / 3.2 + 0.4) * 10) / 10)
}

/** 16-bit mono PCM WAV of silence. */
export function silentWav(seconds, sampleRate = 24000) {
  const samples = Math.round(seconds * sampleRate)
  const data = samples * 2
  const h = Buffer.alloc(44)
  h.write('RIFF', 0); h.writeUInt32LE(36 + data, 4); h.write('WAVE', 8)
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22)
  h.writeUInt32LE(sampleRate, 24); h.writeUInt32LE(sampleRate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34)
  h.write('data', 36); h.writeUInt32LE(data, 40)
  return Buffer.concat([h, Buffer.alloc(data)])
}

/** Duration of a PCM WAV in seconds, or null. */
export function wavSeconds(buf) {
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null
  const byteRate = buf.readUInt32LE(28)
  let off = 12
  while (off + 8 <= buf.length) {
    const id = buf.toString('ascii', off, off + 4); const size = buf.readUInt32LE(off + 4)
    if (id === 'data') return byteRate ? Math.min(size, buf.length - off - 8) / byteRate : null
    off += 8 + size + (size % 2)
  }
  return null
}

export function createMockProvider() {
  return {
    name: 'mock',
    estimateCost: () => 0,
    async image({ sceneIndex = 0, width = 1080, height = 1920 }) {
      return { data: placeholderPng(width, height, sceneColor(sceneIndex)), ext: 'png', ...MOCK_INFO }
    },
    async voice({ text }) {
      const seconds = estimateSpeechSeconds(text)
      return { data: silentWav(seconds), ext: 'wav', seconds, ...MOCK_INFO }
    },
  }
}
