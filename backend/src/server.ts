import { createServer } from 'node:http';
import { PrismaClient } from '@prisma/client';
import { Server as SocketServer } from 'socket.io';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { realEngine } from './engine.js';
import { createLogger } from './logger.js';
import { RunOrchestrator } from './orchestrator.js';
import { SocketRealtimePublisher, attachSocketGateway } from './realtime.js';
import { LocalArtifactStorage } from './storage.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const logger = createLogger(config);
  const prisma = new PrismaClient({ datasourceUrl: config.databaseUrl });

  const storage = new LocalArtifactStorage(config.storageDir);
  await storage.init();

  const httpServer = createServer();
  const io = new SocketServer(httpServer, {
    cors: { origin: config.frontendOrigin, credentials: false },
    serveClient: false,
  });
  attachSocketGateway(io, prisma);

  const publisher = new SocketRealtimePublisher(io);
  const orchestrator = new RunOrchestrator({
    prisma,
    engine: realEngine,
    storage,
    publisher,
    logger,
    config: {
      enableWorker: config.enableWorker,
      maxConcurrentRuns: config.maxConcurrentRuns,
      allowPrivateTargets: config.allowPrivateTargets,
    },
  });

  const app = createApp({
    prisma,
    engine: realEngine,
    orchestrator,
    storage,
    publisher,
    config,
    logger,
  });
  httpServer.on('request', app);

  await prisma.$connect();
  await new Promise<void>((resolve) => {
    httpServer.listen(config.port, config.host, resolve);
  });
  await orchestrator.start();

  logger.info(
    {
      host: config.host,
      port: config.port,
      worker: config.enableWorker,
      allowPrivateTargets: config.allowPrivateTargets,
    },
    'Website Testing Agent API listening',
  );
  if (config.allowPrivateTargets) {
    logger.warn(
      'ALLOW_PRIVATE_TARGETS is enabled. This is test-only and must never be used in production.',
    );
  }

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');
    await orchestrator.stop();
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    if (httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
    await prisma.$disconnect();
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT').then(() => process.exit(0));
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM').then(() => process.exit(0));
  });
}

main().catch((error) => {
  console.error('Backend failed to start', error);
  process.exit(1);
});
