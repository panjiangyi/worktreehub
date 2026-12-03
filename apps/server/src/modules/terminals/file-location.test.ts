import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TerminalSession } from '@worktreehub/shared'
import { resolveTerminalFile } from './file-location.js'

describe('resolve terminal file', () => {
  it('resolves real relative paths and rejects missing files and directories', async () => {
    const cwd = await fs.mkdtemp(path.join(os.tmpdir(), 'wth-file-test-'))
    try {
      await fs.writeFile(path.join(cwd, '测试.ts'), '')
      const terminal = { cwd, status: 'disconnected', pid: null } as TerminalSession
      expect(await resolveTerminalFile(terminal, './测试.ts')).toEqual({ path: path.join(cwd, '测试.ts') })
      await expect(resolveTerminalFile(terminal, './missing.ts')).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
      await expect(resolveTerminalFile(terminal, cwd)).rejects.toMatchObject({ code: 'FILE_NOT_FOUND' })
    } finally { await fs.rm(cwd, { recursive: true, force: true }) }
  })
})
