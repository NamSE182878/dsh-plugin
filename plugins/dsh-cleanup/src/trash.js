// Move files/folders to the Windows Recycle Bin. Paths are passed through an environment
// variable as JSON, never interpolated into the PowerShell script.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName Microsoft.VisualBasic
$out = @()
foreach ($p in ($env:DSH_CLEANUP_PATHS | ConvertFrom-Json)) {
  try {
    if (Test-Path -LiteralPath $p -PathType Container) {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
    } elseif (Test-Path -LiteralPath $p -PathType Leaf) {
      [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin')
    } else { throw 'not found' }
    $out += @{ path = $p; ok = $true }
  } catch { $out += @{ path = $p; ok = $false; error = "$_" } }
}
ConvertTo-Json -InputObject @($out) -Compress
`

/** Throws unless `target` is a real (non-symlink) path strictly inside `root`. */
export function assertInside(root, target) {
  const realRoot = fs.realpathSync(root)
  const st = fs.lstatSync(target)
  if (st.isSymbolicLink()) throw new Error(`Refusing symlink: ${target}`)
  const real = fs.realpathSync(target)
  const rel = path.relative(realRoot, real)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) throw new Error(`Outside ${root}: ${target}`)
  return real
}

/** @returns {Promise<Array<{path: string, ok: boolean, error?: string}>>} */
export function moveToRecycleBin(paths, { signal } = {}) {
  if (process.platform !== 'win32') return Promise.reject(new Error('Recycle Bin is only supported on Windows'))
  if (!paths.length) return Promise.resolve([])
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], {
      env: { ...process.env, DSH_CLEANUP_PATHS: JSON.stringify(paths) },
      signal,
      timeout: 120000,
      windowsHide: true,
    }, (err, stdout) => {
      if (err) return reject(err)
      try { resolve(JSON.parse(stdout.trim())) } catch { reject(new Error(`Unexpected PowerShell output: ${stdout.slice(0, 200)}`)) }
    })
  })
}
