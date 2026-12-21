import type { ORPCError } from '@orpc/server'
import { call } from '@orpc/server'
import { describe, expect, it, vi } from 'vitest'
import { fritzDynDnsRoute } from '~~/server/router/procedures/fritz-dyndns'
import {
  INVALID_IPV4_MESSAGE,
  INVALID_IPV6_MESSAGE,
  INVALID_IPV6_PREFIX_MESSAGE,
  INVALID_IPV6_SUFFIX_MESSAGE,
  MISSING_IP_MESSAGE,
  MISSING_IPV6_PREFIX_MESSAGE,
  MISSING_IPV6_SUFFIX_MESSAGE,
  MISSING_TOKEN_MESSAGE,
  suffixRecordNotListed,
} from '~~/shared/dyndnsMessages'
import { createNitroContextStub } from '../helpers/h3'

const cf = vi.hoisted(() => ({
  ctor: vi.fn(),
}))

vi.mock('cloudflare', async (importOriginal) => {
  const actual = await importOriginal<typeof import('cloudflare')>()
  return {
    ...actual,
    default: class Cloudflare {
      zones = {
        list: vi.fn(),
      }

      dns = {
        records: {
          list: vi.fn(),
          update: vi.fn(),
          create: vi.fn(),
        },
      }

      constructor(opts: { apiToken: string }) {
        cf.ctor(opts)
      }
    },
  }
})

vi.mock('~~/server/utils/useLogger', () => ({
  default: () => ({
    logger: {
      error: vi.fn(),
      info: vi.fn(),
    },
  }),
  logUpdateSummary: vi.fn(),
}))

const VALID = {
  token: 'cf-token',
  zone: 'example.com',
  record: 'fritz.example.com',
}

async function expectBadRequest(
  query: Record<string, unknown>,
  headers?: Record<string, string>,
) {
  const { context } = createNitroContextStub()

  const error: ORPCError<string, any> = await call(
    fritzDynDnsRoute,
    {
      query,
      ...(headers
        ? { headers }
        : {}),
    } as never,
    { context } as never,
  ).then(
    () => {
      throw new Error('expected input validation to reject, but it resolved')
    },
    (e: ORPCError<string, any>) => e,
  )

  expect(error.code).toBe('BAD_REQUEST')
  expect(error.status).toBe(400)

  return error
}

