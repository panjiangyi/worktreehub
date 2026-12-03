import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { TerminalSession } from '@worktreehub/shared'
import { AppError } from '../../utils/app-error.js'

export async function resolveTerminalFile(terminal: TerminalSession, file: string) {
  let cwd = terminal.cwd
  // On Linux this follows `cd` in the live shell, rather than assuming that
  // relative paths still belong to the directory where the terminal started.
  if (terminal.status === 'running' && terminal.pid) {
    try { cwd = await fs.readlink(`/proc/${terminal.pid}/cwd`) } catch { /* use stored cwd */ }
  }
  const expanded = file.startsWith('~/') ? path.join(os.homedir(), file.slice(2)) : file
  const resolved = path.resolve(cwd, expanded)
  try {
    const realPath = await fs.realpath(resolved)
    if (!(await fs.stat(realPath)).isFile()) throw new Error('Not a file')
    return { path: realPath }
  } catch {
    throw new AppError('FILE_NOT_FOUND', `File not found: ${resolved}`, 404)
  }
}
