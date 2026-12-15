import type { ErrorCode } from '@chaos-club/shared-contracts';

const STATUS: Record<ErrorCode, number> = {
  bad_request: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  game_full: 409,
  invalid_state: 409,
  rate_limited: 429,
  internal: 500,
};

/** An expected, user-facing failure. Anything else is reported as `internal`. */
export class AppError extends Error {
  readonly statusCode: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AppError';
    this.statusCode = STATUS[code];
  }
}

export const notFound = (what: string) => new AppError('not_found', `${what} not found`);
export const forbidden = (message = 'Not allowed') => new AppError('forbidden', message);
