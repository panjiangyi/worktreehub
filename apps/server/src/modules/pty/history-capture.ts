import serialize from '@xterm/addon-serialize'
import type { Terminal } from '@xterm/headless'
import { serializeHistory, type TerminalHistory } from './terminal-history.js'

const { SerializeAddon } = serialize

export function captureTerminalHistory(store: TerminalHistory, terminalId: string, screen: Terminal) {
  const runId = store.start(terminalId, screen.cols, screen.rows)
  const addon = new SerializeAddon()
  screen.loadAddon(addon)
  let parsedSeq = 0
  let disposed = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const checkpoint = () => {
    timer = undefined
    if (disposed) return
    try {
      const snapshot = serializeHistory(addon)
      store.checkpoint(runId, snapshot.data, parsedSeq, screen.cols, screen.rows, snapshot.truncated)
    } catch (error) { console.error('Could not checkpoint terminal history', error) }
  }
  const schedule = () => {
    if (!disposed && !timer) timer = setTimeout(checkpoint, 1000)
  }
  return {
    runId,
    write(data: string) {
      if (disposed) return
      let seq = parsedSeq
      try { seq = store.append(runId, data, screen.cols, screen.rows) }
      catch (error) { console.error('Could not journal terminal history', error) }
      screen.write(data, () => {
        parsedSeq = seq
        schedule()
      })
    },
    flush(): Promise<void> {
      if (disposed) return Promise.resolve()
      return new Promise(resolve => screen.write('', () => {
        if (timer) clearTimeout(timer)
        checkpoint()
        resolve()
      }))
    },
    dispose() {
      disposed = true
      if (timer) clearTimeout(timer)
    },
  }
}
export type HistoryCapture = ReturnType<typeof captureTerminalHistory>