describe('fritz-dyndns · input validation', () => {
  it.each(['zone', 'record'])('rejects a request missing %s', async (field) => {
    const query: Record<string, unknown> = { ...VALID, ipv4: '9.9.9.9' }
    delete query[field]

    const error = await expectBadRequest(query)
    const issues = (error.data as { issues?: { path?: unknown[] }[] })?.issues ?? []

    expect(issues.some(i => i.path?.includes(field))).toBe(true)
  })

  it('rejects a request with empty record entries', async () => {
    await expectBadRequest({ ...VALID, record: ' , ', ipv4: '9.9.9.9' })
  })

  it('rejects a whitespace- or dot-only zone', async () => {
    for (const zone of ['   ', '...']) {
      const error = await expectBadRequest({ ...VALID, zone, ipv4: '9.9.9.9' })
      const issues = (error.data as { issues?: { path?: unknown[], message?: string }[] })?.issues ?? []

      expect(issues.some(i => i.path?.includes('zone') && i.message === 'Missing zone URL parameter.')).toBe(true)
    }
  })

  it('rejects a request with no token in query or Authorization header', async () => {
    const error = await expectBadRequest({
      zone: 'example.com',
      record: 'fritz.example.com',
      ipv4: '9.9.9.9',
    })

    expect(error.message).toBe(MISSING_TOKEN_MESSAGE)
    expect(cf.ctor).not.toHaveBeenCalled()
  })

  it('rejects a request with neither ipv4, ipv6, nor ipv6suffix', async () => {
    const error = await expectBadRequest({ ...VALID })
    const issues = (error.data as { issues?: { message?: string }[] })?.issues ?? []

    expect(issues.some(i => i.message === MISSING_IP_MESSAGE)).toBe(true)
  })

  it('treats empty ipv4 and ipv6 strings as omitted', async () => {
    const error = await expectBadRequest({ ...VALID, ipv4: '', ipv6: '   ' })
    const issues = (error.data as { issues?: { message?: string }[] })?.issues ?? []

    expect(issues.some(i => i.message === MISSING_IP_MESSAGE)).toBe(true)
  })

  it('rejects an invalid ipv4 literal', async () => {
    const error = await expectBadRequest({ ...VALID, ipv4: '999.0.0.1' })
    const issues = (error.data as { issues?: { message?: string }[] })?.issues ?? []

    expect(issues.some(i => i.message === INVALID_IPV4_MESSAGE)).toBe(true)
  })

  it('rejects an invalid ipv6 literal', async () => {
    const error = await expectBadRequest({ ...VALID, ipv6: 'not-an-ip' })
    const issues = (error.data as { issues?: { message?: string }[] })?.issues ?? []

    expect(issues.some(i => i.message === INVALID_IPV6_MESSAGE)).toBe(true)
  })

  it('rejects ipv6suffix without ipv6prefix and vice versa', async () => {
    const missingPrefix = await expectBadRequest({ ...VALID, ipv6suffix: 'fritz:1::1' })
    expect(((missingPrefix.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === MISSING_IPV6_PREFIX_MESSAGE)).toBe(true)

    const missingSuffix = await expectBadRequest({ ...VALID, ipv6prefix: '2001:db8::/64' })
    expect(((missingSuffix.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === MISSING_IPV6_SUFFIX_MESSAGE)).toBe(true)
  })

  it('rejects malformed ipv6prefix and ipv6suffix entries', async () => {
    const badPrefix = await expectBadRequest({
      ...VALID,
      ipv6prefix: 'bad/64',
      ipv6suffix: 'fritz:1:2:3:4',
    })
    expect(((badPrefix.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === INVALID_IPV6_PREFIX_MESSAGE)).toBe(true)

    const badSuffix = await expectBadRequest({
      ...VALID,
      ipv6prefix: '2001:db8::/64',
      ipv6suffix: 'fritz-no-colon',
    })
    expect(((badSuffix.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === INVALID_IPV6_SUFFIX_MESSAGE)).toBe(true)
  })

  it('rejects duplicate ipv6suffix records and overlapping interface IDs', async () => {
    const duplicate = await expectBadRequest({
      ...VALID,
      ipv6prefix: '2001:db8::/64',
      ipv6suffix: ['fritz:0:0:0:1', 'fritz:0:0:0:2'],
    })
    expect(((duplicate.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === INVALID_IPV6_SUFFIX_MESSAGE)).toBe(true)

    const overlap = await expectBadRequest({
      ...VALID,
      ipv6prefix: '2001:db8::/64',
      ipv6suffix: 'fritz:2001:db8::1',
    })
    expect(((overlap.data as { issues?: { message?: string }[] })?.issues ?? [])
      .some(i => i.message === INVALID_IPV6_SUFFIX_MESSAGE)).toBe(true)
  })

  it('rejects an ipv6suffix record not listed in record', async () => {
    const error = await expectBadRequest({
      ...VALID,
      ipv6prefix: '2001:db8::/64',
      ipv6suffix: 'nas:9e6b:ff:fe50:179a',
    })
    const issues = (error.data as { issues?: { message?: string }[] })?.issues ?? []

    expect(issues.some(i => i.message === suffixRecordNotListed('nas.example.com'))).toBe(true)
  })

  it('rejects a non-string ipv4', async () => {
    await expectBadRequest({
      ...VALID,
      ipv4: { nope: true },
    })
  })

  it('never constructs a Cloudflare client when validation fails', async () => {
    await expectBadRequest({ ...VALID })

    expect(cf.ctor).not.toHaveBeenCalled()
  })
})
