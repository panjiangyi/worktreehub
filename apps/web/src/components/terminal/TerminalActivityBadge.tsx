import { useTerminalStore } from '../../stores/terminal.store.js'
import { activityLabels } from '../../stores/terminal-notifications.store.js'

export function TerminalActivityBadge({ terminalId }: { terminalId: string }) {
  const terminal = useTerminalStore(s => s.terminals.find(t => t.id === terminalId))
  if (!terminal) return null
  const stopped = terminal.status !== 'running'
  const state = terminal.activity?.state
  const label = stopped ? 'Needs restart' : state ? activityLabels[state] : 'Connected'
  return <span className={`shrink-0 text-[10px] px-1 ${stopped || state === 'attention' ? 'app-warning' : state === 'failed' ? 'app-danger' : 'app-success'}`} title={terminal.activity?.exitCode !== undefined ? `${label} (exit ${terminal.activity.exitCode})` : label}>{label}</span>
}
