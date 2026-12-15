import 'server-only';
import { ZodError } from 'zod';
import type { ApiErrorCode, ApiErrorResponse } from '@relay/shared';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, headers });
}

export function jsonError(error: unknown): Response {
  if (error instanceof ZodError) {
    return json(body(new ApiError(400, 'BAD_REQUEST', 'Invalid request', error.flatten())), 400);
  }
  if (error instanceof SyntaxError) {
    return json(body(new ApiError(400, 'BAD_REQUEST', 'Invalid JSON')), 400);
  }
  if (error instanceof ApiError) {
    return json(body(error), error.status);
  }
  console.error(error);
  return json(body(new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong')), 500);
}

function body(error: ApiError): ApiErrorResponse {
  return {
    error: {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
  };
}

export function throwDbError(error: { message: string; code?: string }): never {
  console.error(error);
  if (error.code === 'P0001' || error.code === '23514') {
    throw new ApiError(400, 'BAD_REQUEST', error.code === 'P0001' ? error.message : 'Invalid value');
  }
  if (error.code === '23503') {
    throw new ApiError(400, 'BAD_REQUEST', 'Related record was not found');
  }
  if (error.code === '23505') {
    throw new ApiError(409, 'CONFLICT', 'That record already exists');
  }
  throw new ApiError(500, 'INTERNAL_ERROR', 'Database request failed');
}

type RouteContext = { params: Promise<Record<string, string | string[] | undefined>> };

export function withApi(
  handler: (request: Request, context: RouteContext) => Promise<Response>,
): (request: Request, context: RouteContext) => Promise<Response> {
  return async (request, context) => {
    try {
      return await handler(request, context);
    } catch (error) {
      return jsonError(error);
    }
  };
}
