import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { buildShellLaunchConfig } from './compact-prompt.js'
import { ShellActivityParser } from './shell-activity.js'
import type { TerminalActivity } from '@worktreehub/shared'

describe('shell integration', () => {
  it('reports real bash command completion without replacing an existing prompt hook', () => {
    const launch = buildShellLaunchConfig('/bin/bash')
    const generated = fs.readFileSync(launch.args[1], 'utf8')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wth-shell-integration-test-'))
    try {
      const rc = path.join(dir, 'bashrc')
      // Keep this test independent of the machine owner's interactive config.
      fs.writeFileSync(rc, 'exec 1>&2\n' + generated.replace(/if \[ -r "\$HOME\/\.bashrc" \]; then[\s\S]*?fi/, 'PROMPT_COMMAND=(\'printf "old-hook\\n"\')'))
      const process = spawnSync('/bin/bash', ['--rcfile', rc, '-i'], { input: 'true\nfalse\nexit\n', encoding: 'utf8', timeout: 5000 })
      expect(process.error).toBeUndefined()
      const events: TerminalActivity[] = []
      new ShellActivityParser(event => events.push(event)).feed(process.stdout + process.stderr)
      expect(events.filter(event => event.state === 'completed' || event.state === 'failed').map(event => event.exitCode)).toEqual([0, 1])
      expect(process.stderr).toContain('old-hook')
    } finally { fs.rmSync(dir, { recursive: true, force: true }) }
  })
})
