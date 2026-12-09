import type { Ticket, TicketPage, TicketProviderInfo, TicketQuery } from '@worktreehub/shared'
import { AppError } from '../../utils/app-error.js'

export interface TicketProvider extends TicketProviderInfo {
  list(query: TicketQuery): Promise<TicketPage>
  get(id: string): Promise<Ticket>
}

/** Provider-neutral registry; adapters own authentication and upstream schemas. */
export class TicketManager {
  private readonly providers = new Map<string, TicketProvider>()
  register(provider: TicketProvider): void {
    if (this.providers.has(provider.id)) throw new Error('Duplicate ticket provider: ' + provider.id)
    this.providers.set(provider.id, provider)
  }
  listProviders(): TicketProviderInfo[] {
    return Array.from(this.providers.values(), ({ id, name }) => ({ id, name }))
  }
  private resolve(id: string): TicketProvider {
    const provider = this.providers.get(id)
    if (!provider) throw new AppError('TICKET_PROVIDER_NOT_FOUND', 'Ticket provider is not configured', 404)
    return provider
  }
  list(provider: string, query: TicketQuery): Promise<TicketPage> {
    return this.resolve(provider).list(query)
  }
  get(provider: string, id: string): Promise<Ticket> {
    return this.resolve(provider).get(id)
  }
}
