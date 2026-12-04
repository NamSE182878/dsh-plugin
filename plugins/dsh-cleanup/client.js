// Browser half: adds a red "Delete session" item to each session's ⋯ menu, a confirm dialog,
// and refreshes the session list after the Host moves the session to the Recycle Bin.
window.__ModuleLoader__.load({
  id: '@local/dsh-cleanup',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@local/dsh-cleanup'
    const ROUTE = 'api/dsh-cleanup.delete'

    let primitives = null
    try { primitives = require('@deepseek-ai/dsh-client-ui-primitives') } catch { primitives = null }

    // Tiny observable store for the pending confirmation.
    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        get: () => value,
        set(next) { value = next; for (const l of listeners) l() },
        subscribe(l) { listeners.add(l); return () => listeners.delete(l) },
      }
    }

    return {
      inject: ['contextMenus', 'slots', 'sessions', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          en: {
            menu: 'Delete session',
            title: 'Delete session',
            desc: 'Move “{name}” and its cache to the Recycle Bin? The workspace and its code folder are not touched.',
            cancel: 'Cancel', confirm: 'Delete', close: 'Close',
            pending: 'Deleting…', done: 'Session moved to the Recycle Bin',
            running: 'Stop the session before deleting it', open: 'Open another session before deleting this one',
            failed: 'Could not delete the session',
          },
          vi: {
            menu: 'Xoá đoạn chat',
            title: 'Xoá đoạn chat',
            desc: 'Chuyển “{name}” và cache của nó vào Thùng rác? Workspace và thư mục code không bị đụng tới.',
            cancel: 'Huỷ', confirm: 'Xoá', close: 'Đóng',
            pending: 'Đang xoá…', done: 'Đã chuyển đoạn chat vào Thùng rác',
            running: 'Hãy dừng đoạn chat trước khi xoá', open: 'Hãy mở đoạn chat khác trước khi xoá chat này',
            failed: 'Không xoá được đoạn chat',
          },
        }), 'dsh-cleanup: locale')
        const t = ctx.locale.bind(NS)
        const request = createStore(null)

        const summaryOf = (id) => ctx.sessions.list.getSnapshot().byId[id]

        ctx.effect(() => ctx.contextMenus.register({
          id: 'dsh-cleanup.delete',
          target: 'session',
          order: 700,
          observe: () => [ctx.sessions.list, ctx.locale],
          resolve(target) {
            const s = summaryOf(target.sessionId)
            const running = s?.running === true
            const open = (s?.retainedBy?.mainView ?? 0) > 0
            return [{
              id: 'delete',
              label: running ? `${t('menu')} — ${t('running')}` : open ? `${t('menu')} — ${t('open')}` : t('menu'),
              icon: { key: 'workspace.delete' },
              danger: true,
              disabled: running || open,
              afterContent: true,
              run: () => { request.set({ sessionId: target.sessionId, displayTitle: target.displayTitle }) },
            }]
          },
        }), 'dsh-cleanup: session menu')

        async function deleteSession(sessionId) {
          const response = await fetch(ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId }),
          })
          let body = null
          try { body = await response.json() } catch { body = null }
          if (!response.ok) throw new Error(body?.error ?? `HTTP ${response.status}`)
          await ctx.sessions.refresh()
        }

        function DeleteDialog() {
          const pending = React.useSyncExternalStore(request.subscribe, request.get)
          const [busy, setBusy] = React.useState(false)
          const [error, setError] = React.useState(null)
          if (pending === null) return null
          const close = () => { if (!busy) { setError(null); request.set(null) } }
          const confirm = () => {
            setBusy(true); setError(null)
            deleteSession(pending.sessionId).then(() => {
              setBusy(false); request.set(null)
              ctx.contextMenus.notify(t('done'), true)
            }).catch((reason) => {
              setBusy(false)
              setError(`${t('failed')}: ${reason instanceof Error ? reason.message : String(reason)}`)
            })
          }
          const desc = t('desc', { name: pending.displayTitle })
          const status = busy ? h('div', { role: 'status' }, t('pending'))
            : error ? h('div', { role: 'alert', style: { color: 'var(--color-danger, #e5484d)' } }, error) : null

          if (primitives?.Modal && primitives?.Button) {
            const { Modal, Button } = primitives
            return h(Modal, {
              open: true, onClose: close, closeLabel: t('close'), title: t('title'), description: desc,
              footer: h(React.Fragment, null,
                h(Button, { variant: 'outline', disabled: busy, onClick: close }, t('cancel')),
                h(Button, { variant: 'outline', disabled: busy, onClick: confirm, style: { color: 'var(--color-danger, #e5484d)' } }, t('confirm'))),
            }, status)
          }
          // Fallback dialog when the shared primitives cannot be required.
          return h('div', {
            role: 'dialog', 'aria-modal': true,
            style: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)', display: 'grid', placeItems: 'center', zIndex: 10000 },
            onClick: (e) => { if (e.target === e.currentTarget) close() },
          }, h('div', { style: { background: '#1f1f1f', color: '#eee', padding: 20, borderRadius: 12, width: 380, font: '14px system-ui' } },
            h('h3', { style: { margin: '0 0 8px' } }, t('title')),
            h('p', { style: { margin: '0 0 12px', opacity: 0.85 } }, desc),
            status,
            h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 } },
              h('button', { type: 'button', disabled: busy, onClick: close }, t('cancel')),
              h('button', { type: 'button', disabled: busy, onClick: confirm, style: { color: '#e5484d' } }, t('confirm')))))
        }

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-cleanup.delete-dialog' }, DeleteDialog))
      },
    }
  },
})
