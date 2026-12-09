import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { AppError } from '../utils/app-error.js'
import type { TicketManager } from '../modules/tickets/ticket-manager.js'
import type { TicketLauncher } from '../modules/tickets/ticket-launcher.js'

const listSchema = z.object({
  provider: z.string().min(1).max(80),
  scope: z.enum(['mine', 'all']).default('mine'),
  includeClosed: z.enum(['true', 'false']).default('false'),
  cursor: z.string().max(2048).optional(),
}).strict()
const startSchema = z.object({
  provider: z.string().min(1).max(80), id: z.string().min(1).max(256),
  projectId: z.string().min(1).max(256), agent: z.enum(['claude', 'codex']),
}).strict()

export async function registerTicketRoutes(app: FastifyInstance, manager: TicketManager, launcher: TicketLauncher) {
  app.get('/api/tickets/providers', async () => manager.listProviders())
  app.get('/api/tickets', async request => {
    const parsed = listSchema.safeParse(request.query)
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Invalid ticket query')
    const { provider, scope, includeClosed, cursor } = parsed.data
    return manager.list(provider, { scope, includeClosed: includeClosed === 'true', cursor })
  })
  app.post('/api/tickets/start', async request => {
    const parsed = startSchema.safeParse(request.body)
    if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Invalid ticket launch request')
    const { provider, id, projectId, agent } = parsed.data
    return launcher.start(provider, id, projectId, agent)
  })
}
