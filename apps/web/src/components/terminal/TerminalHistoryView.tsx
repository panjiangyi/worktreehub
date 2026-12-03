import { useEffect, useRef, useState } from 'react'
import { Terminal } from '@xterm/xterm'
import { WebLinksAddon } from '@xterm/addon-web-links'
import type { TerminalHistoryContent, TerminalHistoryEntry } from '@worktreehub/shared'
import { getTerminalHistory, listTerminalHistory } from '../../api/terminals.api.js'
import { useThemeStore } from '../../stores/theme.store.js'
import { installTerminalMouseHandling } from './terminal-mouse.js'
import '@xterm/xterm/css/xterm.css'

export function TerminalHistoryView({ terminalId, fontSize = 14 }: { terminalId: string; fontSize?: number }) {
  const [entries, setEntries] = useState<TerminalHistoryEntry[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [content, setContent] = useState<TerminalHistoryContent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scrollback, setScrollback] = useState(false)
  const theme = useThemeStore(s => s.resolvedTheme)
  const container = useRef<HTMLDivElement>(null)
  const terminalRef = useRef<Terminal | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    void listTerminalHistory(terminalId).then(runs => {
      if (cancelled) return
      setEntries(runs)
      setSelectedId(runs[0]?.id ?? '')
      if (!runs.length) setLoading(false)
    }).catch(e => { if (!cancelled) { setError((e as Error).message); setLoading(false) } })
    return () => { cancelled = true }
  }, [terminalId])

  useEffect(() => {
    if (!selectedId) return
    let cancelled = false
    setLoading(true)
    setError('')
    setContent(null)
    setScrollback(false)
    void getTerminalHistory(terminalId, selectedId).then(result => {
      if (!cancelled) { setContent(result); setLoading(false) }
    }).catch(e => { if (!cancelled) { setError((e as Error).message); setLoading(false) } })
    return () => { cancelled = true }
  }, [terminalId, selectedId])

  useEffect(() => {
    if (!content || !container.current) return
    const element = container.current
    const term = new Terminal({
      cols: content.cols, rows: content.rows, scrollback: 10000, disableStdin: true,
      fontSize, fontFamily: 'JetBrains Mono, Menlo, Monaco, Consolas, monospace',
      cursorBlink: false, linkHandler: { activate: () => {} },
      theme: theme === 'dark' ? { background: '#0f172a', foreground: '#e2e8f0' } : { background: '#f8fafc', foreground: '#0f172a' },
    })
    term.loadAddon(new WebLinksAddon(() => {}))
    term.open(element)
    terminalRef.current = term
    const disposeMouse = installTerminalMouseHandling(term, element)
    // Keep the original geometry for cursor-addressed TUI output. Narrow panes
    // scroll horizontally rather than rearranging the saved screen.
    const screen = element.querySelector<HTMLElement>('.xterm-screen')
    const refreshGeometry = () => {
      if (!element.getBoundingClientRect().width) return
      term.resize(content.cols, content.rows)
      if (screen && screen.style.width !== '0px') element.style.width = screen.style.width
      term.refresh(0, term.rows - 1)
    }
    const observer = new ResizeObserver(refreshGeometry)
    observer.observe(element)
    refreshGeometry()
    term.write(content.data + (scrollback ? '\x1b[?1049l' : '') + '\x1b[?25l', () => term.scrollToBottom())
    return () => { terminalRef.current = null; observer.disconnect(); disposeMouse(); term.dispose() }
  }, [content, scrollback, theme, fontSize])

  const copy = async () => {
    try { await navigator.clipboard.writeText(terminalRef.current?.getSelection() ?? '') }
    catch { setError('Could not copy. Select text and use your browser copy command.') }
  }

  return <div className="flex flex-1 min-h-0 flex-col overflow-hidden">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1 text-xs app-panel-strong">
      <span>Saved output · read only</span>
      {entries.length > 0 && <select aria-label="Saved terminal session" className="app-panel border rounded max-w-full" value={selectedId} onChange={e => setSelectedId(e.target.value)}>
        {entries.map((entry, index) => <option key={entry.id} value={entry.id}>{new Date(entry.createdAt).toLocaleString()}{index === 0 ? ' (latest)' : ''}</option>)}
      </select>}
      {content?.alternateScreen && <button className="app-icon-button" onClick={() => setScrollback(value => !value)}>{scrollback ? 'Show last CLI screen' : 'Show shell scrollback'}</button>}
      {content && <button className="app-icon-button" onClick={() => void copy()}>Copy selection</button>}
      {content?.truncated && <span className="app-warning">Showing the retained tail of this session</span>}
    </div>
    {loading && <p className="p-3 text-sm app-muted" role="status">Loading saved output…</p>}
    {error && <p className="p-3 text-sm app-danger" role="alert">{error}</p>}
    {!loading && !error && entries.length === 0 && <p className="p-3 text-sm app-muted">No output was saved for this terminal. History is recorded from this version onward.</p>}
    <div className="relative flex-1 min-h-0 overflow-x-auto" style={{ display: content ? 'block' : 'none' }}>
      <div ref={container} className="h-full min-w-full [&>.xterm]:h-full" />
    </div>
  </div>
}
