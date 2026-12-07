import { z } from 'zod';

export const API_ERROR_CODES = [
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'PROJECT_NOT_FOUND',
  'RUN_NOT_FOUND',
  'PAGE_NOT_FOUND',
  'ISSUE_NOT_FOUND',
  'ARTIFACT_NOT_FOUND',
  'RUN_CONFLICT',
  'RUN_STATE_INVALID',
  'AUTHORIZATION_REQUIRED',
  'SSRF_BLOCKED',
  'TARGET_UNREACHABLE',
  'RATE_LIMITED',
  'STORAGE_ERROR',
  'REPORT_NOT_READY',
  'INTERNAL_ERROR',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];

export const apiErrorCodeSchema = z.enum(API_ERROR_CODES);

export const apiErrorSchema = z
  .object({
    error: z
      .object({
        code: apiErrorCodeSchema,
        message: z.string().min(1).max(4_000),
        details: z.unknown().optional(),
      })
      .strict(),
  })
  .strict();
export type ApiErrorBody = z.infer<typeof apiErrorSchema>;

export const API_VERSION = 'v1';
