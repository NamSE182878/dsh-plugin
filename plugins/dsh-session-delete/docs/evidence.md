# Evidence

## Local checks (2026-12-04, v0.2.0)
- `npm test`: 14/14 pass, using a fake `.dsh`. Coverage:
  - scan categories;
  - tool confirm and cancel;
  - the route: deletes one session plus its cache, falls back to searching for the folder, rejects a location outside `sessions` (403), treats a locked session as 409 `{locked:true}`, queues it with `schedule:true` (202, deduped, files untouched), validates method, body and id;
  - the pending queue: at startup archived sessions are trashed, unarchived ones are cancelled, still-locked ones are kept, an empty queue removes the file;
  - the client: the menu item is red, uses the trash icon, comes after Archive, and is disabled only while the chat is running; an open chat is archived first, and a chat DSH still holds is archived and scheduled for the next start;
  - registration of tools, skill and route.
- `moveToRecycleBin` ran for real on a temporary folder: `ok: true`.
- `namse_session_scan` ran read-only against the real `~/.dsh`.

## API contracts read from the installed DSH 0.2.2-rc.5 source (inside `app.asar`)
- `dsh-client-ui-context-menu/src/client/types.ts`: `ContextMenus.register(MenuContribution)`, `MenuAction { danger, icon, disabled, afterContent, run }`, `notify()`.
- `dsh-client-ui-workspace/src/client/session-actions/context-menus.tsx`: Archive uses order 600 with `afterContent: true`. The trash icon key is `workspace.delete`.
- `dsh-api-session-controller/src/client/contract/sessions.ts`: `ISessions.list`, `refresh()`.
- `dsh-session-query/src/corpus.ts`: `listSessions()` calls `persistence.list()` again on every refresh. That is why a deleted session disappears after `refresh()`.
- `dsh-client-connection/src/rpc.ts`: `ConnectionFetchRoute` with methods `GET | HEAD | POST`. Example usage is in `dsh-session-log-export`.
- `dsh-session-persistence`: `stat(id).location.path`.
- `dsh-session-persistence-jsonl/src/lease.ts`: a live session holds a write lock on Windows.
- `shell.overlay` slot: used by `dsh-client-ui-agent-team` for its confirm dialogs.

## Not yet verified
- The plugin has not been installed into a real DSH: menu display, the dialog, and the list refreshing have not been seen on screen.
- `@deepseek-ai/dsh-client-ui-primitives` is compiled into each native plugin and is not a module that can be required. `client.js` therefore falls back to its own dialog, and the look may differ slightly from native dialogs.

## Install path verified
- `pnpm add github:NamSE182878/dsh-plugin#path:/plugins/dsh-session-delete` using DSH's own pnpm 11.28.5, run in a temporary folder: installed `@namse182878/dsh-session-delete 0.2.0` with every file present.
