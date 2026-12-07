import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import pino from 'pino';

const logger = pino({ level: process.env.LOG_LEVEL ?? 'info' });
const app = express();
const startedAt = Date.now();

app.use(helmet());
app.use(cors({ origin: process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/v1/health', (_request, response) => {
  response.status(200).json({
    status: 'degraded',
    version: '0.1.0',
    uptimeSeconds: Math.floor((Date.now() - startedAt) / 1_000),
    database: 'down',
    worker: { enabled: false, activeRuns: 0, queuedRuns: 0 },
  });
});

const port = Number(process.env.PORT ?? 4_000);
const host = process.env.HOST ?? '127.0.0.1';

app.listen(port, host, () => {
  logger.info({ port, host }, 'Phase 0 API skeleton listening');
});
