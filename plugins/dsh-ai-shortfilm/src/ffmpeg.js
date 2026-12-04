// Run ffmpeg without a shell (arguments are passed as an array), with abort + timeout.
import { execFile } from 'node:child_process'

/**
 * @param {string[]} args
 * @param {{ ffmpegPath?: string, signal?: AbortSignal, timeoutMs?: number, cwd?: string }} [opts]
 * @returns {Promise<{ stdout: string, stderr: string }>}
 */
export function runFfmpeg(args, { ffmpegPath = 'ffmpeg', signal, timeoutMs = 20 * 60 * 1000, cwd } = {}) {
  if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) throw new TypeError('ffmpeg args must be strings')
  return new Promise((resolve, reject) => {
    execFile(ffmpegPath, ['-hide_banner', '-nostdin', '-y', ...args], {
      signal, timeout: timeoutMs, windowsHide: true, cwd, maxBuffer: 64 * 1024 * 1024,
    }, (err, stdout, stderr) => {
      if (err) {
        if (err.code === 'ENOENT') {
          const e = new Error('Không tìm thấy ffmpeg. Cài bằng: winget install Gyan.FFmpeg (rồi mở lại DSH), hoặc đặt ffmpegPath trong cấu hình plugin.')
          e.code = 'NO_FFMPEG'
          return reject(e)
        }
        const tail = String(stderr ?? '').trim().split(/\r?\n/).slice(-8).join('\n')
        const e = new Error(`ffmpeg lỗi: ${tail || err.message}`)
        e.code = err.code
        e.stderr = String(stderr ?? '')
        return reject(e)
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) })
    })
  })
}

/** Is ffmpeg runnable, and does it have the filters we need? */
export async function checkFfmpeg(ffmpegPath = 'ffmpeg') {
  try {
    const { stdout } = await runFfmpeg(['-filters'], { ffmpegPath, timeoutMs: 20000 })
    const need = ['ass', 'zoompan', 'sidechaincompress', 'loudnorm', 'amix', 'adelay']
    const missing = need.filter((f) => !new RegExp(`\\s${f}\\s`).test(stdout))
    return { ok: missing.length === 0, missing }
  } catch (err) {
    return { ok: false, missing: [], error: err.message }
  }
}

/** Parse the input summary ffmpeg prints for "-i file". */
export function parseProbe(stderr) {
  const m = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(stderr)
  return {
    duration: m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null,
    hasAudio: /Stream #\d+:\d+.*?: Audio:/.test(stderr),
    hasVideo: /Stream #\d+:\d+.*?: Video:/.test(stderr),
  }
}

/** Duration and streams of a media file (no ffprobe needed). */
export async function probeMedia(file, { ffmpegPath = 'ffmpeg', signal } = {}) {
  try {
    const r = await runFfmpeg(['-i', file], { ffmpegPath, signal, timeoutMs: 30000 })
    return parseProbe(r.stderr)
  } catch (err) {
    if (err.code === 'NO_FFMPEG') throw err
    return parseProbe(err.stderr ?? '') // "ffmpeg -i" without an output exits non-zero; the info is in stderr
  }
}
