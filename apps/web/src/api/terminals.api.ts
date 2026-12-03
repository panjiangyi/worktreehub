import { apiFetch } from './client.js'
import type {
  TerminalSession,
  CreateTerminalInput,
  UpdateTerminalInput,
  OpenDirectoryTerminalInput,
  OpenDirectoryTerminalResult,
  CreateDirectoryTerminalInput,
} from '@worktreehub/shared'

export async function listTerminals(): Promise<TerminalSession[]> {
  return apiFetch('/api/terminals')
}

export async function createTerminal(
  worktreeId: string,
  input: CreateTerminalInput = {}
): Promise<TerminalSession> {
  return apiFetch(`/api/worktrees/${worktreeId}/terminals`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function openDirectoryTerminal(
  input: OpenDirectoryTerminalInput
): Promise<OpenDirectoryTerminalResult> {
  return apiFetch('/api/terminals/directory/open', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function createDirectoryTerminal(
  input: CreateDirectoryTerminalInput
): Promise<TerminalSession> {
  return apiFetch('/api/terminals/directory', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export async function updateTerminal(
  terminalId: string,
  input: UpdateTerminalInput
): Promise<TerminalSession> {
  return apiFetch(`/api/terminals/${terminalId}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  })
}

export async function deleteTerminal(terminalId: string): Promise<void> {
  await apiFetch(`/api/terminals/${terminalId}`, { method: 'DELETE' })
}

export async function restartTerminal(terminalId: string): Promise<TerminalSession> {
  return apiFetch(`/api/terminals/${terminalId}/restart`, { method: 'POST' })
}

export async function resolveTerminalFile(terminalId: string, path: string): Promise<{ path: string }> {
  return apiFetch(`/api/terminals/${terminalId}/file`, { method: 'POST', body: JSON.stringify({ path }) })
}

export async function listTerminalHistory(terminalId: string): Promise<import('@worktreehub/shared').TerminalHistoryEntry[]> {
  return apiFetch(`/api/terminals/${terminalId}/history`)
}

export async function getTerminalHistory(terminalId: string, historyId: string): Promise<import('@worktreehub/shared').TerminalHistoryContent> {
  return apiFetch(`/api/terminals/${terminalId}/history/${historyId}`)
}
