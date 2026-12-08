import type { Server as SocketServer } from 'socket.io';
import type { PrismaClient } from '@prisma/client';
import {
  SOCKET_EVENTS,
  runSubscribePayloadSchema,
  type RunSubscribeAck,
  type ServerEventName,
} from '@wta/contracts';

export type RealtimeEventName = ServerEventName;

export interface RealtimePublisher {
  publish(runId: string, event: RealtimeEventName, payload: Record<string, unknown>): void;
}

interface SequencedPayload extends Record<string, unknown> {
  seq: number;
  at: string;
}

/** Adds monotonic per-run sequence numbers and timestamps to socket payloads. */
export class SocketRealtimePublisher implements RealtimePublisher {
  private readonly sequences = new Map<string, number>();

  constructor(private readonly io: SocketServer) {}

  publish(runId: string, event: RealtimeEventName, payload: Record<string, unknown>): void {
    const seq = this.sequences.get(runId) ?? 0;
    this.sequences.set(runId, seq + 1);
    const sequenced: SequencedPayload = {
      ...payload,
      seq,
      at: typeof payload.at === 'string' ? payload.at : new Date().toISOString(),
    };
    this.io.to(`run:${runId}`).emit(event, sequenced);
  }
}

/** Socket.IO subscription gateway. REST remains the authoritative snapshot. */
export function attachSocketGateway(io: SocketServer, prisma: PrismaClient): void {
  io.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.RUN_SUBSCRIBE, async (payload: unknown, acknowledge?: unknown) => {
      const reply = (result: RunSubscribeAck) => {
        if (typeof acknowledge === 'function') {
          (acknowledge as (value: RunSubscribeAck) => void)(result);
        }
      };

      const parsed = runSubscribePayloadSchema.safeParse(payload);
      if (!parsed.success) {
        reply({ ok: false, error: 'Invalid subscription payload.' });
        return;
      }

      try {
        const run = await prisma.testRun.findUnique({
          where: { id: parsed.data.runId },
          select: { id: true },
        });
        if (!run) {
          reply({ ok: false, error: 'Run not found.' });
          return;
        }
        await socket.join(`run:${run.id}`);
        reply({ ok: true });
      } catch {
        reply({ ok: false, error: 'Could not verify the run.' });
      }
    });

    socket.on(SOCKET_EVENTS.RUN_UNSUBSCRIBE, async (payload: unknown, acknowledge?: unknown) => {
      const parsed = runSubscribePayloadSchema.safeParse(payload);
      if (parsed.success) {
        await socket.leave(`run:${parsed.data.runId}`);
      }
      if (typeof acknowledge === 'function') {
        (acknowledge as () => void)();
      }
    });
  });
}
