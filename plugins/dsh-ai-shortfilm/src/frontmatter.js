// Tiny front-matter reader: "key: value" lines between --- fences.
// Values: numbers, [a, b] lists, quoted or plain strings. No nesting (not needed here).

function parseValue(v) {
  const s = v.trim()
  if (s === '') return ''
  if (/^-?\d+(\.\d+)?$/.test(s)) return Number(s)
  if (s === 'true' || s === 'false') return s === 'true'
  if (s.startsWith('[') && s.endsWith(']')) {
    return s.slice(1, -1).split(',').map((x) => x.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  }
  return s.replace(/^["'](.*)["']$/, '$1')
}

/** @returns {{ meta: Record<string, any>, body: string, bodyStartLine: number }} */
export function parseFrontMatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (!m) return { meta: {}, body: text, bodyStartLine: 1 }
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line)
    if (kv) meta[kv[1]] = parseValue(kv[2])
  }
  return { meta, body: text.slice(m[0].length), bodyStartLine: m[0].split('\n').length }
}
