import { useEffect, useState } from 'react'
import { useTerminalNotifications, activityLabels } from '../../stores/terminal-notifications.store.js'
import { useTerminalStore } from '../../stores/terminal.store.js'

export function TerminalTools({ reveal }: { reveal: (id: string) => void }) {
  const notices = useTerminalNotifications(s => s.notices)
  const dismiss = useTerminalNotifications(s => s.dismiss)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [editor, setEditor] = useState(() => localStorage.getItem('worktreehub.editor') === 'cursor' ? 'cursor' : 'vscode')
  const [desktop, setDesktop] = useState(() => localStorage.getItem('worktreehub.desktopNotifications') === '1')
  useEffect(() => {
    const handler = (event: Event) => setError((event as CustomEvent<string>).detail)
    window.addEventListener('worktreehub:error', handler)
    return () => window.removeEventListener('worktreehub:error', handler)
  }, [])
  const toggleDesktop = async () => {
    if (desktop) { localStorage.setItem('worktreehub.desktopNotifications', '0'); setDesktop(false); return }
    if (!('Notification' in window)) { setError('Desktop notifications are not supported in this browser.'); return }
    try {
      const permission = await Notification.requestPermission()
      if (permission === 'granted') { localStorage.setItem('worktreehub.desktopNotifications', '1'); setDesktop(true) }
      else setError('Notification permission was not granted. In-app alerts remain available.')
    } catch { setError('Could not enable desktop notifications.') }
  }
  const terminals = useTerminalStore(s => s.terminals)
  const restart = useTerminalStore(s => s.restartTerminal)
  const stopped = terminals.filter(t => t.status !== 'running')
  return <div className="border-b app-panel-strong px-2 py-1 text-xs shrink-0">
    <div className="flex items-center gap-3 flex-wrap">
      <label>Open files in <select aria-label="File editor" className="app-panel border rounded p-1" value={editor} onChange={e => { setEditor(e.target.value); localStorage.setItem('worktreehub.editor', e.target.value) }}><option value="vscode">VS Code</option><option value="cursor">Cursor</option></select></label>
      <button className="app-icon-button border rounded px-2 py-1" onClick={() => setOpen(!open)} aria-expanded={open}>Alerts ({notices.length})</button>
      <button className="app-icon-button" onClick={() => void toggleDesktop()}>Desktop alerts: {desktop ? 'on' : 'off'}</button>
      {stopped.length > 0 && <span className="app-warning">{stopped.length} terminal(s) need restart</span>}
      <span className="sr-only" role="status">{notices[0] ? `${notices[0].title}: ${activityLabels[notices[0].activity.state]}` : ''}</span>
    </div>
    {error && <div role="alert" className="app-danger py-1">{error} <button onClick={() => setError('')}>Dismiss</button></div>}
    {open && <div className="max-h-48 overflow-auto py-2 space-y-2">
      {notices.length === 0 && <p className="app-muted">No alerts. Long commands, failures and terminal attention signals appear here.</p>}
      {notices.map(n => <div key={n.id} className="flex items-center gap-2">
        <button className="app-icon-button text-left" onClick={() => {
          const terminal = terminals.find(t => t.id === n.terminalId)
          if (terminal) { useTerminalStore.getState().setActiveScope(terminal.scopeId); reveal(n.terminalId) }
          dismiss(n.terminalId)
        }}>{n.title}: {activityLabels[n.activity.state]}{n.activity.exitCode !== undefined ? ` (exit ${n.activity.exitCode})` : ''} · {new Date(n.activity.at).toLocaleTimeString()}</button>
        <button className="app-muted" onClick={() => dismiss(n.terminalId)}>Dismiss</button>
      </div>)}
      {notices.length > 0 && <button onClick={() => dismiss()}>Clear alerts</button>}
    </div>}
    {stopped.length > 0 && <div className="flex flex-wrap gap-2 mt-1">
      {stopped.map(t => <button key={t.id} className="app-icon-button border rounded px-2 py-1" onClick={() => { useTerminalStore.getState().setActiveScope(t.scopeId); reveal(t.id); void restart(t.id).catch(e => setError((e as Error).message)) }}>Restart {t.title}</button>)}
    </div>}
  </div>
}
