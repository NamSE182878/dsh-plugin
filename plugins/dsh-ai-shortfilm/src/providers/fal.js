// Minimal client for fal.ai's queue API (https://fal.ai/docs/model-apis/model-endpoints/queue).
//   POST {queue}/{endpoint}            -> { request_id, status_url, response_url, cancel_url }
//   GET  status_url                    -> { status: IN_QUEUE | IN_PROGRESS | COMPLETED, error?, error_type? }
//   GET  response_url                  -> model output JSON
//   PUT  cancel_url                    -> best effort
// The key is sent only to the queue host, never to result-file hosts, and never appears in errors.

export const FAL_QUEUE = 'https://queue.fal.run'
export const ENDPOINT_ID = /^[a-z0-9][a-z0-9-]*(?:\/[a-z0-9][a-z0-9.-]*)+$/i
const MAX_DOWNLOAD = 300 * 1024 * 1024

export class FalError extends Error {
  constructor(message, { status, errorType, detail } = {}) {
    super(message)
    this.name = 'FalError'
    this.status = status
    this.errorType = errorType
    this.detail = detail
  }
}

const defaultSleep = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'))
  const t = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve() }, ms)
  const onAbort = () => { clearTimeout(t); reject(signal.reason ?? new Error('aborted')) }
  signal?.addEventListener('abort', onAbort, { once: true })
})

function detailText(body) {
  if (!body) return ''
  if (typeof body.detail === 'string') return body.detail
  if (Array.isArray(body.detail)) return body.detail.map((d) => [d?.loc?.slice?.(1)?.join('.'), d?.msg].filter(Boolean).join(': ')).join('; ')
  return typeof body.error === 'string' ? body.error : ''
}

/**
 * @param {{ key: string, fetch?: typeof fetch, queueBase?: string, pollMs?: number,
 *           timeoutMs?: number, sleep?: (ms: number, signal?: AbortSignal) => Promise<void>,
 *           allowInsecureDownloads?: boolean }} opts
 */
export function createFalClient({
  key, fetch = globalThis.fetch, queueBase = FAL_QUEUE, pollMs = 1500, timeoutMs = 15 * 60 * 1000,
  sleep = defaultSleep, allowInsecureDownloads = false,
}) {
  const base = new URL(queueBase)
  const authHeaders = () => {
    if (!key) throw new FalError('Chưa có fal API key. Đặt biến môi trường FAL_KEY hoặc fal.apiKey trong cấu hình plugin.', { errorType: 'missing_key' })
    return { Authorization: `Key ${key}` }
  }
  // The key may only travel to the queue host over the same scheme.
  const queueUrl = (raw) => {
    const u = new URL(raw, base)
    if (u.origin !== base.origin) throw new FalError(`fal trả về URL lạ, từ chối gửi key: ${u.origin}`, { errorType: 'bad_url' })
    return u.toString()
  }

  async function call(method, url, { body, signal } = {}) {
    let res
    try {
      res = await fetch(queueUrl(url), {
        method,
        headers: { ...authHeaders(), ...(body ? { 'Content-Type': 'application/json' } : {}), Accept: 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal,
      })
    } catch (err) {
      if (signal?.aborted || err instanceof FalError) throw err
      throw new FalError(`Không kết nối được fal: ${err.message}`, { errorType: 'network' })
    }
    const textBody = await res.text()
    let json = null
    try { json = textBody ? JSON.parse(textBody) : null } catch { /* not json */ }
    if (!res.ok) {
      const errorType = json?.error_type ?? res.headers.get?.('x-fal-error-type') ?? undefined
      const hint = res.status === 401 || res.status === 403 ? ' (API key sai hoặc hết quyền)' : res.status === 402 ? ' (tài khoản fal hết tiền)' : ''
      throw new FalError(`fal ${method} lỗi ${res.status}${hint}: ${detailText(json) || textBody.slice(0, 300)}`, { status: res.status, errorType, detail: json?.detail })
    }
    return json
  }

  async function submit(endpoint, input, { signal } = {}) {
    if (!ENDPOINT_ID.test(String(endpoint))) throw new TypeError(`Endpoint fal không hợp lệ: ${endpoint}`)
    if (!input || typeof input !== 'object') throw new TypeError('input phải là object')
    const r = await call('POST', `/${endpoint}`, { body: input, signal })
    if (!r?.request_id || !r?.status_url || !r?.response_url) throw new FalError('fal trả về phản hồi submit không đúng dạng', { errorType: 'bad_response' })
    return r
  }

  async function cancel(job) {
    if (!job?.cancel_url) return
    try { await call('PUT', job.cancel_url) } catch { /* best effort */ }
  }

  /**
   * Submit, wait for completion, return { requestId, output }.
   * Aborting (or timing out) cancels the job at fal so it is not billed further.
   */
  async function run(endpoint, input, { signal, onStatus } = {}) {
    const job = await submit(endpoint, input, { signal })
    const deadline = Date.now() + timeoutMs
    try {
      for (;;) {
        signal?.throwIfAborted?.()
        const st = await call('GET', job.status_url, { signal })
        onStatus?.(st)
        if (st?.status === 'COMPLETED') {
          if (st.error) throw new FalError(`fal báo lỗi: ${st.error}`, { errorType: st.error_type })
          break
        }
        if (!['IN_QUEUE', 'IN_PROGRESS'].includes(st?.status)) throw new FalError(`Trạng thái fal không rõ: ${st?.status}`, { errorType: 'bad_response' })
        if (Date.now() > deadline) throw new FalError(`Hết thời gian chờ fal (${Math.round(timeoutMs / 60000)} phút)`, { errorType: 'timeout' })
        await sleep(pollMs, signal)
      }
      const output = await call('GET', job.response_url, { signal })
      return { requestId: job.request_id, output }
    } catch (err) {
      if (signal?.aborted || err?.errorType === 'timeout') await cancel(job)
      throw err
    }
  }

  /** Download a result file. No credentials are sent. */
  async function download(url, { signal, maxBytes = MAX_DOWNLOAD } = {}) {
    const u = new URL(url)
    if (u.protocol !== 'https:' && !(allowInsecureDownloads && u.protocol === 'http:')) throw new FalError(`URL tải về không an toàn: ${u.protocol}`, { errorType: 'bad_url' })
    const res = await fetch(u.toString(), { signal })
    if (!res.ok) throw new FalError(`Tải file kết quả lỗi ${res.status}`, { status: res.status, errorType: 'download' })
    const declared = Number(res.headers.get?.('content-length') ?? 0)
    if (declared > maxBytes) throw new FalError('File kết quả quá lớn', { errorType: 'download' })
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length > maxBytes) throw new FalError('File kết quả quá lớn', { errorType: 'download' })
    return { data: buf, contentType: res.headers.get?.('content-type') ?? '' }
  }

  return { submit, run, cancel, download }
}

/** data: URI for a small local file (reference images). fal accepts these for image_url inputs. */
export function toDataUri(buf, mime) {
  return `data:${mime};base64,${Buffer.from(buf).toString('base64')}`
}
