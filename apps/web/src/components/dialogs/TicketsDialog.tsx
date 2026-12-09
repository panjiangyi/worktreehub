import { useEffect, useState } from 'react'
import { X, RefreshCw, ExternalLink } from 'lucide-react'
import type { Ticket, TicketAgent, TicketPage, TicketProviderInfo, TerminalSession, Worktree } from '@worktreehub/shared'
import { apiFetch } from '../../api/client.js'
import { useUiStore } from '../../stores/ui.store.js'
import { useProjectStore } from '../../stores/project.store.js'
import { useTerminalStore } from '../../stores/terminal.store.js'
import { useLayoutStore } from '../../stores/layout.store.js'

export function TicketsDialog() {
  const close = useUiStore(s => s.closeDialog)
  const projects = useProjectStore(s => s.projects)
  const [providers, setProviders] = useState<TicketProviderInfo[] | null>(null)
  const [provider, setProvider] = useState('')
  const [scope, setScope] = useState<'mine' | 'all'>('mine')
  const [closed, setClosed] = useState(false)
  const [search, setSearch] = useState('')
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Ticket | null>(null)
  const [projectId, setProjectId] = useState('')
  const [agent, setAgent] = useState<TicketAgent>('claude')
  const [starting, setStarting] = useState(false)
  const [moreLoading, setMoreLoading] = useState(false)
  useEffect(() => {
    let alive = true
    apiFetch<TicketProviderInfo[]>('/api/tickets/providers').then(items => {
      if (alive) { setProviders(items); setProvider(items[0]?.id ?? '') }
    }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])
  const query = new URLSearchParams({ provider, scope, includeClosed: String(closed) }).toString()
  useEffect(() => {
    if (!provider) return
    let alive = true
    setLoading(true); setError(''); setTickets([]); setCursor(null); setSelected(null)
    apiFetch<TicketPage>('/api/tickets?' + query).then(page => {
      if (alive) { setTickets(page.tickets); setCursor(page.nextCursor) }
    }).catch(e => { if (alive) setError(e.message) }).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [provider, query, refresh])
  async function more() {
    if (!cursor || moreLoading) return
    setMoreLoading(true); setError('')
    try {
      const page = await apiFetch<TicketPage>('/api/tickets?' + query + '&cursor=' + encodeURIComponent(cursor))
      setTickets(old => [...old, ...page.tickets.filter(t => !old.some(o => o.id === t.id))]); setCursor(page.nextCursor)
    } catch (e) { setError((e as Error).message) } finally { setMoreLoading(false) }
  }
  async function start() {
    if (!selected || !projectId || starting) return
    setStarting(true); setError('')
    try {
      const result = await apiFetch<{ worktree: Worktree; terminal: TerminalSession; reused: boolean }>('/api/tickets/start', {
        method: 'POST', body: JSON.stringify({ provider: selected.provider, id: selected.id, projectId, agent }),
      })
      await useProjectStore.getState().loadProjectWorktrees(projectId)
      await useTerminalStore.getState().loadTerminals()
      useTerminalStore.getState().setActiveScope(result.worktree.id)
      useLayoutStore.getState().addPaneForTerminal(result.worktree.id, result.terminal.id, result.terminal.title)
      close()
    } catch (e) { setError((e as Error).message) } finally { setStarting(false) }
  }
  const visible = tickets.filter(t => [t.identifier, t.title, t.project, t.team, t.status].join(' ').toLowerCase().includes(search.toLowerCase()))
  const safeUrl = (url: string) => { try { return new URL(url).protocol === 'https:' ? url : undefined } catch { return undefined } }
  return <div className="app-dialog-overlay">
    <div className="app-dialog app-dialog-mobile max-w-[960px] max-h-[90vh] overflow-y-auto">
      <div className="app-dialog-header"><h2 className="text-lg font-medium">Tickets</h2><button className="app-icon-button" aria-label="Close" onClick={close} disabled={starting}><X className="w-5 h-5" /></button></div>
      <div className="p-4 space-y-3">
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        {providers?.length === 0 && <p className="app-muted text-sm">No ticket provider configured. Set WORKTREEHUB_LINEAR_API_KEY on the server and restart.</p>}
        {providers === null && !error && <p>Loading providers…</p>}
        {!!providers?.length && <>
          <div className="flex flex-wrap items-center gap-2">
            <select className="app-input" aria-label="Provider" value={provider} disabled={starting || moreLoading} onChange={e => setProvider(e.target.value)}>{providers.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select className="app-input" aria-label="Ticket scope" value={scope} disabled={starting || moreLoading} onChange={e => setScope(e.target.value as 'mine' | 'all')}><option value="mine">My tickets</option><option value="all">All tickets</option></select>
            <label className="text-sm flex items-center gap-1"><input type="checkbox" checked={closed} disabled={starting || moreLoading} onChange={e => setClosed(e.target.checked)} /> Include closed</label>
            <button className="app-button-secondary" disabled={loading || starting || moreLoading} onClick={() => setRefresh(n => n + 1)}><RefreshCw className="w-4 h-4 inline" /> Refresh</button>
          </div>
          <input className="app-input w-full" placeholder="Search loaded tickets" value={search} onChange={e => setSearch(e.target.value)} />
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1 max-h-[45vh] overflow-y-auto">
              {loading && <p>Loading tickets…</p>}
              {!loading && !visible.length && <p className="app-muted text-sm">No matching tickets on loaded pages.</p>}
              {visible.map(t => <button key={t.id} disabled={starting} onClick={() => { setSelected(t); setProjectId(projects.length === 1 ? projects[0].id : '') }} className={'block w-full text-left rounded border p-2 app-hover ' + (selected?.id === t.id ? 'app-soft-info' : 'app-panel')}>
                <div className="text-xs app-muted">{t.identifier} · {t.status} · {t.priority === 0 ? 'No priority' : 'P' + t.priority}</div>
                <div className="text-sm font-medium break-words">{t.title}</div>
                <div className="text-xs app-muted">{[t.team, t.project, t.assignee].filter(Boolean).join(' · ')}</div>
              </button>)}
              {cursor && <button className="app-button-secondary w-full" disabled={moreLoading || starting} onClick={() => void more()}>{moreLoading ? 'Loading…' : 'Load more'}</button>}
            </div>
            {selected && <section className="border rounded p-3 space-y-3 min-w-0">
              <h3 className="font-medium break-words">{selected.identifier} · {selected.title}</h3>
              {safeUrl(selected.url) && <a href={safeUrl(selected.url)} target="_blank" rel="noreferrer" className="app-accent text-sm">Open original <ExternalLink className="inline w-3 h-3" /></a>}
              <p className="text-sm whitespace-pre-wrap break-words max-h-40 overflow-auto">{selected.description || 'No description'}</p>
              <label className="block text-sm">Local project<select className="app-input w-full" value={projectId} disabled={starting} onChange={e => setProjectId(e.target.value)}><option value="">Select repository</option>{projects.map(p => <option key={p.id} value={p.id}>{p.name} ({p.mainBranch})</option>)}</select></label>
              <label className="block text-sm">Coding agent<select className="app-input w-full" value={agent} disabled={starting} onChange={e => setAgent(e.target.value as TicketAgent)}><option value="claude">Claude Code</option><option value="codex">Codex CLI</option></select></label>
              <button className="app-button-primary w-full" disabled={!projectId || starting} onClick={() => void start()}>{starting ? 'Starting…' : 'Start work / open existing session'}</button>
              <p className="text-xs app-muted">Creates an isolated worktree from the configured local default branch. No Linear updates or automatic merge.</p>
            </section>}
          </div>
        </>}
      </div>
    </div>
  </div>
}
