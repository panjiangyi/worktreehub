import type { TerminalActivity } from '@worktreehub/shared'

// Parse OSC across PTY chunks. BEL terminators inside OSC are not attention
// bells. Completion comes from shell integration, never from output silence.
export class ShellActivityParser {
  private mode: 'text' | 'escape' | 'osc' | 'oscEscape' = 'text'
  private osc = ''
  private startedAt: number | null = null

  constructor(private readonly emit: (activity: TerminalActivity) => void) {}

  feed(data: string): void {
    for (const char of data) {
      if (this.mode === 'osc' || this.mode === 'oscEscape') {
        if (char === '\x07' || (this.mode === 'oscEscape' && char === '\\')) {
          this.handleOsc(this.osc)
          this.osc = ''
          this.mode = 'text'
        } else if (char === '\x1b') {
          this.mode = 'oscEscape'
        } else {
          if (this.osc.length < 8192) this.osc += char
          this.mode = 'osc'
        }
      } else if (this.mode === 'escape') {
        this.mode = char === ']' ? 'osc' : 'text'
      } else if (char === '\x1b') {
        this.mode = 'escape'
      } else if (char === '\x07') {
        this.emit({ state: 'attention', at: new Date().toISOString() })
      }
    }
  }

  private handleOsc(value: string) {
    const now = Date.now()
    if (value === '133;C') {
      this.startedAt = now
      this.emit({ state: 'running', at: new Date(now).toISOString() })
    } else if (/^133;D;\d+$/.test(value) && this.startedAt !== null) {
      const exitCode = Number(value.slice(6))
      this.emit({
        state: exitCode === 0 ? 'completed' : 'failed',
        exitCode, durationMs: now - this.startedAt, at: new Date(now).toISOString(),
      })
      this.startedAt = null
    } else if (/^9;(?!\d+;)/.test(value) || value.startsWith('777;notify;')) {
      this.emit({ state: 'attention', at: new Date(now).toISOString() })
    }
  }
}
