import { useTerminalNotifications } from './terminal-notifications.store.js'
import { create } from 'zustand'
import type {
  TerminalSession,
  CreateTerminalInput,
  OpenDirectoryTerminalInput,
} from '@worktreehub/shared'
import * as terminalsApi from '../api/terminals.api.js'
import { useLayoutStore } from './layout.store.js'
import { terminalSocket } from '../ws/terminal-socket.js'

type TerminalStore = {
  terminals: TerminalSession[]
  activeScopeId: string | null
  loading: boolean
  error: string | null

  loadTerminals: () => Promise<void>
  openTerminalForWorktree: (worktreeId: string) => Promise<void>
  openDirectoryTerminal: (input: OpenDirectoryTerminalInput) => Promise<void>
  createNewTerminalForWorktree: (worktreeId: string) => Promise<void>
  createNewTerminalForScope: (scopeId: string) => Promise<void>
  createTerminal: (worktreeId: string, input?: CreateTerminalInput) => Promise<TerminalSession>
  closeTerminal: (terminalId: string) => Promise<void>
  closeScopeTerminals: (scopeId: string) => Promise<void>
  renameTerminal: (terminalId: string, title: string) => Promise<void>
  restartTerminal: (terminalId: string) => Promise<void>
  setActiveScope: (scopeId: string | null) => void
  handleTerminalExit: (terminalId: string, exitCode: number | null) => void
}

function newestTerminalFirst(a: TerminalSession, b: TerminalSession): number {
  return (b.lastActiveAt ?? b.updatedAt).localeCompare(a.lastActiveAt ?? a.updatedAt)
}

function pickFallbackScopeId(terminals: TerminalSession[], removedScopeId: string): string | null {
  const visibleScopeIds = Array.from(new Set(
    [...terminals]
      .filter(terminal => terminal.scopeId !== removedScopeId)
      .sort(newestTerminalFirst)
      .map((terminal) => terminal.scopeId)
  ))
  return visibleScopeIds[0] ?? null
}

