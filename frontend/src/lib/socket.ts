import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  RunSubscribeAck,
  ServerEventName,
  ServerToClientEvents,
} from '@wta/contracts';

type RunSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const EVENT_NAMES: ServerEventName[] = [
  'run:status',
  'run:progress',
  'page:completed',
  'issue:created',
  'issue:updated',
  'run:log',
  'run:finished',
];

let sharedSocket: RunSocket | null = null;

function socketBaseUrl(): string | undefined {
  const configured = import.meta.env.VITE_SOCKET_URL?.trim();
  return configured && configured.length > 0 ? configured : undefined;
}

export function getSocket(): RunSocket {
  if (sharedSocket === null) {
    sharedSocket = io(socketBaseUrl(), {
      autoConnect: false,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 8,
    });
  }
  return sharedSocket;
}

/**
 * Subscribes to a run room and forwards every server event. Returns a cleanup
 * function that removes listeners and leaves the room.
 */
export function subscribeToRun(
  runId: string,
  onEvent: (name: ServerEventName, payload: unknown) => void,
  onSubscribed?: (ack: RunSubscribeAck) => void,
): () => void {
  const socket = getSocket();
  const handlers: Array<{ name: ServerEventName; handler: (payload: unknown) => void }> = [];

  for (const name of EVENT_NAMES) {
    const handler = (payload: unknown) => onEvent(name, payload);
    socket.on(name, handler as never);
    handlers.push({ name, handler });
  }

  const subscribe = () => {
    socket.emit('run:subscribe', { runId }, (ack: RunSubscribeAck) => {
      onSubscribed?.(ack);
    });
  };

  if (socket.connected) {
    subscribe();
  } else {
    socket.on('connect', subscribe);
    socket.connect();
  }

  return () => {
    socket.off('connect', subscribe);
    for (const { name, handler } of handlers) socket.off(name, handler as never);
    if (socket.connected) socket.emit('run:unsubscribe', { runId });
  };
}
