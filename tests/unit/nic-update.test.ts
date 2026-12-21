import {
  AuthenticationError as CfAuthenticationError,
  PermissionDeniedError as CfPermissionDeniedError,
  RateLimitError as CfRateLimitError,
} from 'cloudflare'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import pkg from '~~/package.json'
import nicUpdateHandler from '~~/server/routes/nic/update.get'
import { A_RECORD, AAAA_RECORD, asyncIterable, throwingAsyncIterable, ZONE } from '../helpers/cloudflare-mock'
import { createH3Event } from '../helpers/h3'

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

      constructor(opts: { apiToken: string }) {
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

async function callNic(
  url: string,
  options?: {
    authorization?: string
    cfConnectingIp?: string
    cloudflareEnv?: Record<string, unknown>
    requestId?: string
  },
) {
  const { event, req, res } = createH3Event(url, 'GET')
  if (options?.authorization) {
    req.headers.authorization = options.authorization
  }
  if (options?.cfConnectingIp) {
    req.headers['cf-connecting-ip'] = options.cfConnectingIp
  }
  event.context = {
    ...(options?.cloudflareEnv
      ? {
          cloudflare: { env: options.cloudflareEnv },
        }
      : {}),
    ...(options?.requestId
      ? { requestId: options.requestId }
      : {}),
  }

  const body = await nicUpdateHandler(event)
  return { body, status: res.statusCode, res }
}

const BASIC_AUTH = `Basic ${btoa('fritz:secret-token')}`

beforeEach(() => {
  log.error.mockClear()
  log.info.mockClear()
  logSummary.mockClear()
  runtimeState.allowedZones = ''
  runtimeState.createMissingRecords = false
  cf.zonesList.mockReturnValue(asyncIterable([ZONE]))
  cf.recordsList.mockReturnValue(asyncIterable([A_RECORD, AAAA_RECORD]))
  cf.recordsUpdate.mockResolvedValue({})
  cf.recordsCreate.mockResolvedValue({})
})

describe('gET /nic/update (dyndns2)', () => {
  it('returns 401 badauth when Authorization header is missing', async () => {
    const { body, status, res } = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9')

    expect(status).toBe(401)
    expect(body).toBe('badauth')
    expect(res.getHeader('Content-Type')).toBe('text/plain; charset=utf-8')
    expect(res.getHeader('Cache-Control')).toContain('no-store')
    expect(cf.ctor).not.toHaveBeenCalled()
  })

  it('returns 400 nohost when hostname is missing or empty', async () => {
    const { body, status } = await callNic('/nic/update?myip=9.9.9.9', { authorization: BASIC_AUTH })

    expect(status).toBe(400)
    expect(body).toBe('nohost')
  })

  it('returns 429 abuse when RATE_LIMITER blocks the request', async () => {
    const { body, status, res } = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', {
      authorization: BASIC_AUTH,
      cloudflareEnv: {
        RATE_LIMITER: {
          limit: vi.fn().mockResolvedValue({ success: false }),
        },
      },
    })

    expect(status).toBe(429)
    expect(body).toBe('abuse')
    expect(res.getHeader('Retry-After')).toBe(60)
  })

  it('returns 400 notfqdn for invalid myip or myipv6', async () => {
    const badV4 = await callNic('/nic/update?hostname=fritz.example.com&myip=nope', { authorization: BASIC_AUTH })
    expect(badV4.status).toBe(400)
    expect(badV4.body).toBe('notfqdn')

    const badV6 = await callNic('/nic/update?hostname=fritz.example.com&myipv6=nope', { authorization: BASIC_AUTH })
    expect(badV6.status).toBe(400)
    expect(badV6.body).toBe('notfqdn')
  })

  it('updates and reports good/nochg lines, auto-matching the longest zone suffix', async () => {
    cf.zonesList.mockReturnValue(asyncIterable([
      { id: 'z-root', name: 'example.com' },
      { id: 'z-sub', name: 'sub.example.com' },
    ]))
    cf.recordsList.mockImplementation(({ name }: { name: { exact: string } }) => {
      if (name.exact === 'fritz.example.com') {
        return asyncIterable([A_RECORD])
      }
      return asyncIterable([
        {
          ...A_RECORD,
          id: 'sub-a',
          name: 'box.sub.example.com',
          content: '9.9.9.9',
        },
      ])
    })

    const writeDataPoint = vi.fn()
    const { body, status } = await callNic('/nic/update?hostname=fritz.example.com,box.sub.example.com&myip=9.9.9.9', {
      authorization: 'Bearer bearer-token',
      cloudflareEnv: {
        ANALYTICS: { writeDataPoint },
      },
      requestId: 'nic-1',
    })

    expect(status).toBe(200)
    expect(body).toBe('good 9.9.9.9\nnochg 9.9.9.9')
    expect(cf.ctor).toHaveBeenCalledWith(expect.objectContaining({ apiToken: 'bearer-token' }))
    expect(writeDataPoint).toHaveBeenCalledOnce()
    expect(logSummary).toHaveBeenCalledOnce()
  })

  it('auto-detects IPv4 and IPv6 client IP when myip and myipv6 are omitted', async () => {
    const v4 = await callNic('/nic/update?hostname=fritz.example.com', {
      authorization: BASIC_AUTH,
      cfConnectingIp: '203.0.113.42',
    })
    expect(v4.body).toBe('good 203.0.113.42')
    expect(cf.recordsUpdate).toHaveBeenLastCalledWith('a-1', expect.objectContaining({ type: 'A', content: '203.0.113.42' }))

    const v6 = await callNic('/nic/update?hostname=fritz.example.com', {
      authorization: BASIC_AUTH,
      cfConnectingIp: '2001:db8::42',
    })
    expect(v6.body).toBe('good 2001:db8::42')
    expect(cf.recordsUpdate).toHaveBeenLastCalledWith('aaaa-1', expect.objectContaining({ type: 'AAAA', content: '2001:db8::42' }))
  })

  it('maps missing zone, disallowed zone, missing record, and empty client IP', async () => {
    const noIp = await callNic('/nic/update?hostname=fritz.example.com', { authorization: BASIC_AUTH })
    expect(noIp.body).toBe('nohost')

    cf.zonesList.mockReturnValue(asyncIterable([
      { id: 'z9', name: 'other.org' },
    ]))
    const noZone = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })
    expect(noZone.body).toBe('nohost')

    runtimeState.allowedZones = 'allowed.org'
    cf.zonesList.mockReturnValue(asyncIterable([ZONE]))
    const notAllowed = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })
    expect(notAllowed.body).toBe('!yours')

    runtimeState.allowedZones = ''
    cf.recordsList.mockReturnValue(asyncIterable([]))
    const missingRecord = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })
    expect(missingRecord.body).toBe('nohost')
  })

  it('maps Cloudflare errors to dyndns2 response codes', async () => {
    cf.zonesList.mockReturnValue(throwingAsyncIterable(new CfAuthenticationError(401, undefined, 'x', new Headers())))
    expect((await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })).body).toBe('badauth')

    cf.zonesList.mockReturnValue(throwingAsyncIterable(new CfPermissionDeniedError(403, undefined, 'x', new Headers())))
    expect((await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })).body).toBe('!yours')

    cf.zonesList.mockReturnValue(throwingAsyncIterable(new CfRateLimitError(429, undefined, 'x', new Headers())))
    expect((await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })).body).toBe('abuse')

    cf.zonesList.mockReturnValue(throwingAsyncIterable(new Error('boom secret-token')))
    expect((await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })).body).toBe('911')
  })

  it('returns 500 911 when an unexpected non-DynDnsError escapes', async () => {
    const spy = vi.spyOn(await import('~~/server/utils/dyndnsService'), 'performDynDns2Update')
      .mockRejectedValueOnce(new Error('unexpected secret-token'))

    const { body, status } = await callNic('/nic/update?hostname=fritz.example.com&myip=9.9.9.9', { authorization: BASIC_AUTH })
    expect(status).toBe(500)
    expect(body).toBe('911')
    expect(log.error).toHaveBeenCalledOnce()
    spy.mockRestore()
  })
})