export const useTerminalStore = create<TerminalStore>((set, get) => ({
  terminals: [],
  activeScopeId: localStorage.getItem('worktreehub.activeScopeId') ?? localStorage.getItem('worktreehub.activeWorktreeId'),
  loading: false,
  error: null,

  loadTerminals: async () => {
    set({ loading: true, error: null })
    try {
      const terminals = await terminalsApi.listTerminals()
      const activeScopeId = useLayoutStore.getState().reconcileWithTerminals(terminals)
      for (const terminal of terminals) {
        if (terminal.activity) useTerminalNotifications.getState().add(terminal.id, terminal.title, terminal.activity)
      }
      set({ terminals, activeScopeId, loading: false })
    } catch (error) {
      set({ error: (error as Error).message, loading: false })
    }
  },

  openTerminalForWorktree: async (worktreeId: string) => {
    const { terminals } = get()

    get().setActiveScope(worktreeId)

    const running = terminals
      .filter((t) => t.worktreeId === worktreeId && t.status === 'running')
      .sort((a, b) => (b.lastActiveAt ?? '').localeCompare(a.lastActiveAt ?? ''))

    if (running[0]) {
      useLayoutStore.getState().addPaneForTerminal(worktreeId, running[0].id, running[0].title)
      return
    }

    const terminal = await get().createTerminal(worktreeId)
    useLayoutStore.getState().addPaneForTerminal(worktreeId, terminal.id, terminal.title)
  },

  openDirectoryTerminal: async (input) => {
    set({ loading: true, error: null })
    try {
      const result = await terminalsApi.openDirectoryTerminal(input)
      const { terminal } = result
      set((state) => ({
        terminals: state.terminals.some((item) => item.id === terminal.id)
          ? state.terminals.map((item) => (item.id === terminal.id ? terminal : item))
          : [...state.terminals, terminal],
        loading: false,
      }))
      get().setActiveScope(terminal.scopeId)
      useLayoutStore.getState().addPaneForTerminal(terminal.scopeId, terminal.id, terminal.title)
    } catch (error) {
      set({ error: (error as Error).message, loading: false })
      throw error
    }
  },

  createNewTerminalForWorktree: async (worktreeId: string) => {
    get().setActiveScope(worktreeId)
    const terminal = await get().createTerminal(worktreeId)
    useLayoutStore.getState().addPaneForTerminal(worktreeId, terminal.id, terminal.title)
  },

  createNewTerminalForScope: async (scopeId: string) => {
    const existing = get().terminals.find((terminal) => terminal.scopeId === scopeId)
    if (!existing) {
      throw new Error('Scope not found')
    }

    get().setActiveScope(scopeId)

    let terminal: TerminalSession
    if (existing.scopeType === 'directory') {
      terminal = await terminalsApi.createDirectoryTerminal({ scopeId })
      set((state) => ({
        terminals: state.terminals.some(t => t.id === terminal.id)
          ? state.terminals.map(t => t.id === terminal.id ? { ...terminal, activity: terminal.activity ?? t.activity } : t)
          : [...state.terminals, terminal],
      }))
    } else {
      if (!existing.worktreeId) {
        throw new Error('Worktree not found')
      }
      terminal = await get().createTerminal(existing.worktreeId)
    }

    useLayoutStore.getState().addPaneForTerminal(scopeId, terminal.id, terminal.title)
  },

  createTerminal: async (worktreeId: string, input: CreateTerminalInput = {}) => {
    set({ loading: true, error: null })
    try {
      const terminal = await terminalsApi.createTerminal(worktreeId, input)
      set((state) => ({
        terminals: state.terminals.some(t => t.id === terminal.id)
          ? state.terminals.map(t => t.id === terminal.id ? { ...terminal, activity: terminal.activity ?? t.activity } : t)
          : [...state.terminals, terminal],
        loading: false,
      }))
      return terminal
    } catch (error) {
      set({ error: (error as Error).message, loading: false })
      throw error
    }
  },

  closeTerminal: async (terminalId: string) => {
    const terminal = get().terminals.find((t) => t.id === terminalId)
    const scopeId = terminal?.scopeId ?? get().activeScopeId

    try {
      await terminalsApi.deleteTerminal(terminalId)
    } catch (error) {
      set({ error: (error as Error).message })
      return
    }

    useTerminalNotifications.getState().dismiss(terminalId)
    set((state) => ({
      terminals: state.terminals.filter((t) => t.id !== terminalId),
    }))

    if (scopeId) {
      useLayoutStore.getState().removePane(scopeId, terminalId)
      if (!get().terminals.some(item => item.scopeId === scopeId) && get().activeScopeId === scopeId) {
        get().setActiveScope(pickFallbackScopeId(get().terminals, scopeId))
      }
    }
  },

  closeScopeTerminals: async (scopeId: string) => {
    const { terminals, activeScopeId } = get()
    const terminalIds = terminals
      .filter((terminal) => terminal.scopeId === scopeId)
      .map((terminal) => terminal.id)

    if (activeScopeId === scopeId) {
      get().setActiveScope(pickFallbackScopeId(terminals, scopeId))
    }

    await Promise.all(terminalIds.map((terminalId) => get().closeTerminal(terminalId)))
  },

  renameTerminal: async (terminalId: string, title: string) => {
    const normalized = title.trim()
    if (!normalized) return

    try {
      const terminal = await terminalsApi.updateTerminal(terminalId, { title: normalized })
      set((state) => ({
        terminals: state.terminals.map((t) => (t.id === terminalId ? terminal : t)),
      }))
      useLayoutStore.getState().setTerminalTitle(terminalId, terminal.title)
    } catch (error) {
      set({ error: (error as Error).message })
      throw error
    }
  },

  restartTerminal: async (terminalId: string) => {
    set({ loading: true, error: null })
    try {
      const terminal = await terminalsApi.restartTerminal(terminalId)
      set((state) => ({
        terminals: state.terminals.map((t) => (t.id === terminalId ? terminal : t)),
        loading: false,
      }))
    } catch (error) {
      set({ error: (error as Error).message, loading: false })
      throw error
    }
  },

  setActiveScope: (scopeId: string | null) => {
    set({ activeScopeId: scopeId })
    useLayoutStore.getState().setActiveScope(scopeId)
    if (scopeId) {
      localStorage.setItem('worktreehub.activeScopeId', scopeId)
    } else {
      localStorage.removeItem('worktreehub.activeScopeId')
    }
  },

  handleTerminalExit: (terminalId, exitCode) => {
    const terminal = get().terminals.find((item) => item.id === terminalId)
    if (!terminal || (terminal.status === 'exited' && terminal.exitCode === exitCode)) {
      return
    }

    useTerminalNotifications.getState().add(terminalId, terminal.title, { state: exitCode === 0 ? 'completed' : 'failed', at: new Date().toISOString(), durationMs: 1000, ...(exitCode === null ? {} : { exitCode }) })
    set((state) => ({
      terminals: state.terminals.map((item) => item.id === terminalId
        ? { ...item, status: 'exited', exitCode }
        : item),
    }))
  },
}))

