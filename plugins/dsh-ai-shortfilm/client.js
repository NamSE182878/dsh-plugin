// Browser half: one menu item that opens the Storyboard page (served by the Host route) in a full-screen overlay.
window.__ModuleLoader__.load({
  id: '@namse182878/dsh-ai-shortfilm',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = '@namse182878/dsh-ai-shortfilm'
    const PAGE = 'api/namse182878-ai-shortfilm.ui'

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
      inject: ['contextMenus', 'slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, {
          en: { menu: 'Open short-film Storyboard', title: 'Short-film Storyboard', close: 'Close' },
          vi: { menu: 'Mở Storyboard phim ngắn', title: 'Storyboard phim ngắn', close: 'Đóng' },
        }), 'dsh-ai-shortfilm: locale')
        const t = ctx.locale.bind(NS)
        const open = createStore(false)

        ctx.effect(() => ctx.contextMenus.register({
          id: 'namse182878.ai-shortfilm',
          target: 'session',
          order: 650,
          observe: () => [ctx.locale],
          resolve() {
            return [{ id: 'storyboard', label: t('menu'), run: () => open.set(true) }]
          },
        }), 'dsh-ai-shortfilm: menu')

        function Storyboard() {
          const isOpen = React.useSyncExternalStore(open.subscribe, open.get)
          React.useEffect(() => {
            if (!isOpen) return undefined
            const onKey = (e) => { if (e.key === 'Escape') open.set(false) }
            window.addEventListener('keydown', onKey)
            return () => window.removeEventListener('keydown', onKey)
          }, [isOpen])
          if (!isOpen) return null
          return h('div', {
            role: 'dialog', 'aria-modal': true, 'aria-label': t('title'),
            style: { position: 'fixed', inset: 0, zIndex: 10000, background: 'rgba(0,0,0,.6)', display: 'flex', flexDirection: 'column', padding: 16 },
          },
          h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: '#eee', font: '600 14px system-ui', padding: '0 4px 8px' } },
            h('span', null, t('title')),
            h('button', { type: 'button', onClick: () => open.set(false), style: { background: '#2a2a2e', color: '#eee', border: '1px solid #444', borderRadius: 8, padding: '4px 12px', cursor: 'pointer' } }, t('close'))),
          h('iframe', { src: PAGE, title: t('title'), style: { flex: 1, width: '100%', border: '1px solid #333', borderRadius: 12, background: '#141416' } }))
        }

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'namse182878.ai-shortfilm-storyboard' }, Storyboard))
      },
    }
  },
})
