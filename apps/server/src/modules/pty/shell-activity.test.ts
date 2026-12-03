import { describe, expect, it, vi } from 'vitest'
import { ShellActivityParser } from './shell-activity.js'

describe('shell activity', () => {
  it('reports a command and its real exit status across arbitrary chunk boundaries', () => {
    const emit = vi.fn()
    const parser = new ShellActivityParser(emit)
    parser.feed('\x1b]133;D;0\x07') // startup prompt is not a completed task
    expect(emit).not.toHaveBeenCalled()
    for (const char of '\x1b]133;C\x07output\x1b]133;D;2\x1b\\') parser.feed(char)
    expect(emit.mock.calls.map(([event]) => event.state)).toEqual(['running', 'failed'])
    expect(emit.mock.calls[1][0]).toMatchObject({ exitCode: 2, durationMs: expect.any(Number) })
  })
  it('ignores OSC terminator bells but recognizes attention bells and notifications', () => {
    const emit = vi.fn()
    const parser = new ShellActivityParser(emit)
    parser.feed('\x1b]0;title\x07\x1b]11;rgb:abcd\x07\x1b]9;4;1;50\x07')
    expect(emit).not.toHaveBeenCalled()
    parser.feed('\x07\x1b]9;Needs input\x07\x1b]777;notify;Title;Body\x1b\\')
    expect(emit.mock.calls.map(([event]) => event.state)).toEqual(['attention', 'attention', 'attention'])
  })
  it('does not treat silence, ordinary output or a repeated prompt as completion', () => {
    const emit = vi.fn()
    const parser = new ShellActivityParser(emit)
    parser.feed('\x1b]133;C\x07$ Done: failed?\r\n')
    expect(emit).toHaveBeenCalledTimes(1)
    parser.feed('\x1b]133;D;0\x07\x1b]133;D;0\x07')
    expect(emit.mock.calls.map(([event]) => event.state)).toEqual(['running', 'completed'])
  })
})
