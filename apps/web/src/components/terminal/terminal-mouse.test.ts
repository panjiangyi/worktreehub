import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Terminal } from '@xterm/xterm'
import { installTerminalMouseHandling } from './terminal-mouse.js'
import { openTerminalWebUrl } from './terminal-links.js'
import type { FileLocation } from './terminal-file-links.js'

vi.mock('./terminal-links.js', () => ({
  isSafeWebUrl: (value: string) => /^https?:\/\//.test(value),
  openTerminalWebUrl: vi.fn(),
}))
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })

type FakeLink = {
  text: string
  range: { start: { x: number; y: number }; end: { x: number; y: number } }
  fileLocation?: FileLocation
}

const webLink: FakeLink = { text: 'https://example.com', range: { start: { x: 2, y: 11 }, end: { x: 20, y: 12 } } }

function setup(wide = false, links: FakeLink[] = [webLink], onFileClick?: (location: FileLocation) => void) {
  const container = Object.assign(new EventTarget(), { contains: (target: unknown) => target === doc })
  const doc = new EventTarget()
  vi.stubGlobal('document', doc)
  const selection = {
    _model: { selectionStart: [3, 0] },
    _handleSingleClick: vi.fn(),
  }
  const provider = { provideLinks: vi.fn((_y, callback) => callback(links)) }
  const term = {
    cols: 80, rows: 24,
    buffer: { active: { viewportY: 10, getLine: () => ({ getCell: () => ({ getWidth: () => wide ? 0 : 1 }) }) } },
    _core: {
      screenElement: container,
      _mouseService: { getCoords: (event: MouseEvent) => [Math.floor(event.clientX / 10) + 1, Math.floor(event.clientY / 20) + 1] },
      _selectionService: selection,
      _linkProviderService: { linkProviders: [provider] },
    },
  }
  const dispose = installTerminalMouseHandling(term as unknown as Terminal, container as unknown as HTMLElement, onFileClick)
  const fire = (target: EventTarget, type: string, x = 27, y = 10, detail = 1) => {
    target.dispatchEvent(Object.assign(new Event(type), { clientX: x, clientY: y, button: 0, detail }))
  }
  return { container, doc, selection, provider, dispose, fire }
}

describe('terminal mouse handling', () => {
  it('opens links on a single click without any preceding hover, once', () => {
    const { container, doc, fire, dispose, provider } = setup()
    fire(container, 'mousedown')
    fire(doc, 'mouseup')
    expect(provider.provideLinks).toHaveBeenCalledWith(11, expect.any(Function))
    expect(openTerminalWebUrl).toHaveBeenCalledExactlyOnceWith('https://example.com')
    dispose()
    fire(container, 'mousedown'); fire(doc, 'mouseup')
    expect(openTerminalWebUrl).toHaveBeenCalledTimes(1)
  })

  it('does not open links while dragging, including dragging away and back', () => {
    const { container, doc, fire, dispose } = setup()
    fire(container, 'mousedown')
    fire(doc, 'mousemove', 90)
    fire(doc, 'mouseup')
    expect(openTerminalWebUrl).not.toHaveBeenCalled()
    dispose()
  })

  it('opens a link on its wrapped continuation row', () => {
    const { container, doc, fire, dispose } = setup()
    fire(container, 'mousedown', 27, 30)
    fire(doc, 'mouseup', 27, 30)
    expect(openTerminalWebUrl).toHaveBeenCalledOnce()
    dispose()
  })

  it('does not open a link on double click or outside its range', () => {
    const { container, doc, fire, dispose } = setup()
    fire(container, 'mousedown', 27, 10, 2)
    fire(doc, 'mouseup', 27, 10, 2)
    fire(container, 'mousedown', 0)
    fire(doc, 'mouseup', 0)
    expect(openTerminalWebUrl).not.toHaveBeenCalled()
    dispose()
  })

  it('reports a clicked file path so it can be copied instead of opened', () => {
    const onFileClick = vi.fn()
    const fileLink: FakeLink = {
      text: 'src/app.ts',
      range: { start: { x: 2, y: 11 }, end: { x: 20, y: 12 } },
      fileLocation: { path: 'src/app.ts', line: 42, column: 7 },
    }
    const { container, doc, fire, dispose } = setup(false, [fileLink], onFileClick)
    fire(container, 'mousedown')
    fire(doc, 'mouseup')
    expect(onFileClick).toHaveBeenCalledExactlyOnceWith({ path: 'src/app.ts', line: 42, column: 7 })
    expect(openTerminalWebUrl).not.toHaveBeenCalled()
    dispose()
  })

  it.each([false, true])('includes the character under the initial press (wide=%s)', (wide) => {
    const { selection, dispose } = setup(wide)
    selection._handleSingleClick({ clientX: 27, clientY: 10 } as MouseEvent)
    expect(selection._model.selectionStart).toEqual([wide ? 1 : 2, 10])
    dispose()
  })
})
