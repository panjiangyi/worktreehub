import type { TerminalSession, TerminalActivity } from './types.js'

export type TerminalClientMessage =
  | {
      type: 'attach'
      terminalId: string
      cols: number
      rows: number
    }
  | {
      type: 'input'
      terminalId: string
      data: string
    }
  | {
      type: 'resize'
      terminalId: string
      cols: number
      rows: number
    }
  | {
      type: 'close'
      terminalId: string
    }
  | { type: 'ping' }
  | {
      type: 'paste-image'
      terminalId: string
      mimeType: string
      dataBase64: string
    }

export type TerminalServerMessage =
  | { type: 'activity'; terminalId: string; activity: TerminalActivity }
  | {
      type: 'attached'
      terminalId: string
    }
  | {
      type: 'output'
      terminalId: string
      data: string
    }
  | {
      type: 'exit'
      terminalId: string
      exitCode: number | null
    }
  | {
      type: 'error'
      terminalId?: string
      code?: string
      message: string
    }
  | {
      type: 'terminal-created'
      terminal: TerminalSession
    }
  | {
      type: 'terminal-deleted'
      terminalId: string
      scopeId: string
      scopeType: string
    }
  | {
      type: 'terminal-updated'
      terminal: TerminalSession
    }
  | { type: 'pong' }
