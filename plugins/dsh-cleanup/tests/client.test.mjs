import test from 'node:test'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import path from 'node:path'

const ID = 'session-77777777-7777-7777-7777-777777777777'

async function loadClient() {
  let registration
  globalThis.window = { __ModuleLoader__: { load: (r) => { registration = r } } }
  await import(pathToFileURL(path.resolve('client.js')).href + `?t=${Math.random()}`)
  return registration
}

function fakeCtx(byId) {
  const menus = []; const overlays = []; const notices = []; let refreshed = 0
  const snapshot = (v) => ({ getSnapshot: () => v, subscribe: () => () => {} })
  return {
    menus, overlays, notices, refreshed: () => refreshed,
    ctx: {
      effect: (fn) => fn(),
      locale: { register: () => () => {}, bind: () => (key, vars) => (vars ? `${key}:${vars.name}` : key) },
      contextMenus: { register: (c) => { menus.push(c); return () => {} }, notify: (text, ok) => notices.push([text, ok]) },
      sessions: { list: snapshot({ byId }), refresh: async () => { refreshed++ } },
      slots: { inject: (_name, fn) => fn(), register: (meta, comp) => { overlays.push([meta, comp]); return () => {} } },
    },
  }
}

const fakeRequire = (spec) => {
  if (spec === 'react') return { createElement: () => null, Fragment: 'f', useSyncExternalStore: () => null, useState: (v) => [v, () => {}] }
  throw new Error(`missing ${spec}`)
}

test('registers a red Delete session item and the overlay dialog', async () => {
  const reg = await loadClient()
  assert.equal(reg.id, '@local/dsh-cleanup')
  const plugin = reg.factory(fakeRequire)
  assert.deepEqual(plugin.inject, ['contextMenus', 'slots', 'sessions', 'locale'])
  const f = fakeCtx({ [ID]: { running: false, retainedBy: {} } })
  plugin.apply(f.ctx)
  assert.equal(f.menus.length, 1)
  const menu = f.menus[0]
  assert.equal(menu.target, 'session')
  assert.ok(menu.order > 600, 'after Archive (600)')
  const [action] = menu.resolve({ sessionId: ID, displayTitle: 'Chat A' })
  assert.equal(action.danger, true)
  assert.equal(action.icon.key, 'workspace.delete')
  assert.equal(action.disabled, false)
  assert.equal(f.overlays[0][0].name, 'shell.overlay')
})

test('disables the item for a running or currently open session', async () => {
  const reg = await loadClient()
  const plugin = reg.factory(fakeRequire)
  for (const summary of [{ running: true }, { running: false, retainedBy: { mainView: 1 } }]) {
    const f = fakeCtx({ [ID]: summary })
    plugin.apply(f.ctx)
    assert.equal(f.menus[0].resolve({ sessionId: ID, displayTitle: 'x' })[0].disabled, true)
  }
})
