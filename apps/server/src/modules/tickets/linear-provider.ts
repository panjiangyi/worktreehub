import type { Ticket, TicketPage, TicketQuery } from '@worktreehub/shared'
import { AppError } from '../../utils/app-error.js'
import type { TicketProvider } from './ticket-manager.js'

type Issue = {
  id: string; identifier: string; title: string; description: string | null
  url: string; priority: number; updatedAt: string
  state: { name: string; type: string }
  assignee: { name: string } | null
  team: { key: string } | null
  project: { name: string } | null
}
type Connection = { nodes: Issue[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }
const fields = 'id identifier title description url priority updatedAt state { name type } assignee { name } team { key } project { name }'
function normalize(issue: Issue): Ticket {
  return { provider: 'linear', id: issue.id, identifier: issue.identifier, title: issue.title,
    description: issue.description, url: issue.url, status: issue.state.name, statusType: issue.state.type,
    priority: issue.priority, assignee: issue.assignee?.name ?? null, team: issue.team?.key ?? null,
    project: issue.project?.name ?? null, updatedAt: issue.updatedAt }
}

export class LinearTicketProvider implements TicketProvider {
  readonly id = 'linear'
  readonly name = 'Linear'
  constructor(private readonly apiKey: string, private readonly request: typeof fetch = fetch) {}

  private async graphql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
    try {
      const response = await this.request('https://api.linear.app/graphql', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15000),
        headers: { Authorization: this.apiKey, 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, variables }),
      })
      if (response.status === 401 || response.status === 403) {
        throw new AppError('TICKET_AUTH_FAILED', 'Linear API key is invalid or lacks access', 502)
      }
      if (response.status === 429) throw new AppError('TICKET_RATE_LIMIT', 'Linear rate limit reached; retry later', 429)
      if (!response.ok) throw new AppError('TICKET_UPSTREAM_ERROR', 'Linear API request failed', 502)
      const result = await response.json() as { data?: T; errors?: unknown[] }
      if (result.errors?.length || !result.data) throw new AppError('TICKET_UPSTREAM_ERROR', 'Linear rejected the query; check API key permissions and rate limits', 502)
      return result.data
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError('TICKET_UPSTREAM_ERROR', 'Could not connect to Linear', 502)
    }
  }
  async list(query: TicketQuery): Promise<TicketPage> {
    const filter = query.includeClosed ? '' : ', filter: { state: { type: { nin: ["completed", "canceled"] } } }'
    const connection = '(first: 50, after: $after, orderBy: updatedAt' + filter + ') { nodes { ' + fields + ' } pageInfo { hasNextPage endCursor } }'
    const mine = query.scope === 'mine'
    const selection = mine ? 'viewer { assignedIssues' + connection + ' }' : 'issues' + connection
    const data = await this.graphql<{ viewer?: { assignedIssues: Connection }; issues?: Connection }>(
      'query Tickets($after: String) { ' + selection + ' }', { after: query.cursor ?? null })
    const page = mine ? data.viewer?.assignedIssues : data.issues
    if (!page) throw new AppError('TICKET_UPSTREAM_ERROR', 'Linear returned no issue connection', 502)
    return { tickets: page.nodes.map(normalize), nextCursor: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null }
  }
  async get(id: string): Promise<Ticket> {
    const data = await this.graphql<{ issue: Issue | null }>(
      'query Ticket($id: String!) { issue(id: $id) { ' + fields + ' } }', { id })
    if (!data.issue) throw new AppError('TICKET_NOT_FOUND', 'Ticket not found', 404)
    return normalize(data.issue)
  }
}
