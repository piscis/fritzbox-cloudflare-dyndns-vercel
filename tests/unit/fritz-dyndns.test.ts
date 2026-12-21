import type { ORPCError } from '@orpc/server'
import { call } from '@orpc/server'
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  AuthenticationError as CfAuthenticationError,
  NotFoundError as CfNotFoundError,
  PermissionDeniedError as CfPermissionDeniedError,
  RateLimitError as CfRateLimitError,
} from 'cloudflare'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import pkg from '~~/package.json'
import { fritzDynDnsRoute } from '~~/server/router/procedures/fritz-dyndns'
import {
  aaaaRecordNotFound,
  aRecordNotFound,
  AUTH_FAILED_MESSAGE,
  AUTHZ_FAILED_MESSAGE,
  CF_RATE_LIMIT_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  UPSTREAM_UNREACHABLE_MESSAGE,
  zoneNotAllowed,
  zoneNotFound,
} from '~~/shared/dyndnsMessages'
import {
  A_RECORD,
  AAAA_RECORD,
  asyncIterable,
  throwingAsyncIterable,
  ZONE,
} from '../helpers/cloudflare-mock'
import { createNitroContextStub } from '../helpers/h3'

const cf = vi.hoisted(() => ({
  ctor: vi.fn(),
  zonesList: vi.fn(),
  recordsList: vi.fn(),
  recordsUpdate: vi.fn(),
  recordsCreate: vi.fn(),
}))

vi.mock('cloudflare', async (importOriginal) => {
  const actual = await importOriginal<typeof import('cloudflare')>()
  return {
    ...actual,
    default: class Cloudflare {
      zones = { list: cf.zonesList }
      dns = {
        records: {
          list: cf.recordsList,
          update: cf.recordsUpdate,
          create: cf.recordsCreate,
        },
      }

      constructor(opts: { apiToken: string, timeout?: number, maxRetries?: number }) {
        cf.ctor(opts)
      }
    },
  }
})

const log = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
}))
const logSummary = vi.hoisted(() => vi.fn())
vi.mock('~~/server/utils/useLogger', () => ({
  default: () => ({ logger: log }),
  logUpdateSummary: logSummary,
}))

const runtimeState = vi.hoisted(() => ({
  allowedZones: '',
  createMissingRecords: false,
  defaultTtl: 1,
  defaultProxied: false,
  zoneCacheTtl: 300,
  recordCacheTtl: 60,
  cfTimeoutMs: 10_000,
  cfMaxRetries: 2,
  docsEnabled: true,
}))

vi.stubGlobal('useRuntimeConfig', () => ({
  ...runtimeState,
  public: { version: pkg.version },
}))

const BASE_QUERY = {
  token: 'cf-token',
  zone: 'example.com',
  record: 'fritz.example.com',
}

function invoke(
  query: Record<string, unknown>,
  options?: {
    headers?: Record<string, string>
    cloudflareEnv?: Record<string, unknown>
    requestId?: string
  },
) {
  const { context, setHeader } = createNitroContextStub()
  const nitroContext = context.nitroContext as unknown as {
    context?: Record<string, unknown>
    node: { req?: { headers?: Record<string, string>, socket?: { remoteAddress?: string } }, res: { setHeader: typeof setHeader } }
  }
  nitroContext.context = {
    ...(options?.cloudflareEnv
      ? {
          cloudflare: { env: options.cloudflareEnv },
        }
      : {}),
    ...(options?.requestId
      ? { requestId: options.requestId }
      : {}),
  }
  nitroContext.node.req = {
    headers: { 'cf-connecting-ip': '198.51.100.10' },
  }

  return {
    setHeader,
    result: call(
      fritzDynDnsRoute,
      {
        query,
        ...(options?.headers
          ? { headers: options.headers }
          : {}),
      } as never,
      { context } as never,
    ),
  }
}

function arrangeHappyPath(records = [A_RECORD, AAAA_RECORD]) {
  cf.zonesList.mockReturnValue(asyncIterable([ZONE]))
  cf.recordsList.mockReturnValue(asyncIterable(records))
  cf.recordsUpdate.mockResolvedValue({})
  cf.recordsCreate.mockResolvedValue({})
}

async function expectOrpcError(promise: Promise<unknown>) {
  return await promise.then(
    () => {
      throw new Error('expected the procedure to reject, but it resolved')
    },
    (e: ORPCError<string, unknown>) => e,
  )
}

beforeEach(() => {
  log.error.mockClear()
  log.info.mockClear()
  logSummary.mockClear()
  runtimeState.allowedZones = ''
  runtimeState.createMissingRecords = false
  runtimeState.defaultTtl = 1
  runtimeState.defaultProxied = false
  runtimeState.cfTimeoutMs = 10_000
  runtimeState.cfMaxRetries = 2
})

