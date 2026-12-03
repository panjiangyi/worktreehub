import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

type ShellLaunchConfig = {
  shell: string
  args: string[]
  env: Record<string, string>
}

let promptDir: string | null = null

function ensurePromptDir(): string {
  if (promptDir) return promptDir

  promptDir = fs.mkdtempSync(path.join(os.tmpdir(), 'worktreehub-shell-'))

  const bashrc = String.raw`if [ -r "$HOME/.bashrc" ]; then
  . "$HOME/.bashrc"
fi

if [ -n "$PS1" ]; then
  PROMPT_DIRTRIM=1
  PS1='\[\e[32m\]\u@\h\[\e[0m\]:\[\e[34m\]\W\[\e[0m\]\$ '
  PS0="${'$'}{PS0}"$'\e]133;C\a'
  __worktreehub_prompt() {
    local exit_status=$?
    printf '\033]133;D;%s\007' "$exit_status"
    return "$exit_status"
  }
  if declare -p PROMPT_COMMAND 2>/dev/null | command grep -q 'declare -a'; then
    PROMPT_COMMAND=(__worktreehub_prompt "${'$'}{PROMPT_COMMAND[@]}")
  else
    PROMPT_COMMAND="__worktreehub_prompt${'$'}{PROMPT_COMMAND:+;$PROMPT_COMMAND}"
  fi
fi
`

  const zshrc = String.raw`if [ -n "$WORKTREEHUB_ORIGINAL_ZDOTDIR" ] && [ -r "$WORKTREEHUB_ORIGINAL_ZDOTDIR/.zshrc" ]; then
  source "$WORKTREEHUB_ORIGINAL_ZDOTDIR/.zshrc"
elif [ -r "$HOME/.zshrc" ]; then
  source "$HOME/.zshrc"
fi

if [[ -o interactive ]]; then
  PROMPT='%F{green}%n@%m%f:%F{blue}%1~%f %# '
  __worktreehub_preexec() { printf '\033]133;C\007'; }
  __worktreehub_precmd() {
    local exit_status=$?
    printf '\033]133;D;%s\007' "$exit_status"
    return 0
  }
  preexec_functions=(__worktreehub_preexec "${'$'}{preexec_functions[@]}")
  precmd_functions=(__worktreehub_precmd "${'$'}{precmd_functions[@]}")
fi
`

  fs.writeFileSync(path.join(promptDir, 'bashrc'), bashrc, { mode: 0o600 })
  fs.writeFileSync(path.join(promptDir, '.zshrc'), zshrc, { mode: 0o600 })
  return promptDir
}

function shellName(shell: string): string {
  return path.basename(shell)
}

export function buildShellLaunchConfig(shell: string): ShellLaunchConfig {
  if (process.env.WORKTREEHUB_COMPACT_PROMPT === '0') {
    return { shell, args: [], env: {} }
  }

  const name = shellName(shell)
  if (name === 'bash') {
    const dir = ensurePromptDir()
    return {
      shell,
      args: ['--rcfile', path.join(dir, 'bashrc'), '-i'],
      env: {
        PROMPT_DIRTRIM: '1',
      },
    }
  }

  if (name === 'zsh') {
    const dir = ensurePromptDir()
    return {
      shell,
      args: [],
      env: {
        ZDOTDIR: dir,
        WORKTREEHUB_ORIGINAL_ZDOTDIR: process.env.ZDOTDIR ?? '',
      },
    }
  }

  return { shell, args: [], env: {} }
}
