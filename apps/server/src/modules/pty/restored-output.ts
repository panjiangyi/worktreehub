import headless from '@xterm/headless'
import type { IBuffer, IBufferCell } from '@xterm/headless'
import type { TerminalHistoryContent } from '@worktreehub/shared'

function style(cell: IBufferCell): string {
  const codes = ['0']
  if (cell.isBold()) codes.push('1')
  if (cell.isDim()) codes.push('2')
  if (cell.isItalic()) codes.push('3')
  if (cell.isUnderline()) codes.push('4')
  if (cell.isInverse()) codes.push('7')
  if (cell.isInvisible()) codes.push('8')
  if (cell.isStrikethrough()) codes.push('9')
  for (const foreground of [true, false]) {
    const color = foreground ? cell.getFgColor() : cell.getBgColor()
    const rgb = foreground ? cell.isFgRGB() : cell.isBgRGB()
    const palette = foreground ? cell.isFgPalette() : cell.isBgPalette()
    const prefix = foreground ? '38' : '48'
    if (rgb) codes.push(`${prefix};2;${color >> 16 & 255};${color >> 8 & 255};${color & 255}`)
    else if (palette) codes.push(`${prefix};5;${color}`)
  }
  return `\x1b[${codes.join(';')}m`
}

function linearOutput(buffer: IBuffer): string {
  let last = buffer.length - 1
  while (last >= 0 && !buffer.getLine(last)?.translateToString(true)) last--
  let output = ''
  let previousStyle = ''
  for (let row = 0; row <= last; row++) {
    const line = buffer.getLine(row)!
    if (row && !line.isWrapped) output += '\r\n'
    const length = line.translateToString(!buffer.getLine(row + 1)?.isWrapped).length
    let written = 0
    for (let col = 0; col < line.length && written < length; col++) {
      const cell = line.getCell(col)!
      if (cell.getWidth() === 0) continue
      if (col === line.length - 1 && !cell.getChars() && buffer.getLine(row + 1)?.isWrapped && buffer.getLine(row + 1)?.getCell(0)?.getWidth() === 2) break
      const chars = cell.getChars() || ' '
      const nextStyle = style(cell)
      if (nextStyle !== previousStyle) { output += nextStyle; previousStyle = nextStyle }
      output += chars
      written += chars.length
    }
  }
  return output + '\x1b[0m'
}

// Convert addressed/alternate screens to ordinary scrollback before starting a
// shell. Old TUI escape modes must never control the new interactive session.
export async function restoredOutput(history: TerminalHistoryContent): Promise<string> {
  const screen = new headless.Terminal({ cols: history.cols, rows: history.rows, scrollback: 10000, allowProposedApi: true })
  try {
    await new Promise<void>(resolve => screen.write(history.data, resolve))
    let output = linearOutput(screen.buffer.normal)
    if (history.alternateScreen) output += '\r\n' + linearOutput(screen.buffer.alternate)
    return output + '\r\n\x1b[2m── Previous output restored · new shell ──\x1b[0m\r\n'
  } finally { screen.dispose() }
}
