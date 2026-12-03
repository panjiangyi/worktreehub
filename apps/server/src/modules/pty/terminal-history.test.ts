import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import headless from '@xterm/headless'
import { createDatabase } from '../../db/database.js'
import { createTerminalRepository } from '../../db/repositories/terminal.repository.js'
import { createTerminalHistory, HISTORY_RUN_LIMIT } from './terminal-history.js'
import { captureTerminalHistory } from './history-capture.js'

const dirs: string[] = []
afterEach(() => { for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }) })
function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wth-history-test-'))
  dirs.push(dir)
  const file = path.join(dir, 'app.sqlite')
  const db = createDatabase(file)
  createTerminalRepository(db).insert({
    id: 'terminal', projectId: null, worktreeId: null, scopeType: 'directory', scopeId: 'dir:/tmp',
    scopeLabel: 'tmp', title: 'History test', shell: '/bin/bash', cwd: '/tmp', status: 'running',
    pid: null, cols: 40, rows: 6, exitCode: null, lastActiveAt: null,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  })
  return { db, file, store: createTerminalHistory(db) }
}
async function restore(data: string, cols = 40, rows = 6) {
  const screen = new headless.Terminal({ cols, rows, scrollback: 10000, allowProposedApi: true })
  await new Promise<void>(resolve => screen.write(data, resolve))
  return screen
}
function text(screen: InstanceType<typeof headless.Terminal>, alternate = false) {
  const buffer = alternate ? screen.buffer.alternate : screen.buffer.normal
  return Array.from({ length: buffer.length }, (_, i) => buffer.getLine(i)?.translateToString(true) ?? '').join('\n')
}

describe('persistent terminal history', () => {
  it('recovers committed output after reopening the database with no checkpoint (abrupt stop)', async () => {
    const { db, file, store } = setup()
    const id = store.start('terminal', 40, 6)
    store.append(id, '$ cli --resume\r\n\x1b[32m你好，任务记录\x1b[0m\r\n', 40, 6)
    db.close()
    const reopened = createDatabase(file)
    const result = await createTerminalHistory(reopened).read('terminal', id)
    expect(result).toBeDefined()
    const screen = await restore(result!.data)
    expect(text(screen)).toContain('$ cli --resume')
    expect(text(screen)).toContain('你好，任务记录')
    expect(screen.buffer.normal.getLine(1)?.getCell(0)?.isFgPalette()).toBeTruthy()
    screen.dispose()
    reopened.close()
  })

  it('restores the scrollback and alternate CLI screen from a checkpoint plus uncheckpointed tail', async () => {
    const { db, file, store } = setup()
    const screen = new headless.Terminal({ cols: 40, rows: 6, scrollback: 10000, allowProposedApi: true })
    const capture = captureTerminalHistory(store, 'terminal', screen)
    capture.write('$ agent resume\r\nSession: abc-123\r\n\x1b[?1049h\x1b[2J\x1b[HAgent working')
    await capture.flush()
    // This tail exists only in the durable journal when the server disappears.
    store.append(capture.runId, '\r\nContinue session abc-123?', 40, 6)
    capture.dispose(); screen.dispose(); db.close()
    const reopened = createDatabase(file)
    const result = await createTerminalHistory(reopened).read('terminal', capture.runId)
    expect(result?.alternateScreen).toBe(true)
    const restored = await restore(result!.data)
    expect(text(restored)).toContain('Session: abc-123')
    expect(text(restored, true)).toContain('Agent working')
    expect(text(restored, true)).toContain('Continue session abc-123?')
    restored.dispose(); reopened.close()
  })

  it('keeps old runs available after a new shell starts and bounds retained sessions', async () => {
    const { db, store } = setup()
    const first = store.start('terminal', 40, 6)
    store.append(first, 'previous CLI resume-id\r\n', 40, 6)
    const second = store.start('terminal', 40, 6)
    store.append(second, 'new shell\r\n', 40, 6)
    expect((await store.read('terminal', first))?.data).toContain('previous CLI resume-id')
    for (let i = 0; i < HISTORY_RUN_LIMIT; i++) store.start('terminal', 40, 6)
    expect(store.list('terminal')).toHaveLength(HISTORY_RUN_LIMIT)
    expect(await store.read('terminal', first)).toBeUndefined()
    db.close()
  })

  it('bounds the journal while retaining the tail of oversized Unicode output', async () => {
    const { db } = setup()
    const store = createTerminalHistory(db, 32)
    const id = store.start('terminal', 40, 6)
    store.append(id, 'old output\r\n', 40, 6)
    store.append(id, '旧'.repeat(30) + '恢复 abc-123', 40, 6)
    const result = await store.read('terminal', id)
    expect(result?.truncated).toBe(true)
    expect(result?.data).toContain('恢复 abc-123')
    expect(result?.data).not.toContain('old output')
    expect(db.prepare('SELECT SUM(bytes) AS n FROM terminal_history_events').get()).toMatchObject({ n: expect.any(Number) })
    db.close()
  })

  it('isolates history by terminal and deletes saved output when its terminal is removed', async () => {
    const { db, store } = setup()
    const id = store.start('terminal', 40, 6)
    store.append(id, 'saved text', 40, 6)
    expect(await store.read('another-terminal', id)).toBeUndefined()
    createTerminalRepository(db).delete('terminal')
    expect(store.list('terminal')).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM terminal_history_events').get()).toEqual({ n: 0 })
    db.close()
  })
})
