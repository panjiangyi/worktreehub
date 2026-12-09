import { describe, expect, it, vi } from 'vitest'
import { TicketManager } from './ticket-manager.js'
import { LinearTicketProvider } from './linear-provider.js'
import { agentLaunch, ticketBranch } from './ticket-launcher.js'
import type { Ticket } from '@worktreehub/shared'

const issue = { id: 'uuid', identifier: 'ALA-1', title: 'Fix bug', description: '$(touch /tmp/unwanted)', url: 'https://linear.app/demo/issue/ALA-1', priority: 2, updatedAt: '2026-01-01', state: { name: 'Todo', type: 'unstarted' }, assignee: null, team: { key: 'ALA' }, project: null }
describe('ticket manager', () => {
  it('routes provider queries and preserves cursors', async () => {
    const request = vi.fn(async (_url: string | URL | Request, _options?: RequestInit) => new Response(JSON.stringify({ data: { viewer: { assignedIssues: { nodes: [issue], pageInfo: { hasNextPage: true, endCursor: 'next' } } } } })))
    const manager = new TicketManager()
    manager.register(new LinearTicketProvider('secret', request))
    const result = await manager.list('linear', { scope: 'mine', includeClosed: false })
    expect(result.nextCursor).toBe('next')
    expect(result.tickets[0]?.identifier).toBe('ALA-1')
    const options = request.mock.calls[0][1]!
    expect(options.headers).toEqual({ Authorization: 'secret', 'Content-Type': 'application/json' })
    expect(JSON.parse(String(options.body)).query).toContain('assignedIssues')
    expect(() => manager.register(new LinearTicketProvider('secret'))).toThrow()
  })
  it('rejects upstream GraphQL errors even on HTTP 200', async () => {
    const provider = new LinearTicketProvider('secret', async () => new Response(JSON.stringify({ errors: [{ message: 'secret' }] })))
    await expect(provider.get('ALA-1')).rejects.toMatchObject({ code: 'TICKET_UPSTREAM_ERROR' })
  })
  it('uses deterministic safe branches and passes ticket text as argv', () => {
    const ticket: Ticket = { provider: 'linear', ...issue, status: 'Todo', statusType: 'unstarted', team: 'ALA' }
    expect(ticketBranch(ticket)).toMatch(/^ticket-linear-ala-1-[a-f0-9]{16}$/)
    expect(ticketBranch({ ...ticket, id: 'other' })).not.toBe(ticketBranch(ticket))
    const launch = agentLaunch(ticket, 'codex', 'pnpm install')
    expect(launch.args[1]).not.toContain(ticket.description)
    expect(launch.args[5]).toContain(ticket.description)
    expect(launch.args[3]).toBe('pnpm install')
  })
})
