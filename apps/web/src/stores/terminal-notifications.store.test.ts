import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

async function setup() {
  const data = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  })
  vi.stubGlobal('document', { hidden: false })
  vi.stubGlobal('window', {})
  return (await import('./terminal-notifications.store.js')).useTerminalNotifications
}

describe('terminal alerts', () => {
  it('shows long command completions and failures without flooding alerts for short commands', async () => {
    const store = await setup()
    store.getState().add('one', 'Build', { state: 'running', at: '2026-12-03T00:00:00.000Z' })
    store.getState().add('one', 'Build', { state: 'completed', durationMs: 100, at: '2026-12-03T00:00:00.100Z' })
    expect(store.getState().notices).toHaveLength(0)
    store.getState().add('one', 'Build', { state: 'completed', durationMs: 1500, at: '2026-12-03T00:00:02.000Z' })
    store.getState().add('two', 'Tests', { state: 'failed', exitCode: 1, at: '2026-12-03T00:00:03.000Z' })
    expect(store.getState().notices.map(n => n.activity.state)).toEqual(['failed', 'completed'])
  })
  it('retains unread alerts across reloads and does not resurrect a dismissed alert on reconnect', async () => {
    const store = await setup()
    const activity = { state: 'attention' as const, at: '2026-12-03T00:00:00.000Z' }
    store.getState().add('one', 'Agent', activity)
    vi.resetModules()
    const reloaded = (await import('./terminal-notifications.store.js')).useTerminalNotifications
    expect(reloaded.getState().notices).toHaveLength(1)
    reloaded.getState().dismiss('one')
    reloaded.getState().add('one', 'Agent', activity)
    expect(reloaded.getState().notices).toHaveLength(0)
  })
})
