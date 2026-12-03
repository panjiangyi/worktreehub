import { useState } from 'react'
import { useTerminalStore } from '../../stores/terminal.store.js'
import { XtermView } from './XtermView.js'
import { TerminalHistoryView } from './TerminalHistoryView.js'
import type { TerminalViewActions } from './XtermView.js'

type Props = {
  terminalId: string
  fontSize?: number
  voiceInputMode?: boolean
  onActionsChange?: (actions: TerminalViewActions | null) => void
  onVoiceDraftChange?: (draft: string) => void
}

export function TerminalPane({ terminalId, fontSize, voiceInputMode, onActionsChange, onVoiceDraftChange }: Props) {
  const terminal = useTerminalStore(s => s.terminals.find(t => t.id === terminalId))
  const restart = useTerminalStore(s => s.restartTerminal)
  const [error, setError] = useState('')
  const [restarting, setRestarting] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const stopped = Boolean(terminal && terminal.status !== 'running')
  const viewingHistory = stopped || showHistory

  return <div className="flex h-full flex-1 min-h-0 flex-col overflow-hidden">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-2 py-1 text-xs app-panel-strong">
      {stopped ? <>
        <span className="app-warning">{terminal?.status === 'disconnected' ? 'Session interrupted' : `Session ended${terminal?.exitCode != null ? ` (exit ${terminal.exitCode})` : ''}`} · showing saved output</span>
        <button disabled={restarting} className="app-icon-button border rounded px-2 py-1" onClick={() => {
          setError(''); setRestarting(true)
          void restart(terminalId).then(() => setShowHistory(false)).catch(e => setError((e as Error).message)).finally(() => setRestarting(false))
        }}>{restarting ? 'Restarting…' : 'Start new shell'}</button>
      </> : <button className="app-icon-button" onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Back to live terminal' : 'View saved output'}</button>}
      {stopped && <span className="app-muted">Review the history, then resume your CLI in a new shell.</span>}
      {error && <span role="alert" className="app-danger">{error}</span>}
    </div>
    {viewingHistory && <TerminalHistoryView terminalId={terminalId} fontSize={fontSize} />}
    {!stopped && <div className="flex flex-1 min-h-0 flex-col overflow-hidden" style={{ display: showHistory ? 'none' : 'flex' }}>
      <XtermView
        terminalId={terminalId}
        fontSize={fontSize}
        voiceInputMode={!viewingHistory && voiceInputMode}
        onActionsChange={viewingHistory ? undefined : onActionsChange}
        onVoiceDraftChange={onVoiceDraftChange}
      />
    </div>}
  </div>
}
