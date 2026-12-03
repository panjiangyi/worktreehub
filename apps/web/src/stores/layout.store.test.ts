import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalSession } from '@worktreehub/shared'

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

describe('restore workspace layout', () => {
  it('keeps saved positions and active scope when terminal processes need restart', async () => {
    const data = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => data.set(key, value),
      removeItem: (key: string) => data.delete(key),
    })
    const layout = [
      { i: 'one', x: 0, y: 0, w: 8, h: 12, minW: 2, minH: 2 },
      { i: 'two', x: 8, y: 0, w: 4, h: 12, minW: 2, minH: 2 },
    ]
    data.set('worktreehub.gridLayouts.byScope.v1', JSON.stringify({ scope: layout }))
    data.set('worktreehub.gridLayouts.tiled.v1', '1')
    data.set('worktreehub.activeScopeId', 'scope')
    const { useLayoutStore } = await import('./layout.store.js')
    const terminals = ['one', 'two'].map((id, index) => ({
      id, scopeId: 'scope', title: id, status: index === 0 ? 'disconnected' : 'running', updatedAt: '2026-12-03',
    })) as TerminalSession[]
    expect(useLayoutStore.getState().reconcileWithTerminals(terminals)).toBe('scope')
    expect(useLayoutStore.getState().getCurrentLayout()).toMatchObject(layout)
    // Simulate reloading the browser with the same storage and stopped sessions.
    vi.resetModules()
    const restored = (await import('./layout.store.js')).useLayoutStore
    expect(restored.getState().reconcileWithTerminals(terminals.map(t => ({ ...t, status: 'disconnected' })))).toBe('scope')
    expect(restored.getState().getCurrentLayout()).toMatchObject(layout)
    expect(restored.getState().terminalIdToTitle).toEqual({ one: 'one', two: 'two' })
  })
})
