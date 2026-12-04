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
  assert.equal(reg.id, '@namse182878/dsh-session-delete')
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

test('disables the item only while the session is running', async () => {
  const reg = await loadClient()
  const plugin = reg.factory(fakeRequire)
  const cases = [[{ running: true }, true], [{ running: false, retainedBy: { mainView: 1 } }, false]]
  for (const [summary, disabled] of cases) {
    const f = fakeCtx({ [ID]: summary })
    plugin.apply(f.ctx)
    assert.equal(f.menus[0].resolve({ sessionId: ID, displayTitle: 'x' })[0].disabled, disabled)
  }
})

// Minimal React stand-in that builds a plain element tree so the dialog's buttons can be clicked.
function treeReact(store) {
  return {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useSyncExternalStore: (_sub, get) => get(),
    useState: (v) => [v, () => {}],
    _store: store,
  }
}
function findButton(node, label) {
  if (!node || typeof node !== 'object') return null
  if (node.type === 'button' && node.children.includes(label)) return node
  for (const c of node.children ?? []) { const r = findButton(c, label); if (r) return r }
  return null
}

test('deleting the open session archives it first, retries while locked, then refreshes', async () => {
  const reg = await loadClient()
  const react = treeReact()
  const plugin = reg.factory((spec) => { if (spec === 'react') return react; throw new Error(spec) })
  const f = fakeCtx({ [ID]: { running: false, retainedBy: { mainView: 1 } } })
  const calls = []
  f.ctx.get = (name) => name === 'uiWorkspace' ? { archiveSession: async (id) => { calls.push(['archive', id]) } } : undefined
  const statuses = [409, 200]
  globalThis.fetch = async (url, init) => {
    calls.push(['fetch', url, JSON.parse(init.body).sessionId])
    const status = statuses.shift()
    return { status, ok: status === 200, json: async () => (status === 200 ? { ok: true } : { error: 'in use' }) }
  }
  plugin.apply(f.ctx)
  f.menus[0].resolve({ sessionId: ID, displayTitle: 'Chat A' })[0].run()
  const Dialog = f.overlays[0][1]
  const tree = Dialog()
  findButton(tree, 'confirm').props.onClick()
  for (let i = 0; i < 40 && f.notices.length === 0; i++) await new Promise((r) => setTimeout(r, 50))
  assert.deepEqual(calls.map((c) => c[0]), ['archive', 'fetch', 'fetch'])
  assert.equal(calls[1][1], 'api/namse182878-session-delete.delete')
  assert.equal(f.refreshed(), 1)
  assert.deepEqual(f.notices, [['done', true]])
})
