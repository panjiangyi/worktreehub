import { captureTerminalHistory } from './history-capture.js'
import type { TerminalHistory } from './terminal-history.js'
import type { TerminalActivity } from '@worktreehub/shared'
import { ShellActivityParser } from './shell-activity.js'
import pty from 'node-pty'
import headless from '@xterm/headless'
import type { IPty } from 'node-pty'
import type WebSocket from 'ws'
import { buildShellLaunchConfig } from './compact-prompt.js'
import { OutputReplayBuffer } from './output-replay-buffer.js'
import type { PtyRuntimeSession, CreatePtyInput } from './pty.types.js'

const OUTPUT_REPLAY_BUFFER_BYTES = 16 * 1024 * 1024
const DEVICE_ATTRIBUTE_SEQUENCE_PATTERN = /\x1b(?:Z|\[(?:[?>]?[0-9;]*)?c)/g
// OSC 10/11/12 replies report terminal colors. They are protocol traffic,
// not display output, and become visible `rgb:...` text when replayed.
const OSC_COLOR_RESPONSE_PATTERN = /\x1b\](?:10|11|12);rgb:[0-9a-f]+\/[0-9a-f]+\/[0-9a-f]+(?:\x07|\x1b\\)/gi

function sendWs(ws: WebSocket, data: unknown): void {
  if (ws.readyState === ws.OPEN) {
    ws.send(JSON.stringify(data))
  }
}

export function stripTerminalQuerySequences(data: string): string {
  return data.replace(DEVICE_ATTRIBUTE_SEQUENCE_PATTERN, '').replace(OSC_COLOR_RESPONSE_PATTERN, '')
}

export function buildInteractivePtyEnv(
  inheritedEnv: NodeJS.ProcessEnv,
  inputEnv: Record<string, string>,
  launchEnv: Record<string, string>,
  terminalId: string
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...inheritedEnv,
    ...inputEnv,
    ...launchEnv,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
    WORKTREEHUB: '1',
    WORKTREEHUB_TERMINAL_ID: terminalId,
  }

  // NO_COLOR belongs to the process that launched WorktreeHub, not to the
  // interactive terminal it hosts. Presence alone disables colors in many
  // CLIs, even though this PTY advertises full color support.
  delete env.NO_COLOR
  delete env.WORKTREEHUB_API_TOKEN
  return env
}

export type PtyManager = ReturnType<typeof createPtyManager>

export function createPtyManager(historyStore?: TerminalHistory) {
  const sessions = new Map<string, PtyRuntimeSession>()
  const finishing = new Set<Promise<void>>()
  let disposed = false

  const manager = {
    onActivity: null as ((terminalId: string, activity: TerminalActivity) => void) | null,
    has(terminalId: string): boolean {
      return sessions.has(terminalId)
    },

    get(terminalId: string): PtyRuntimeSession | undefined {
      return sessions.get(terminalId)
    },

    create(input: CreatePtyInput): PtyRuntimeSession {
      const launchConfig =
        input.launch === 'shell'
          ? buildShellLaunchConfig(input.shell)
          : { shell: input.file, args: input.args, env: {} }

      const ptyProcess: IPty = pty.spawn(launchConfig.shell, launchConfig.args, {
        name: 'xterm-256color',
        cols: input.cols,
        rows: input.rows,
        cwd: input.cwd,
        env: buildInteractivePtyEnv(process.env, input.env, launchConfig.env, input.terminalId),
      })

      const outputBuffer = new OutputReplayBuffer(OUTPUT_REPLAY_BUFFER_BYTES)

      const runtime: PtyRuntimeSession = {
        terminalId: input.terminalId,
        pty: ptyProcess,
        outputBuffer,
        screen: new headless.Terminal({ cols: input.cols, rows: input.rows, scrollback: 10000, allowProposedApi: true }),
        clients: new Set(),
        createdAt: new Date().toISOString(),
      }

      if (historyStore) runtime.history = captureTerminalHistory(historyStore, input.terminalId, runtime.screen)

      const activityParser = new ShellActivityParser(activity => {
        runtime.activity = activity
        manager.onActivity?.(input.terminalId, activity)
      })
      ptyProcess.onData((data) => {
        activityParser.feed(data)
        if (sessions.get(input.terminalId) === runtime) {
          if (runtime.history) runtime.history.write(data)
          else runtime.screen.write(data)
        }
        // Live clients get full raw data (DA responses are needed for the current xterm session)
        for (const client of runtime.clients) {
          sendWs(client, {
            type: 'output',
            terminalId: input.terminalId,
            data,
          })
        }
        // Strip terminal query traffic before buffering. Replaying old queries
        // makes xterm answer them again, while replaying replies can expose
        // protocol payloads such as "1;2c" and "10;rgb:..." in the shell.
        const replayData = stripTerminalQuerySequences(data)
        if (replayData) outputBuffer.push(replayData)
      })

      sessions.set(input.terminalId, runtime)

      return runtime
    },

    write(terminalId: string, data: string): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        runtime.pty.write(data)
      }
    },

    resize(terminalId: string, cols: number, rows: number): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        runtime.screen.resize(cols, rows)
        runtime.pty.resize(cols, rows)
      }
    },

    kill(terminalId: string): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        sessions.delete(terminalId)
        runtime.history?.dispose()
        runtime.screen.dispose()
        runtime.pty.kill()
      }
    },

    attachClient(terminalId: string, ws: WebSocket): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        runtime.clients.add(ws)
      }
    },

    detachClient(terminalId: string, ws: WebSocket): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        runtime.clients.delete(ws)
      }
    },

    detachClientFromAll(ws: WebSocket): void {
      for (const runtime of sessions.values()) {
        runtime.clients.delete(ws)
      }
    },

    async dispose(): Promise<void> {
      disposed = true
      const runtimes = [...sessions.values()]
      await Promise.all([...finishing, ...runtimes.map(runtime => runtime.history?.flush())])
      for (const runtime of runtimes) {
        runtime.history?.dispose()
        sessions.delete(runtime.terminalId)
        runtime.pty.kill()
        runtime.screen.dispose()
      }
    },

    onExit(terminalId: string, callback: (exitCode: number) => void): void {
      const runtime = sessions.get(terminalId)
      if (runtime) {
        runtime.pty.onExit(({ exitCode }) => {
          if (disposed) return
          if (sessions.get(terminalId) === runtime) {
            sessions.delete(terminalId)
            if (runtime.history) {
              const flush = runtime.history.flush().finally(() => {
                runtime.history?.dispose()
                runtime.screen.dispose()
                finishing.delete(flush)
              })
              finishing.add(flush)
            } else runtime.screen.dispose()
          }
          callback(exitCode)
        })
      }
    },
  }
  return manager
}
