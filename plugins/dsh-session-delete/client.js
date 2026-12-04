// Browser half: adds a red "Delete session" item to each session's ⋯ menu, a confirm dialog,
// and refreshes the session list after the Host moves the session to the Recycle Bin.
window.__ModuleLoader__.load({
  id: '@namse182878/dsh-session-delete',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@namse182878/dsh-session-delete'
    const ROUTE = 'api/namse182878-session-delete.delete'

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
            pending: 'Deleting…', closing: 'Closing the open session…', done: 'Session moved to the Recycle Bin',
            scheduling: 'Archiving and scheduling the deletion…',
            scheduled: 'DSH is still holding this chat, so it was archived. It moves to the Recycle Bin the next time DSH starts (unarchive it before then to cancel).',
            running: 'Stop the session before deleting it',
            openNote: 'This chat is open: it will be archived first. If DSH still holds its files, it moves to the Recycle Bin the next time DSH starts.',
            stillLocked: 'DSH is still holding this session and it could not be archived.',
            failed: 'Could not delete the session',
          },
          vi: {
            menu: 'Xoá đoạn chat',
            title: 'Xoá đoạn chat',
            desc: 'Chuyển “{name}” và cache của nó vào Thùng rác? Workspace và thư mục code không bị đụng tới.',
            cancel: 'Huỷ', confirm: 'Xoá', close: 'Đóng',
            pending: 'Đang xoá…', closing: 'Đang đóng đoạn chat đang mở…', done: 'Đã chuyển đoạn chat vào Thùng rác',
            scheduling: 'Đang archive và hẹn lịch xoá…',
            scheduled: 'DSH vẫn đang giữ đoạn chat này nên plugin đã archive nó. Chat sẽ được chuyển vào Thùng rác ở lần mở DSH tiếp theo (bỏ archive trước đó nếu muốn huỷ).',
            running: 'Hãy dừng đoạn chat trước khi xoá',
            openNote: 'Đoạn chat này đang mở: plugin sẽ archive nó trước. Nếu DSH vẫn giữ file, chat sẽ được chuyển vào Thùng rác ở lần mở DSH tiếp theo.',
            stillLocked: 'DSH vẫn đang giữ đoạn chat này và không archive được.',
            failed: 'Không xoá được đoạn chat',
          },
        }), 'dsh-session-delete: locale')
        const t = ctx.locale.bind(NS)
        const request = createStore(null)

        const summaryOf = (id) => ctx.sessions.list.getSnapshot().byId[id]
        const isOpen = (id) => (summaryOf(id)?.retainedBy?.mainView ?? 0) > 0

        ctx.effect(() => ctx.contextMenus.register({
          id: 'namse182878.session-delete',
          target: 'session',
          order: 700,
          observe: () => [ctx.sessions.list, ctx.locale],
          resolve(target) {
            const running = summaryOf(target.sessionId)?.running === true
            return [{
              id: 'delete',
              label: running ? `${t('menu')} — ${t('running')}` : t('menu'),
              icon: { key: 'workspace.delete' },
              danger: true,
              disabled: running,
              afterContent: true,
              run: () => { request.set({ sessionId: target.sessionId, displayTitle: target.displayTitle }) },
            }]
          },
        }), 'dsh-session-delete: session menu')

        async function postDelete(sessionId, extra = {}) {
          const response = await fetch(ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ sessionId, ...extra }),
          })
          let body = null
          try { body = await response.json() } catch { body = null }
          return { status: response.status, error: body?.error ?? `HTTP ${response.status}` }
        }

        /**
         * Delete one session. Returns 'trashed' or 'scheduled'.
         * An open (idle) session is archived first through DSH's own uiWorkspace.archiveSession.
         * If DSH still holds the files (409), the session is archived — so nothing can reopen it —
         * and queued; the Host moves it to the Recycle Bin at the next DSH start.
         */
        async function deleteSession(sessionId, onPhase) {
          const ui = ctx.get?.('uiWorkspace')
          let archived = false
          if (isOpen(sessionId)) {
            if (!ui?.archiveSession) throw new Error(t('stillLocked'))
            onPhase('closing')
            await ui.archiveSession(sessionId)
            archived = true
          }
          onPhase('pending')
          let r = await postDelete(sessionId)
          if (r.status === 409) {
            onPhase('scheduling')
            if (!archived) {
              if (!ui?.archiveSession) throw new Error(t('stillLocked'))
              await ui.archiveSession(sessionId)
            }
            r = await postDelete(sessionId, { schedule: true })
            if (r.status !== 202) throw new Error(r.error)
            await ctx.sessions.refresh()
            return 'scheduled'
          }
          if (r.status !== 200) throw new Error(r.error)
          await ctx.sessions.refresh()
          return 'trashed'
        }

        function DeleteDialog() {
          const pending = React.useSyncExternalStore(request.subscribe, request.get)
          const [busy, setBusy] = React.useState(false)
          const [phase, setPhase] = React.useState('pending')
          const [error, setError] = React.useState(null)
          if (pending === null) return null
          const close = () => { if (!busy) { setError(null); request.set(null) } }
          const confirm = () => {
            setBusy(true); setError(null)
            deleteSession(pending.sessionId, setPhase).then((outcome) => {
              setBusy(false); request.set(null)
              ctx.contextMenus.notify(outcome === 'scheduled' ? t('scheduled') : t('done'), true)
            }).catch((reason) => {
              setBusy(false)
              setError(`${t('failed')}: ${reason instanceof Error ? reason.message : String(reason)}`)
            })
          }
          const desc = t('desc', { name: pending.displayTitle }) + (isOpen(pending.sessionId) ? `\n${t('openNote')}` : '')
          const status = busy ? h('div', { role: 'status' }, t(phase))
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
            h('p', { style: { margin: '0 0 12px', opacity: 0.85, whiteSpace: 'pre-line' } }, desc),
            status,
            h('div', { style: { display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12 } },
              h('button', { type: 'button', disabled: busy, onClick: close }, t('cancel')),
              h('button', { type: 'button', disabled: busy, onClick: confirm, style: { color: '#e5484d' } }, t('confirm')))))
        }

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'namse182878.session-delete-dialog' }, DeleteDialog))
      },
    }
  },
})