describe('fritz-dyndns · happy paths', () => {
  it('updates only the A record when just ipv4 is supplied and returns status + results', async () => {
    arrangeHappyPath()

    const { result } = invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }, { requestId: 'req-1' })

    await expect(result).resolves.toStrictEqual({
      status: 200,
      body: {
        status: 'success',
        message: 'Update successful.',
        results: [
          {
            fqdn: 'fritz.example.com',
            type: 'A',
            content: '9.9.9.9',
            action: 'updated',
          },
        ],
      },
    })

    expect(cf.ctor).toHaveBeenCalledExactlyOnceWith({
      apiToken: 'cf-token',
      timeout: 10_000,
      maxRetries: 2,
    })
    expect(cf.zonesList).toHaveBeenCalledExactlyOnceWith({ name: 'example.com' })
    expect(cf.recordsList).toHaveBeenCalledExactlyOnceWith({
      zone_id: 'zone-1',
      name: { exact: 'fritz.example.com' },
    })
    expect(cf.recordsUpdate).toHaveBeenCalledExactlyOnceWith('a-1', {
      zone_id: 'zone-1',
      name: 'fritz.example.com',
      type: 'A',
      proxied: false,
      ttl: 60,
      content: '9.9.9.9',
    })
    expect(logSummary).toHaveBeenCalledOnce()
    expect(logSummary.mock.calls[0]?.[1]).toMatchObject({
      requestId: 'req-1',
      endpoint: 'fritz-dyndns',
      zone: 'example.com',
      fqdns: ['fritz.example.com'],
      families: ['A'],
      actions: ['updated'],
      status: 'success',
      httpStatus: 200,
    })
  })

  it('updates only the AAAA record when just ipv6 is supplied', async () => {
    arrangeHappyPath()

    await invoke({ ...BASE_QUERY, ipv6: '2001:db8::99' }).result

    expect(cf.recordsUpdate).toHaveBeenCalledExactlyOnceWith('aaaa-1', expect.objectContaining({
      type: 'AAAA',
      content: '2001:db8::99',
    }))
  })

  it('updates both records in a single record list API call', async () => {
    arrangeHappyPath()

    const out = await invoke({ ...BASE_QUERY, ipv4: '9.9.9.9', ipv6: '2001:db8::99' }).result

    expect(cf.recordsList).toHaveBeenCalledTimes(1)
    expect(cf.recordsUpdate).toHaveBeenCalledTimes(2)
    expect(cf.recordsUpdate.mock.calls[0]?.[0]).toBe('a-1')
    expect(cf.recordsUpdate.mock.calls[1]?.[0]).toBe('aaaa-1')
    expect(out.body.results).toHaveLength(2)
  })

  it('does not call update when the content already matches and reports unchanged', async () => {
    arrangeHappyPath()

    await expect(invoke({ ...BASE_QUERY, ipv4: A_RECORD.content }).result).resolves.toMatchObject({
      status: 200,
      body: {
        status: 'success',
        results: [
          {
            fqdn: 'fritz.example.com',
            type: 'A',
            content: A_RECORD.content,
            action: 'unchanged',
          },
        ],
      },
    })

    expect(cf.recordsUpdate).not.toHaveBeenCalled()
  })

  it('updates only the record that actually changed', async () => {
    arrangeHappyPath()

    await invoke({
      ...BASE_QUERY,
      ipv4: A_RECORD.content,
      ipv6: '2001:db8::99',
    }).result

    expect(cf.recordsUpdate).toHaveBeenCalledExactlyOnceWith('aaaa-1', expect.anything())
  })

  it('supports relative labels, apex @, and trailing dots', async () => {
    arrangeHappyPath([
      { ...A_RECORD, id: 'apex-a', name: 'example.com' },
      { ...A_RECORD, id: 'rel-a', name: 'home.example.com' },
    ])

    await invoke({
      token: 'cf-token',
      zone: 'EXAMPLE.COM.',
      record: '@',
      ipv4: '9.9.9.9',
    }).result
    expect(cf.recordsUpdate).toHaveBeenCalledWith('apex-a', expect.objectContaining({ name: 'example.com' }))

    cf.recordsUpdate.mockClear()
    await invoke({
      token: 'cf-token',
      zone: 'example.com',
      record: 'home',
      ipv4: '9.9.9.9',
    }).result
    expect(cf.recordsUpdate).toHaveBeenCalledWith('rel-a', expect.objectContaining({ name: 'home.example.com' }))
  })

  it('accepts Bearer and Basic Authorization headers when query token is omitted', async () => {
    arrangeHappyPath()

    await invoke(
      { zone: 'example.com', record: 'fritz.example.com', ipv4: '9.9.9.9' },
      {
        headers: { authorization: 'Bearer header-token' },
      },
    ).result
    expect(cf.ctor).toHaveBeenLastCalledWith(expect.objectContaining({ apiToken: 'header-token' }))

    await invoke(
      { zone: 'example.com', record: 'fritz.example.com', ipv4: '9.9.9.9' },
      {
        headers: { authorization: `Basic ${btoa('fritz:basic-token')}` },
      },
    ).result
    expect(cf.ctor).toHaveBeenLastCalledWith(expect.objectContaining({ apiToken: 'basic-token' }))
  })

  it('creates missing records when createMissingRecords is enabled', async () => {
    runtimeState.createMissingRecords = true
    runtimeState.defaultTtl = 120
    runtimeState.defaultProxied = true
    arrangeHappyPath([])

    const out = await invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }).result

    expect(out.body.results).toStrictEqual([
      {
        fqdn: 'fritz.example.com',
        type: 'A',
        content: '9.9.9.9',
        action: 'created',
      },
    ])
    expect(cf.recordsCreate).toHaveBeenCalledExactlyOnceWith({
      zone_id: 'zone-1',
      name: 'fritz.example.com',
      type: 'A',
      content: '9.9.9.9',
      ttl: 120,
      proxied: true,
    })
  })

  it('supports multiple records and returns 207 partial on per-record error', async () => {
    cf.zonesList.mockReturnValue(asyncIterable([ZONE]))
    cf.recordsList.mockImplementation(({ name }: { name: { exact: string } }) => {
      if (name.exact === 'fritz.example.com') {
        return asyncIterable([A_RECORD])
      }
      return asyncIterable([])
    })
    cf.recordsUpdate.mockResolvedValue({})

    const out = await invoke({
      token: 'cf-token',
      zone: 'example.com',
      record: 'fritz,missing',
      ipv4: '9.9.9.9',
    }).result

    expect(out.status).toBe(207)
    expect(out.body.status).toBe('partial')
    expect(out.body.results).toStrictEqual([
      {
        fqdn: 'fritz.example.com',
        type: 'A',
        content: '9.9.9.9',
        action: 'updated',
      },
      {
        fqdn: 'missing.example.com',
        type: 'A',
        content: '9.9.9.9',
        action: 'error',
        message: aRecordNotFound('missing.example.com'),
      },
    ])
  })

  it('combines ipv6prefix and ipv6suffix for LAN hosts while using ipv6 for others', async () => {
    const nasAaaa = { ...AAAA_RECORD, id: 'nas-aaaa', name: 'nas.example.com' }
    cf.zonesList.mockReturnValue(asyncIterable([ZONE]))
    cf.recordsList.mockImplementation(({ name }: { name: { exact: string } }) => {
      if (name.exact === 'fritz.example.com') {
        return asyncIterable([AAAA_RECORD])
      }
      return asyncIterable([nasAaaa])
    })
    cf.recordsUpdate.mockResolvedValue({})

    const out = await invoke({
      token: 'cf-token',
      zone: 'example.com',
      record: ['fritz', 'nas'],
      ipv6: '2001:db8::99',
      ipv6prefix: '2001:db8:1:2::/64',
      ipv6suffix: 'nas:9e6b:ff:fe50:179a',
    }).result

    expect(out.status).toBe(200)
    expect(out.body.results).toStrictEqual([
      {
        fqdn: 'fritz.example.com',
        type: 'AAAA',
        content: '2001:db8::99',
        action: 'updated',
      },
      {
        fqdn: 'nas.example.com',
        type: 'AAAA',
        content: '2001:db8:1:2:9e6b:ff:fe50:179a',
        action: 'updated',
      },
    ])
  })

  it('records analytics data points when ANALYTICS binding is provided', async () => {
    arrangeHappyPath()
    const writeDataPoint = vi.fn()

    await invoke(
      { ...BASE_QUERY, ipv4: '9.9.9.9' },
      {
        cloudflareEnv: {
          ANALYTICS: { writeDataPoint },
        },
      },
    ).result

    expect(writeDataPoint).toHaveBeenCalledOnce()
    expect(writeDataPoint.mock.calls[0]?.[0]).toMatchObject({
      blobs: ['fritz-dyndns', 'example.com', 'success'],
      indexes: ['fritz-dyndns'],
    })
  })

  it('sets the no-store cache headers before doing any work', async () => {
    arrangeHappyPath()

    const { result, setHeader } = invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' })
    await result

    expect(setHeader.mock.calls).toStrictEqual([
      ['Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0'],
      ['Pragma', 'no-cache'],
      ['Expires', '0'],
    ])
  })
})

