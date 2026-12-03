import { OutputReplayBuffer } from './output-replay-buffer.js'
import { randomUUID } from 'node:crypto'
import type Database from 'better-sqlite3'
import headless from '@xterm/headless'
import serialize from '@xterm/addon-serialize'
import type { TerminalHistoryEntry, TerminalHistoryContent } from '@worktreehub/shared'

const { SerializeAddon } = serialize
export const HISTORY_MAX_BYTES = 16 * 1024 * 1024
export const HISTORY_RUN_LIMIT = 5

type HistoryRow = {
  id: string; terminal_id: string; created_at: string; updated_at: string
  cols: number; rows: number; snapshot: string; snapshot_seq: number; truncated: number
}
type HistoryEvent = { seq: number; data: string; cols: number; rows: number; bytes: number }

function entry(row: HistoryRow): TerminalHistoryEntry {
  return { id: row.id, terminalId: row.terminal_id, createdAt: row.created_at,
    updatedAt: row.updated_at, cols: row.cols, rows: row.rows, truncated: Boolean(row.truncated) }
}

// The journal commits before parsing/rendering. A killed server can reconstruct
// the tail after its last checkpoint, including ANSI and alternate-screen TUIs.
export interface TerminalHistory {
  start(terminalId: string, cols: number, rows: number): string
  append(runId: string, data: string, cols: number, rows: number): number
  checkpoint(runId: string, data: string, seq: number, cols: number, rows: number, truncated: boolean): void
  list(terminalId: string): TerminalHistoryEntry[]
  read(terminalId: string, id: string): Promise<TerminalHistoryContent | undefined>
}