terminalSocket.onMessage((message) => {
  switch (message.type) {
    case 'activity': {
      const terminal = useTerminalStore.getState().terminals.find(t => t.id === message.terminalId)
      useTerminalStore.setState(state => ({ terminals: state.terminals.map(t => t.id === message.terminalId ? { ...t, activity: message.activity } : t) }))
      useTerminalNotifications.getState().add(message.terminalId, terminal?.title ?? 'Terminal', message.activity)
      break
    }
    case 'exit':
      useTerminalStore.getState().handleTerminalExit(message.terminalId, message.exitCode)
      break

    case 'terminal-created': {
      const { terminal } = message
      useTerminalStore.setState(state => ({
        terminals: state.terminals.some(t => t.id === terminal.id)
          ? state.terminals.map(t => t.id === terminal.id ? { ...terminal, activity: terminal.activity ?? t.activity } : t)
          : [...state.terminals, terminal],
      }))

      if (terminal.status === 'running') {
        useLayoutStore.getState().addPaneForTerminal(terminal.scopeId, terminal.id, terminal.title)
        if (!useTerminalStore.getState().activeScopeId) {
          useTerminalStore.getState().setActiveScope(terminal.scopeId)
        }
      }
      break
    }

    case 'terminal-deleted': {
      const { terminalId, scopeId } = message
      useTerminalStore.setState(state => ({
        terminals: state.terminals.filter(t => t.id !== terminalId),
      }))

      useLayoutStore.getState().removePane(scopeId, terminalId)
      useTerminalNotifications.getState().dismiss(terminalId)

      const remaining = useTerminalStore.getState().terminals.filter(
        t => t.scopeId === scopeId
      )
      if (remaining.length === 0 && useTerminalStore.getState().activeScopeId === scopeId) {
        useTerminalStore.getState().setActiveScope(
          pickFallbackScopeId(useTerminalStore.getState().terminals, scopeId)
        )
      }
      break
    }

    case 'terminal-updated': {
      const { terminal } = message
      const previous = useTerminalStore.getState().terminals.find(t => t.id === terminal.id)
      if (previous?.status === 'running' && terminal.status === 'exited') {
        useTerminalStore.getState().handleTerminalExit(terminal.id, terminal.exitCode)
      }
      useTerminalStore.setState(state => ({
        terminals: state.terminals.some(t => t.id === terminal.id)
          ? state.terminals.map(t => t.id === terminal.id ? { ...terminal, activity: terminal.activity ?? t.activity } : t)
          : [...state.terminals, terminal],
      }))
      useLayoutStore.getState().setTerminalTitle(terminal.id, terminal.title)
      if (terminal.status === 'running') {
        useLayoutStore.getState().addPaneForTerminal(terminal.scopeId, terminal.id, terminal.title)
        if (!useTerminalStore.getState().activeScopeId) {
          useTerminalStore.getState().setActiveScope(terminal.scopeId)
        }
      }
      break
    }
  }
})

terminalSocket.onReconnect(() => {
  useTerminalStore.getState().loadTerminals()
})
