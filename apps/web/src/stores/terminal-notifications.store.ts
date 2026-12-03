import { create } from 'zustand'
import type { TerminalActivity } from '@worktreehub/shared'

export type TerminalNotice = { id: string; terminalId: string; title: string; activity: TerminalActivity }
export const activityLabels = { running: 'Running', completed: 'Completed', failed: 'Failed', attention: 'Needs attention' }
function loadNotices(): TerminalNotice[] {
  try {
    const value = JSON.parse(localStorage.getItem('worktreehub.notices.v1') ?? '[]')
    return Array.isArray(value) ? value.filter(n => n && typeof n.id === 'string' && typeof n.terminalId === 'string' && typeof n.title === 'string' && typeof n.activity?.at === 'string' && Object.hasOwn(activityLabels, n.activity?.state)).slice(0, 50) : []
  } catch { return [] }
}
export const useTerminalNotifications = create<{
  notices: TerminalNotice[]
  add: (terminalId: string, title: string, activity: TerminalActivity) => void
  dismiss: (terminalId?: string) => void
}>((set) => ({
  notices: loadNotices(),
  add: (terminalId, title, activity) => {
    if (activity.state === 'running' || (activity.state === 'completed' && (activity.durationMs ?? 0) < 1000)) return
    const id = `${terminalId}:${activity.at}:${activity.state}`
    const seenKey = `worktreehub.lastNotice.${terminalId}`
    try {
      const previous = localStorage.getItem(seenKey)
      if (previous && activity.at <= previous) return
      localStorage.setItem(seenKey, activity.at)
    } catch {}
    set(state => {
      if (state.notices.some(notice => notice.id === id)) return state
      const notices = [{ id, terminalId, title, activity }, ...state.notices.filter(n => n.terminalId !== terminalId)].slice(0, 50)
      try { localStorage.setItem('worktreehub.notices.v1', JSON.stringify(notices)) } catch {}
      return { notices }
    })
    if (document.hidden && localStorage.getItem('worktreehub.desktopNotifications') === '1' &&
        'Notification' in window && Notification.permission === 'granted') {
      try { new Notification(`${title}: ${activityLabels[activity.state]}`, { tag: terminalId }) } catch {}
    }
  },
  dismiss: terminalId => set(state => {
    const notices = terminalId ? state.notices.filter(n => n.terminalId !== terminalId) : []
    try { localStorage.setItem('worktreehub.notices.v1', JSON.stringify(notices)) } catch {}
    return { notices }
  }),
}))
