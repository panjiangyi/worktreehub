import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'

export type FileLocation = { path: string; line: number; column: number }

// Paths with a directory or extension, optionally followed by :line:column
// or (line,column). URLs are excluded before applying this expression.
export function findFileLocations(text: string) {
  const results: Array<FileLocation & { start: number; end: number }> = []
  const pattern = /(?:~\/|\.{1,2}\/|\/)?[\p{L}\p{N}_@.+-]+(?:\/[\p{L}\p{N}_@.+-]+)*(?::\d+(?::\d+)?|\(\d+(?:,\d+)?\))?/gu
  const urls = [...text.matchAll(/\b[a-z][a-z\d+.-]*:\/\/\S+/gi)]
  for (const match of text.matchAll(pattern)) {
    const start = match.index!
    if (urls.some(url => start >= url.index! && start < url.index! + url[0].length)) continue
    const location = /^(.*?)(?::(\d+)(?::(\d+))?|\((\d+)(?:,(\d+))?\))?$/.exec(match[0])!
    const file = location[1].replace(/[.,]+$/, '')
    if (!file.includes('/') && !/\.[\p{L}\p{N}_-]+$/u.test(file)) continue
    if (file === '.' || file === '..' || /^\d+(?:\.\d+)+$/.test(file)) continue
    results.push({
      path: file, line: Math.max(1, Number(location[2] ?? location[4] ?? 1)),
      column: Math.max(1, Number(location[3] ?? location[5] ?? 1)),
      start, end: start + match[0].length - (location[1].length - file.length),
    })
  }
  return results
}

// The reference that gets copied to the clipboard: path plus position, in the
// `path:line:column` form editors understand. A path without a position is
// copied as-is.
export function fileLocationText(file: FileLocation): string {
  if (file.line > 1 && file.column > 1) return `${file.path}:${file.line}:${file.column}`
  if (file.line > 1) return `${file.path}:${file.line}`
  return file.path
}

export type FileLink = ILink & { fileLocation: FileLocation }

export function createFileLinkProvider(term: Terminal): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const buffer = term.buffer.active
      let first = y - 1
      while (first > 0 && y - first < 100 && buffer.getLine(first)?.isWrapped) first--
      let text = ''
      const cells: Array<{ x: number; y: number }> = []
      for (let row = first; row < first + 100; row++) {
        const line = buffer.getLine(row)
        if (!line || (row > first && !line.isWrapped)) break
        for (let col = 0; col < term.cols; col++) {
          const cell = line.getCell(col)
          if (!cell || cell.getWidth() === 0) continue
          const chars = cell.getChars() || ' '
          text += chars
          for (let i = 0; i < chars.length; i++) cells.push({ x: col + 1, y: row + 1 })
        }
      }
      callback(findFileLocations(text).flatMap(location => {
        const start = cells[location.start]
        const end = cells[location.end - 1]
        if (!start || !end || y < start.y || y > end.y) return []
        const link: FileLink = { text: location.path, range: { start, end }, fileLocation: location, activate: () => {} }
        return [link]
      }))
    },
  }
}
