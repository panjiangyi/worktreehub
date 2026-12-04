import { describe, expect, it } from 'vitest'
import headless from '@xterm/headless'
import type { TerminalHistoryContent } from '@worktreehub/shared'
import { restoredOutput } from './restored-output.js'

async function replay(data: string, cols: number, rows = 6) {
  const screen = new headless.Terminal({ cols, rows, scrollback: 10000, allowProposedApi: true })
  await new Promise<void>(resolve => screen.write(data, resolve))
  return screen
}
const content = (data: string, alternateScreen = false): TerminalHistoryContent => ({
  id: 'run', terminalId: 'terminal', data, cols: 20, rows: 6, alternateScreen,
  createdAt: '', updatedAt: '', truncated: false,
})
function text(screen: InstanceType<typeof headless.Terminal>) {
  return Array.from({ length: screen.buffer.normal.length }, (_, row) => screen.buffer.normal.getLine(row)?.translateToString(true)).join('\n')
}

describe('automatic scrollback restoration', () => {
  it('keeps shell output and the last CLI screen in normal scrollback before the new prompt', async () => {
    const output = await restoredOutput(content('$ agent\r\n\x1b[32mSession abc-123\x1b[0m\r\n\x1b[?1049h\x1b[2J\x1b[H等待恢复\r\nContinue?', true))
    const screen = await replay(output + '$ new shell', 40)
    expect(screen.buffer.active).toBe(screen.buffer.normal)
    expect(text(screen)).toContain('Session abc-123')
    expect(text(screen)).toContain('等待恢复')
    expect(text(screen)).toContain('Continue?')
    expect(text(screen)).toContain('$ new shell')
    expect(screen.buffer.normal.getLine(1)?.getCell(0)?.isFgPalette()).toBeTruthy()
    screen.dispose()
  })
  it('reflows wrapped paths and wide characters at the new terminal width', async () => {
    const output = await restoredOutput(content('src/components/中文/terminal.ts:42'))
    const screen = await replay(output, 80)
    expect(text(screen)).toContain('src/components/中文/terminal.ts:42')
    screen.dispose()
  })
  it('preserves whitespace across wrapped lines without carrying old mouse-report modes', async () => {
    const output = await restoredOutput({ ...content('abc  next\x1b[?1003h'), cols: 5 })
    expect(output).not.toContain('\x1b[?1003h')
    const screen = await replay(output, 40)
    expect(text(screen)).toContain('abc  next')
    screen.dispose()
  })
})
