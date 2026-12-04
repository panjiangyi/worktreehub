import { describe, expect, it } from 'vitest'
import { findFileLocations, fileLocationText, createFileLinkProvider } from './terminal-file-links.js'
import type { ILink, Terminal } from '@xterm/xterm'

describe('file links', () => {
  it('recognizes stack traces, relative paths, Chinese paths and line/column suffixes', () => {
    const locations = findFileLocations('at (src/app.ts:42:7) /tmp/测试.ts(12,3) ./README.md ~/repo/index.js:8')
    expect(locations.map(({ path, line, column }) => ({ path, line, column }))).toEqual([
      { path: 'src/app.ts', line: 42, column: 7 }, { path: '/tmp/测试.ts', line: 12, column: 3 },
      { path: './README.md', line: 1, column: 1 }, { path: '~/repo/index.js', line: 8, column: 1 },
    ])
  })
  it('does not treat URLs or ordinary words as file paths', () => {
    expect(findFileLocations('https://example.com/src/app.ts:42 http://localhost:3000 hello 1.2.3')).toEqual([])
  })
  it('copies a path with its position in the editor-friendly form', () => {
    expect(fileLocationText({ path: 'src/app.ts', line: 42, column: 7 })).toBe('src/app.ts:42:7')
    expect(fileLocationText({ path: '~/repo/index.js', line: 8, column: 1 })).toBe('~/repo/index.js:8')
    expect(fileLocationText({ path: './README.md', line: 1, column: 1 })).toBe('./README.md')
  })
  it('maps wrapped file names to terminal cells and only returns links for the requested row', () => {
    const lines = ['src/app.', 'ts:42   ', 'hello   ']
    const term = { cols: 8, buffer: { active: { getLine: (row: number) => lines[row] === undefined ? undefined : {
      isWrapped: row === 1, getCell: (col: number) => ({ getWidth: () => 1, getChars: () => lines[row][col] }),
    } } } } as unknown as Terminal
    let links: ILink[] = []
    createFileLinkProvider(term).provideLinks(2, value => { links = value ?? [] })
    expect(links[0]).toMatchObject({ text: 'src/app.ts', range: { start: { x: 1, y: 1 }, end: { x: 5, y: 2 } }, fileLocation: { line: 42 } })
    createFileLinkProvider(term).provideLinks(3, value => { links = value ?? [] })
    expect(links).toEqual([])
  })
})
