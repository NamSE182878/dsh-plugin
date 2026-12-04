import test from 'node:test'
import assert from 'node:assert/strict'
import { nextVersion, tagFor } from '../scripts/version.mjs'

test('nextVersion bumps patch by default, minor and major on request', () => {
  assert.equal(nextVersion('0.2.1'), '0.2.2')
  assert.equal(nextVersion('0.2.9', 'patch'), '0.2.10')
  assert.equal(nextVersion('0.2.1', 'minor'), '0.3.0')
  assert.equal(nextVersion('0.2.1', 'major'), '1.0.0')
  assert.throws(() => nextVersion('0.2'), /x\.y\.z/)
  assert.throws(() => nextVersion('0.2.1', 'huge'), /unknown/)
})

test('release tags are <plugin>@<version>', () => {
  assert.equal(tagFor('dsh-session-delete', '0.2.1'), 'dsh-session-delete@0.2.1')
})
