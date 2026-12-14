import type { ApiErrorBody, ApiErrorIssue } from './types';

/** Codes the API sends, plus the ones the SDK raises itself. */
export type BearingInsiderErrorCode =
  | ApiErrorBody['error']['code']
  | 'network_error'
  | 'timeout'
  | 'aborted'
  | 'invalid_response'
  | (string & {});

export interface BearingInsiderErrorInit {
  status?: number;
  code: BearingInsiderErrorCode;
  message: string;
  issues?: ApiErrorIssue[] | undefined;
  retryAfter?: number | undefined;
  requestUrl: string;
  cause?: unknown;
}

/**
 * Thrown for every failure: a non-2xx answer, a network failure, a timeout or an abort.
 * `status` is the HTTP status, or 0 when no response arrived.
 */
export class BearingInsiderError extends Error {
  override readonly name = 'BearingInsiderError';
  readonly status: number;
  readonly code: BearingInsiderErrorCode;
  readonly issues: ApiErrorIssue[] | undefined;
  /** Seconds from the `retry-after` header, when the server sent one. */
  readonly retryAfter: number | undefined;
  readonly requestUrl: string;

  constructor(init: BearingInsiderErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.status = init.status ?? 0;
    this.code = init.code;
    this.issues = init.issues;
    this.retryAfter = init.retryAfter;
    this.requestUrl = init.requestUrl;
  }
}
