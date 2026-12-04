import test from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import { createMockProvider, estimateSpeechSeconds, placeholderPng, pngSize, silentWav, wavSeconds, MOCK_INFO } from '../src/providers/mock.js'

test('placeholder PNG is a valid 9:16 image', async () => {
  const mock = createMockProvider()
  const img = await mock.image({ sceneIndex: 3 })
  assert.deepEqual(pngSize(img.data), { width: 1080, height: 1920 })
  assert.equal(img.ext, 'png'); assert.equal(img.mock, true); assert.equal(img.commercialUse, false)
  // IDAT inflates to exactly height * (1 + width * 3) bytes.
  const small = placeholderPng(4, 6, [10, 20, 30])
  const idatLen = small.readUInt32BE(33 + 0)
  assert.equal(small.toString('ascii', 37, 41), 'IDAT')
  const raw = zlib.inflateSync(small.subarray(41, 41 + idatLen))
  assert.equal(raw.length, 6 * (1 + 4 * 3))
  assert.equal(pngSize(Buffer.from('nope')), null)
  assert.throws(() => placeholderPng(0, 10, [0, 0, 0]), RangeError)
})

test('silent voice has the estimated length', async () => {
  const text = 'Cậu có nghe thấy tiếng mưa đêm nay không'
  const v = await createMockProvider().voice({ text })
  assert.equal(v.seconds, estimateSpeechSeconds(text))
  assert.ok(Math.abs(wavSeconds(v.data) - v.seconds) < 0.01)
  assert.equal(wavSeconds(Buffer.from('x')), null)
  assert.equal(estimateSpeechSeconds(''), 1)
  assert.ok(Math.abs(wavSeconds(silentWav(2.5)) - 2.5) < 0.001)
})

test('mock assets are marked as not publishable', () => {
  assert.equal(MOCK_INFO.provider, 'mock'); assert.equal(MOCK_INFO.commercialUse, false)
  assert.throws(() => { MOCK_INFO.commercialUse = true })
})
