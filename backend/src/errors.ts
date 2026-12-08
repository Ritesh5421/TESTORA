import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import type { ApiErrorBody, ApiErrorCode } from '@wta/contracts';

export class AppError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;

  constructor(code: ApiErrorCode, status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

export function notFound(code: ApiErrorCode, message: string): AppError {
  return new AppError(code, 404, message);
}

export function validationError(error: ZodError): AppError {
  return new AppError('VALIDATION_ERROR', 400, 'The request is invalid.', {
    issues: error.issues.map((issue) => ({
      path: issue.path.join('.'),
      message: issue.message,
    })),
  });
}

export function errorHandler(
  error: unknown,
  request: Request,
  response: Response,
  _next: NextFunction,
): void {
  void _next;
  const requestId = response.getHeader('x-request-id');
  if (error instanceof ZodError) {
    const appError = validationError(error);
    const body: ApiErrorBody = {
      error: { code: appError.code, message: appError.message, details: appError.details },
    };
    response.status(appError.status).json(body);
    return;
  }

  if (error instanceof AppError) {
    const body: ApiErrorBody = {
      error: { code: error.code, message: error.message, details: error.details },
    };
    response.status(error.status).json(body);
    return;
  }

  request.log?.error({ err: error, requestId }, 'Unhandled API error');
  const body: ApiErrorBody = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
    },
  };
  response.status(500).json(body);
}

export function notFoundHandler(request: Request, response: Response): void {
  const body: ApiErrorBody = {
    error: {
      code: 'NOT_FOUND',
      message: `No route matches ${request.method} ${request.path}.`,
    },
  };
  response.status(404).json(body);
}
