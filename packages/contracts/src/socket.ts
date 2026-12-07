import { z } from 'zod';
import {
  issueSummarySchema,
  pageSummarySchema,
  runPhaseSchema,
  runStatusSchema,
  severityCountsSchema,
} from './domain.js';

export const SOCKET_EVENTS = {
  RUN_STATUS: 'run:status',
  RUN_PROGRESS: 'run:progress',
  PAGE_COMPLETED: 'page:completed',
  ISSUE_CREATED: 'issue:created',
  ISSUE_UPDATED: 'issue:updated',
  RUN_LOG: 'run:log',
  RUN_FINISHED: 'run:finished',
  RUN_SUBSCRIBE: 'run:subscribe',
  RUN_UNSUBSCRIBE: 'run:unsubscribe',
} as const;

export const runSubscribePayloadSchema = z
  .object({
    runId: z.string().min(1),
  })
  .strict();
export type RunSubscribePayload = z.infer<typeof runSubscribePayloadSchema>;

export const runSubscribeAckSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true) }).strict(),
  z.object({ ok: z.literal(false), error: z.string().min(1) }).strict(),
]);
export type RunSubscribeAck = z.infer<typeof runSubscribeAckSchema>;

export const runStatusEventSchema = z
  .object({
    runId: z.string().min(1),
    status: runStatusSchema,
    phase: runPhaseSchema,
    progress: z.number().int().min(0).max(100),
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type RunStatusEvent = z.infer<typeof runStatusEventSchema>;

export const runProgressEventSchema = z
  .object({
    runId: z.string().min(1),
    progress: z
      .object({
        phase: runPhaseSchema,
        percent: z.number().min(0).max(100),
        pagesDiscovered: z.number().int().min(0),
        pagesCompleted: z.number().int().min(0),
        pagesFailed: z.number().int().min(0),
        issuesFound: z.number().int().min(0),
        currentUrl: z.string().nullable(),
        message: z.string().nullable(),
      })
      .strict(),
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type RunProgressEvent = z.infer<typeof runProgressEventSchema>;

export const pageCompletedEventSchema = z
  .object({
    runId: z.string().min(1),
    page: pageSummarySchema,
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type PageCompletedEvent = z.infer<typeof pageCompletedEventSchema>;

export const issueCreatedEventSchema = z
  .object({
    runId: z.string().min(1),
    issue: issueSummarySchema,
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type IssueCreatedEvent = z.infer<typeof issueCreatedEventSchema>;

export const issueUpdatedEventSchema = issueCreatedEventSchema;
export type IssueUpdatedEvent = z.infer<typeof issueUpdatedEventSchema>;

export const runLogEventSchema = z
  .object({
    runId: z.string().min(1),
    level: z.enum(['debug', 'info', 'warn', 'error']),
    message: z.string().max(2_000),
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type RunLogEvent = z.infer<typeof runLogEventSchema>;

export const runFinishedEventSchema = z
  .object({
    runId: z.string().min(1),
    status: runStatusSchema,
    score: z.number().min(0).max(100).nullable(),
    pagesCrawled: z.number().int().min(0),
    pagesFailed: z.number().int().min(0),
    issuesTotal: z.number().int().min(0),
    severityCounts: severityCountsSchema,
    finishedAt: z.string().datetime().nullable(),
    error: z.string().nullable(),
    at: z.string().datetime(),
    seq: z.number().int().min(0),
  })
  .strict();
export type RunFinishedEvent = z.infer<typeof runFinishedEventSchema>;

export interface ServerToClientEvents {
  'run:status': (payload: RunStatusEvent) => void;
  'run:progress': (payload: RunProgressEvent) => void;
  'page:completed': (payload: PageCompletedEvent) => void;
  'issue:created': (payload: IssueCreatedEvent) => void;
  'issue:updated': (payload: IssueUpdatedEvent) => void;
  'run:log': (payload: RunLogEvent) => void;
  'run:finished': (payload: RunFinishedEvent) => void;
}

export interface ClientToServerEvents {
  'run:subscribe': (
    payload: RunSubscribePayload,
    acknowledge: (response: RunSubscribeAck) => void,
  ) => void;
  'run:unsubscribe': (payload: RunSubscribePayload, acknowledge?: () => void) => void;
}

export type ServerEventName = keyof ServerToClientEvents;
