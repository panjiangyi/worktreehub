export type Ticket = {
  provider: string
  id: string
  identifier: string
  title: string
  description: string | null
  url: string
  status: string
  statusType: string
  priority: number
  assignee: string | null
  team: string | null
  project: string | null
  updatedAt: string
}
export type TicketPage = { tickets: Ticket[]; nextCursor: string | null }
export type TicketQuery = { scope: 'mine' | 'all'; includeClosed: boolean; cursor?: string }
export type TicketProviderInfo = { id: string; name: string }
export type TicketAgent = 'claude' | 'codex'
