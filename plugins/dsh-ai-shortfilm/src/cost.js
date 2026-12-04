// Cost estimates (USD) and a per-project spending ledger.
// Prices are estimates from fal's public pricing; override them in config "fal.prices".
// A model with no known price is refused: we never spend money we cannot estimate.
import fs from 'node:fs'
import path from 'node:path'

/** unit: 'image' (per output image) | 'megapixel' (per output MP) | 'second' (per output second) */
export const DEFAULT_PRICES = Object.freeze({
  'fal-ai/flux/schnell': { unit: 'megapixel', usd: 0.003 },
  'fal-ai/flux-pro/kontext': { unit: 'image', usd: 0.04 },
})

/** Whether outputs may be used commercially, as labelled on fal's model page. Unknown = null (blocked at publish). */
export const DEFAULT_LICENSES = Object.freeze({
  'fal-ai/flux/schnell': { license: 'FLUX.1 [schnell] Apache-2.0', commercialUse: true },
  'fal-ai/flux-pro/kontext': { license: 'FLUX.1 Kontext [pro] qua API fal (nhãn Commercial use)', commercialUse: true },
})

export function priceFor(endpoint, prices = {}) {
  return prices[endpoint] ?? DEFAULT_PRICES[endpoint] ?? null
}

export function licenseFor(endpoint, licenses = {}) {
  return licenses[endpoint] ?? DEFAULT_LICENSES[endpoint] ?? { license: 'không rõ', commercialUse: null }
}

/**
 * @param {{ endpoint: string, count?: number, width?: number, height?: number, seconds?: number, prices?: object }} a
 * @returns {{ usd: number, known: boolean, basis: string }}
 */
export function estimate({ endpoint, count = 1, width = 1024, height = 1024, seconds = 5, prices }) {
  const p = priceFor(endpoint, prices)
  if (!p || !(p.usd >= 0)) return { usd: 0, known: false, basis: `chưa biết giá của ${endpoint}; khai báo trong fal.prices` }
  let units
  if (p.unit === 'image') units = count
  else if (p.unit === 'megapixel') units = count * Math.max(1, Math.ceil((width * height) / 1e6))
  else if (p.unit === 'second') units = count * seconds
  else return { usd: 0, known: false, basis: `đơn vị giá "${p.unit}" không hỗ trợ` }
  const usd = Math.round(units * p.usd * 10000) / 10000
  return { usd, known: true, basis: `${units} ${p.unit} × $${p.usd}` }
}

export const formatUsd = (n) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`

export function createLedger(projectDir) {
  const file = path.join(projectDir, '.state', 'costs.json')
  const load = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return [] } }
  return {
    file,
    entries: load,
    spent: () => Math.round(load().reduce((s, e) => s + (e.usd || 0), 0) * 10000) / 10000,
    add(entry) {
      const all = load()
      all.push(entry)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, JSON.stringify(all, null, 2))
    },
  }
}

/** Throws if the next spend would cross the per-project limit. */
export function checkBudget({ spent, next, limit }) {
  if (limit != null && spent + next > limit + 1e-9) {
    const err = new Error(`Vượt giới hạn chi phí: đã dùng ${formatUsd(spent)}, lần này ~${formatUsd(next)}, giới hạn ${formatUsd(limit)} (maxCostPerVideoUsd).`)
    err.code = 'BUDGET'
    throw err
  }
}
