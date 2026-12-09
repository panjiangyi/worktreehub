import { createTerminalHistory } from './modules/pty/terminal-history.js'
import Fastify from 'fastify'
import { TicketManager } from './modules/tickets/ticket-manager.js'
import { LinearTicketProvider } from './modules/tickets/linear-provider.js'
import { TicketLauncher } from './modules/tickets/ticket-launcher.js'
import { registerTicketRoutes } from './routes/tickets.routes.js'
import { registerExternalTerminalRoutes } from './routes/external-terminal.routes.js'
import { registerExternalWorkspaceRoutes } from './routes/external-workspace.routes.js'
import cookie from '@fastify/cookie'
import websocket from '@fastify/websocket'
import path from 'node:path'
import fs from 'node:fs'
import type { AppConfig } from './config.js'
import { createDatabase } from './db/database.js'
import { createProjectRepository } from './db/repositories/project.repository.js'
import { createWorktreeRepository } from './db/repositories/worktree.repository.js'
import { createTerminalRepository } from './db/repositories/terminal.repository.js'
import { createProjectService } from './modules/projects/project.service.js'
import { createWorktreeService } from './modules/worktrees/worktree.service.js'
import { createTerminalService } from './modules/terminals/terminal.service.js'
import { createAuthService } from './modules/auth/auth.service.js'
import { createPtyManager } from './modules/pty/pty.manager.js'
import { createFsService } from './modules/fs/fs.service.js'
import { registerAuthRoutes } from './routes/auth.routes.js'
import { registerHealthRoutes } from './routes/health.routes.js'
import { registerProjectRoutes } from './routes/projects.routes.js'
import { registerWorktreeRoutes } from './routes/worktrees.routes.js'
import { registerTerminalRoutes } from './routes/terminals.routes.js'
import { registerFsRoutes } from './routes/fs.routes.js'
import { registerDebugRoutes } from './routes/debug.routes.js'
import { registerTerminalWebSocket } from './websocket/terminal.ws.js'
import { AppError } from './utils/app-error.js'
import { normalizeAbsoluteRequestUrl } from './utils/request-url.js'

export async function buildApp(config: AppConfig) {
  const app = Fastify({
    logger: true,
    trustProxy: config.trustProxy,
  })

  // Initialize database
  const db = createDatabase(config.databasePath)

  // Initialize repositories
  const projectRepo = createProjectRepository(db)
  const worktreeRepo = createWorktreeRepository(db)
  const terminalRepo = createTerminalRepository(db)

  // Initialize PTY manager
  const terminalHistory = createTerminalHistory(db)
  const ptyManager = createPtyManager(terminalHistory)

  // Initialize services
  const terminalService = createTerminalService(
    projectRepo,
    worktreeRepo,
    terminalRepo,
    ptyManager,
    config
  )
  const worktreeService = createWorktreeService(projectRepo, worktreeRepo, terminalRepo, terminalService)
  const projectService = createProjectService(
    projectRepo,
    worktreeRepo,
    terminalRepo,
    worktreeService.syncProjectWorktrees.bind(worktreeService)
  )
  const fsService = createFsService()
  const authService = createAuthService(config)

  // Preserve sessions so the browser can restore their layout after a restart.
  terminalService.reconcileTerminalStatuses()

  // Register plugins
  await app.register(cookie)
  await app.register(websocket)

  app.addHook('onRequest', async (request) => {
    request.raw.url = normalizeAbsoluteRequestUrl(request.raw.url ?? '')

    const routePath = request.raw.url ?? ''
    if (routePath.startsWith('/api/v1/')) return // independently authenticated in the external route plugin
    if (routePath === '/health' || routePath.startsWith('/api/auth/') || routePath.startsWith('/api/debug/')) {
      return
    }

    if (routePath === '/ws/terminal') {
      authService.requireSession(request)
      authService.enforceSameOrigin(request)
      return
    }

    if (!routePath.startsWith('/api/')) {
      return
    }

    authService.requireSession(request)
    if (request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS') {
      authService.enforceSameOrigin(request)
    }
  })

  // Error handler
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      reply.status(error.statusCode).send({
        error: {
          code: error.code,
          message: error.message,
        },
      })
      return
    }

    const err = error as { validation?: unknown; message?: string }
    if (err.validation) {
      reply.status(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: err.message ?? 'Validation error',
        },
      })
      return
    }

    request.log.error(error)

    reply.status(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Internal server error',
      },
    })
  })

  // Register routes
  await registerHealthRoutes(app)
  await registerAuthRoutes(app, authService)
  await registerProjectRoutes(app, projectService)
  await registerWorktreeRoutes(app, worktreeService)
  await registerTerminalRoutes(app, terminalService, terminalHistory)
  await app.register(async scope => {
    await registerExternalTerminalRoutes(scope, terminalService, ptyManager, projectRepo, worktreeRepo)
    await registerExternalWorkspaceRoutes(scope, projectService, worktreeService, terminalService, worktreeRepo)
  })
  const ticketManager = new TicketManager()
  const linearKey = process.env.WORKTREEHUB_LINEAR_API_KEY?.trim()
  if (linearKey) ticketManager.register(new LinearTicketProvider(linearKey))
  await registerTicketRoutes(app, ticketManager, new TicketLauncher(ticketManager, projectRepo, worktreeService, terminalService, db))
  await registerFsRoutes(app, fsService)
  await registerDebugRoutes(app)
  registerTerminalWebSocket(app, terminalService, ptyManager, authService, terminalHistory)

  app.addHook('onClose', async () => {
    await ptyManager.dispose()
    db.close()
  })

  // Serve static files in production
  const webDistPath = path.resolve(import.meta.dirname, '../../web/dist')
  if (fs.existsSync(webDistPath)) {
    const fastifyStatic = await import('@fastify/static')
    await app.register(fastifyStatic.default, {
      root: webDistPath,
      prefix: '/',
    })

    // SPA fallback
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api') || request.url.startsWith('/ws')) {
        reply.status(404).send({
          error: {
            code: 'NOT_FOUND',
            message: 'Route not found',
          },
        })
        return
      }
      return reply.sendFile('index.html')
    })
  }

  return app
}