describe('fritz-dyndns · authorization and rate limits', () => {
  it('returns 403 when zone is not in allowedZones', async () => {
    runtimeState.allowedZones = 'other.org'

    const error = await expectOrpcError(invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }).result)

    expect(error.code).toBe('FORBIDDEN')
    expect(error.status).toBe(403)
    expect(error.message).toBe(zoneNotAllowed('example.com'))
    expect(cf.zonesList).not.toHaveBeenCalled()
  })

  it('returns 429 and Retry-After when RATE_LIMITER rejects the request', async () => {
    const limit = vi.fn().mockResolvedValue({ success: false })
    const { result, setHeader } = invoke(
      { ...BASE_QUERY, ipv4: '9.9.9.9' },
      {
        cloudflareEnv: {
          RATE_LIMITER: { limit },
        },
      },
    )

    const error = await expectOrpcError(result)

    expect(error.code).toBe('TOO_MANY_REQUESTS')
    expect(error.status).toBe(429)
    expect(error.message).toBe(RATE_LIMIT_MESSAGE)
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60')
    expect(cf.ctor).not.toHaveBeenCalled()
  })
})

describe('fritz-dyndns · not found', () => {
  it('returns 404 when the account has no zones at all', async () => {
    cf.zonesList.mockReturnValue(asyncIterable([]))

    const error = await expectOrpcError(invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }).result)

    expect(error.code).toBe('NOT_FOUND')
    expect(error.status).toBe(404)
    expect(error.message).toBe(zoneNotFound('example.com'))
    expect(cf.recordsList).not.toHaveBeenCalled()
  })

  it('returns 404 when the A record does not exist', async () => {
    arrangeHappyPath([AAAA_RECORD])

    const error = await expectOrpcError(invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }).result)

    expect(error.code).toBe('NOT_FOUND')
    expect(error.status).toBe(404)
    expect(error.message).toBe(aRecordNotFound('fritz.example.com'))
    expect(cf.recordsUpdate).not.toHaveBeenCalled()
  })

  it('returns 404 when the AAAA record does not exist and does not update A', async () => {
    arrangeHappyPath([A_RECORD])

    const error = await expectOrpcError(
      invoke({ ...BASE_QUERY, ipv4: '9.9.9.9', ipv6: '2001:db8::99' }).result,
    )

    expect(error.code).toBe('NOT_FOUND')
    expect(error.message).toBe(aaaaRecordNotFound('fritz.example.com'))
    expect(cf.recordsUpdate).not.toHaveBeenCalled()
  })
})

