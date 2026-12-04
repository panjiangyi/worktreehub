import type { FileLink, FileLocation } from './terminal-file-links.js'
import type { ILink, ILinkProvider, Terminal } from '@xterm/xterm'
import { isSafeWebUrl, openTerminalWebUrl } from './terminal-links.js'

type Cell = [number, number]
type SelectionService = {
  _handleSingleClick(event: MouseEvent): void
  _model: { selectionStart?: Cell }
}

// xterm 5.5 has no public pointer hit-testing API. Keep these version-specific
// hooks together; providers retain their own URL parsing and wrapped-line logic.
export function installTerminalMouseHandling(term: Terminal, container: HTMLElement, onFileClick?: (location: FileLocation) => void) {
  const core = (term as unknown as { _core: {
    screenElement: HTMLElement
    _mouseService: { getCoords(event: MouseEvent, element: HTMLElement, cols: number, rows: number): Cell | undefined }
    _linkProviderService: { linkProviders: ILinkProvider[] }
    _selectionService: SelectionService
  } })._core
  const getCell = (event: MouseEvent): Cell | undefined => {
    const cell = core._mouseService.getCoords(event, core.screenElement, term.cols, term.rows)
    return cell && [cell[0], cell[1] + term.buffer.active.viewportY]
  }
  const selection = core._selectionService
  const singleClick = selection._handleSingleClick
  selection._handleSingleClick = function (event) {
    singleClick.call(this, event)
    const cell = getCell(event)
    if (!cell || !this._model.selectionStart) return
    let col = cell[0] - 1
    const row = cell[1] - 1
    // A wide character's continuation cell belongs to the same character.
    if (term.buffer.active.getLine(row)?.getCell(col)?.getWidth() === 0) col--
    this._model.selectionStart = [Math.max(0, col), row]
  }

  let start: { x: number; y: number; cell: Cell } | undefined
  let dragged = false
  const down = (event: MouseEvent) => {
    const cell = getCell(event)
    start = event.button === 0 && event.detail === 1 && cell
      ? { x: event.clientX, y: event.clientY, cell } : undefined
    dragged = false
  }
  const move = (event: MouseEvent) => {
    if (start && (Math.abs(event.clientX - start.x) > 3 || Math.abs(event.clientY - start.y) > 3)) dragged = true
  }
  const up = (event: MouseEvent) => {
    const pressed = start
    move(event)
    start = undefined
    if (!pressed || dragged || event.button !== 0 || !container.contains(event.target as Node)) return
    const cell = getCell(event)
    if (!cell || cell[0] !== pressed.cell[0] || cell[1] !== pressed.cell[1]) return
    for (const provider of core._linkProviderService.linkProviders) {
      // The built-in OSC and web providers answer synchronously. Opening here
      // preserves browser user activation and doesn't depend on stale hover state.
      let hit: ILink | undefined
      provider.provideLinks(cell[1], (links) => {
        hit = links?.find(({ range }) =>
          cell[1] >= range.start.y && cell[1] <= range.end.y &&
          (cell[1] !== range.start.y || cell[0] >= range.start.x) &&
          (cell[1] !== range.end.y || cell[0] <= range.end.x))
      })
      if (hit) {
        if (isSafeWebUrl(hit.text)) openTerminalWebUrl(hit.text)
        else if ((hit as FileLink).fileLocation) onFileClick?.((hit as FileLink).fileLocation)
        break
      }
    }
  }
  container.addEventListener('mousedown', down, true)
  document.addEventListener('mousemove', move, true)
  document.addEventListener('mouseup', up, true)
  return () => {
    selection._handleSingleClick = singleClick
    container.removeEventListener('mousedown', down, { capture: true })
    document.removeEventListener('mousemove', move, { capture: true })
    document.removeEventListener('mouseup', up, { capture: true })
  }
}
