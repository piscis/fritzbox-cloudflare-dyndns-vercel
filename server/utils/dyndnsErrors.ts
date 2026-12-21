import {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError as CfAuthenticationError,
  NotFoundError as CfNotFoundError,
  PermissionDeniedError as CfPermissionDeniedError,
  RateLimitError as CfRateLimitError,
} from 'cloudflare'
import {
  aaaaRecordNotFound,
  aRecordNotFound,
  AUTH_FAILED_MESSAGE,
  AUTHZ_FAILED_MESSAGE,
  CF_RATE_LIMIT_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  UPSTREAM_UNREACHABLE_MESSAGE,
} from '~~/shared/dyndnsMessages'

export type RecordType = 'A' | 'AAAA'

export type DynDnsOrpcCode
  = | 'BAD_REQUEST'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'NOT_FOUND'
    | 'TOO_MANY_REQUESTS'
    | 'INTERNAL_SERVER_ERROR'
    | 'GATEWAY_TIMEOUT'

export class DynDnsError extends Error {
  readonly statusCode: number
  readonly orpcCode: DynDnsOrpcCode
  readonly retryAfter?: number

  constructor(
    message: string,
    statusCode: number,
    orpcCode: DynDnsOrpcCode,
    retryAfter?: number,
  ) {
    super(message)
    this.name = new.target.name
    this.statusCode = statusCode
    this.orpcCode = orpcCode
    this.retryAfter = retryAfter
  }
}

export class BadRequestError extends DynDnsError {
  constructor(message: string) {
    super(message, 400, 'BAD_REQUEST')
  }
}

export class AuthenticationError extends DynDnsError {
  constructor(message = AUTH_FAILED_MESSAGE) {
    super(message, 401, 'UNAUTHORIZED')
  }
}

export class AuthorizationError extends DynDnsError {
  constructor(message = AUTHZ_FAILED_MESSAGE) {
    super(message, 403, 'FORBIDDEN')
  }
}

export class ZoneNotAllowedError extends DynDnsError {
  constructor(message: string) {
    super(message, 403, 'FORBIDDEN')
  }
}

export class ZoneNotFoundError extends DynDnsError {
  constructor(message: string) {
    super(message, 404, 'NOT_FOUND')
  }
}

export class RecordNotFoundError extends DynDnsError {
  constructor(message: string) {
    super(message, 404, 'NOT_FOUND')
  }
}

export class RateLimitedError extends DynDnsError {
  constructor(message = CF_RATE_LIMIT_MESSAGE, retryAfter?: number) {
    super(message, 429, 'TOO_MANY_REQUESTS', retryAfter)
  }
}

export class UpstreamTimeoutError extends DynDnsError {
  constructor(message = UPSTREAM_UNREACHABLE_MESSAGE) {
    super(message, 504, 'GATEWAY_TIMEOUT')
  }
}

export class UpstreamError extends DynDnsError {
  constructor(message = SERVICE_UNAVAILABLE_MESSAGE) {
    super(message, 503, 'INTERNAL_SERVER_ERROR')
  }
}

function extractRetryAfter(error: unknown): number | undefined {
  const headers = (error as { headers?: Headers | Record<string, string | undefined> } | null)?.headers
  if (!headers) {
    return undefined
  }
  const raw = typeof (headers as Headers).get === 'function'
    ? (headers as Headers).get('retry-after')
    : (headers as Record<string, string | undefined>)['retry-after']
      ?? (headers as Record<string, string | undefined>)['Retry-After']
  if (!raw || !/^\d+$/.test(raw.trim())) {
    return undefined
  }
  return Number.parseInt(raw.trim(), 10)
}

export function mapCloudflareError(
  error: unknown,
  context?: { fqdn?: string, type?: RecordType },
): DynDnsError {
  if (error instanceof DynDnsError) {
    return error
  }
  if (error instanceof CfAuthenticationError) {
    return new AuthenticationError()
  }
  if (error instanceof CfPermissionDeniedError) {
    return new AuthorizationError()
  }
  if (error instanceof CfRateLimitError) {
    return new RateLimitedError(CF_RATE_LIMIT_MESSAGE, extractRetryAfter(error))
  }
  if (error instanceof CfNotFoundError) {
    if (context?.fqdn && context.type === 'A') {
      return new RecordNotFoundError(aRecordNotFound(context.fqdn))
    }
    if (context?.fqdn && context.type === 'AAAA') {
      return new RecordNotFoundError(aaaaRecordNotFound(context.fqdn))
    }
    return new RecordNotFoundError('Record does not exist.')
  }
  if (error instanceof APIConnectionTimeoutError || error instanceof APIConnectionError) {
    return new UpstreamTimeoutError()
  }
  return new UpstreamError()
}