export function createTerminalHistory(db: Database.Database, maxJournalBytes = HISTORY_MAX_BYTES): TerminalHistory {
  db.exec(`
    CREATE TABLE IF NOT EXISTS terminal_history_runs (
      id TEXT PRIMARY KEY, terminal_id TEXT NOT NULL REFERENCES terminal_sessions(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, cols INTEGER NOT NULL, rows INTEGER NOT NULL,
      snapshot TEXT NOT NULL DEFAULT '', snapshot_seq INTEGER NOT NULL DEFAULT 0,
      pending_bytes INTEGER NOT NULL DEFAULT 0, truncated INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_terminal_history_terminal ON terminal_history_runs(terminal_id, created_at);
    CREATE TABLE IF NOT EXISTS terminal_history_events (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id TEXT NOT NULL REFERENCES terminal_history_runs(id) ON DELETE CASCADE,
      data TEXT NOT NULL, cols INTEGER NOT NULL, rows INTEGER NOT NULL, bytes INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_terminal_history_events ON terminal_history_events(run_id, seq);
  `)
  const find = db.prepare('SELECT * FROM terminal_history_runs WHERE id = ? AND terminal_id = ?')
  const events = db.prepare('SELECT * FROM terminal_history_events WHERE run_id = ? ORDER BY seq')
  const insert = db.prepare('INSERT INTO terminal_history_events (run_id, data, cols, rows, bytes) VALUES (?, ?, ?, ?, ?)')
  const update = db.prepare('UPDATE terminal_history_runs SET pending_bytes = pending_bytes + ?, updated_at = ? WHERE id = ?')
  const pending = db.prepare('SELECT pending_bytes FROM terminal_history_runs WHERE id = ?')
  const removeEvents = db.prepare('DELETE FROM terminal_history_events WHERE run_id = ? AND seq <= ?')

  return {
    start(terminalId: string, cols: number, rows: number): string {
      const id = randomUUID()
      const now = new Date().toISOString()
      db.transaction(() => {
        db.prepare('INSERT INTO terminal_history_runs (id, terminal_id, created_at, updated_at, cols, rows) VALUES (?, ?, ?, ?, ?, ?)').run(id, terminalId, now, now, cols, rows)
        db.prepare(`DELETE FROM terminal_history_runs WHERE terminal_id = ? AND id NOT IN (
          SELECT id FROM terminal_history_runs WHERE terminal_id = ? ORDER BY rowid DESC LIMIT ?
        )`).run(terminalId, terminalId, HISTORY_RUN_LIMIT)
      })()
      return id
    },
    append: db.transaction((runId: string, data: string, cols: number, rows: number): number => {
      if (Buffer.byteLength(data) > maxJournalBytes) {
        const tail = new OutputReplayBuffer(maxJournalBytes)
        tail.push(data)
        data = tail.toString()
        db.prepare('UPDATE terminal_history_runs SET truncated = 1 WHERE id = ?').run(runId)
      }
      const bytes = Buffer.byteLength(data)
      const seq = Number(insert.run(runId, data, cols, rows, bytes).lastInsertRowid)
      update.run(bytes, new Date().toISOString(), runId)
      const size = (pending.get(runId) as { pending_bytes: number }).pending_bytes
      if (size > maxJournalBytes) {
        // Keep whole records to avoid splitting UTF-8/escape sequences. Normal
        // streaming is checkpointed long before this safety ceiling is reached.
        const rows = db.prepare('SELECT seq, bytes FROM terminal_history_events WHERE run_id = ? ORDER BY seq').all(runId) as Array<Pick<HistoryEvent, 'seq' | 'bytes'>>
        let retained = size
        for (const row of rows) {
          if (retained <= maxJournalBytes) break
          db.prepare('DELETE FROM terminal_history_events WHERE seq = ?').run(row.seq)
          retained -= row.bytes
        }
        db.prepare('UPDATE terminal_history_runs SET pending_bytes = ?, truncated = 1 WHERE id = ?').run(retained, runId)
      }
      return seq
    }),
    checkpoint: db.transaction((runId: string, data: string, seq: number, cols: number, rows: number, truncated: boolean) => {
      db.prepare('UPDATE terminal_history_runs SET snapshot = ?, snapshot_seq = ?, cols = ?, rows = ?, truncated = MAX(truncated, ?) WHERE id = ?').run(data, seq, cols, rows, Number(truncated), runId)
      removeEvents.run(runId, seq)
      db.prepare('UPDATE terminal_history_runs SET pending_bytes = COALESCE((SELECT SUM(bytes) FROM terminal_history_events WHERE run_id = ?), 0) WHERE id = ?').run(runId, runId)
    }),
    list(terminalId: string): TerminalHistoryEntry[] {
      return (db.prepare('SELECT id, terminal_id, created_at, updated_at, cols, rows, truncated FROM terminal_history_runs WHERE terminal_id = ? ORDER BY rowid DESC').all(terminalId) as HistoryRow[]).map(entry)
    },
    async read(terminalId: string, id: string): Promise<TerminalHistoryContent | undefined> {
      const row = find.get(id, terminalId) as HistoryRow | undefined
      if (!row) return undefined
      // Capture a consistent point-in-time copy before yielding to xterm's parser.
      const journal = events.all(id) as HistoryEvent[]
      const screen = new headless.Terminal({ cols: row.cols, rows: row.rows, scrollback: 10000, allowProposedApi: true })
      const addon = new SerializeAddon()
      screen.loadAddon(addon)
      const write = (data: string) => new Promise<void>(resolve => screen.write(data, resolve))
      try {
        await write(row.snapshot)
        for (const chunk of journal) {
          if (chunk.seq <= row.snapshot_seq) continue
          if (screen.cols !== chunk.cols || screen.rows !== chunk.rows) screen.resize(chunk.cols, chunk.rows)
          await write(chunk.data)
        }
        const snapshot = serializeHistory(addon)
        return { ...entry(row), cols: screen.cols, rows: screen.rows, data: snapshot.data, alternateScreen: screen.buffer.active === screen.buffer.alternate, truncated: Boolean(row.truncated) || snapshot.truncated }
      } finally { screen.dispose() }
    },
  }
}

export function serializeHistory(addon: InstanceType<typeof SerializeAddon>) {
  let scrollback = 10000
  let data = addon.serialize({ scrollback, excludeModes: true })
  while (Buffer.byteLength(data) > HISTORY_MAX_BYTES && scrollback > 0) {
    scrollback = Math.floor(scrollback / 2)
    data = addon.serialize({ scrollback, excludeModes: true })
  }
  return { data, truncated: scrollback < 10000 }
}