describe('fritz-dyndns · upstream failures', () => {
  it.each([
    [
      'authentication failure',
      () => new CfAuthenticationError(401, undefined, 'bad key', new Headers()),
      'UNAUTHORIZED',
      401,
      AUTH_FAILED_MESSAGE,
    ],
    [
      'permission failure',
      () => new CfPermissionDeniedError(403, undefined, 'forbidden', new Headers()),
      'FORBIDDEN',
      403,
      AUTHZ_FAILED_MESSAGE,
    ],
    [
      'not found error',
      () => new CfNotFoundError(404, undefined, 'gone', new Headers()),
      'NOT_FOUND',
      404,
      'Record does not exist.',
    ],
    [
      'rate limit error',
      () => new CfRateLimitError(429, undefined, 'slow down', new Headers({ 'Retry-After': '42' })),
      'TOO_MANY_REQUESTS',
      429,
      CF_RATE_LIMIT_MESSAGE,
    ],
    [
      'timeout error',
      () => new APIConnectionTimeoutError({ message: 'timed out' }),
      'GATEWAY_TIMEOUT',
      504,
      UPSTREAM_UNREACHABLE_MESSAGE,
    ],
    [
      'connection error',
      () => new APIConnectionError({ message: 'conn reset' }),
      'GATEWAY_TIMEOUT',
      504,
      UPSTREAM_UNREACHABLE_MESSAGE,
    ],
    [
      'unknown error',
      () => new Error('cf down'),
      'INTERNAL_SERVER_ERROR',
      503,
      SERVICE_UNAVAILABLE_MESSAGE,
    ],
  ])('maps %s to %s (%i)', async (_label, makeError, expectedCode, expectedStatus, expectedMessage) => {
    cf.zonesList.mockReturnValue(throwingAsyncIterable(makeError()))

    const { result, setHeader } = invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' })
    const error = await expectOrpcError(result)

    expect(error.code).toBe(expectedCode)
    expect(error.status).toBe(expectedStatus)
    expect(error.message).toBe(expectedMessage)
    expect(log.error).toHaveBeenCalledOnce()
    if (expectedStatus === 429) {
      expect(setHeader).toHaveBeenCalledWith('Retry-After', '42')
    }
  })

  it('never leaks the API token into the error message', async () => {
    cf.zonesList.mockReturnValue(throwingAsyncIterable(new Error('bad token cf-token')))

    const error = await expectOrpcError(invoke({ ...BASE_QUERY, ipv4: '9.9.9.9' }).result)

    expect(JSON.stringify(error)).not.toContain('cf-token')
  })
})
