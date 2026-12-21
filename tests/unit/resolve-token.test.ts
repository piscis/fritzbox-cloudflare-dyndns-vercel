import type { H3Event } from 'h3'
import { describe, expect, it } from 'vitest'
import { resolveClientIp, resolveToken } from '~~/server/utils/resolveToken'

describe('resolveToken', () => {
  it('prefers the query parameter over Authorization headers', () => {
    expect(resolveToken('query-token', 'Bearer header-token')).toBe('query-token')
  })

  it('extracts Bearer tokens case-insensitively', () => {
    expect(resolveToken(undefined, 'bearer my-secret-token')).toBe('my-secret-token')
    expect(resolveToken(undefined, 'Bearer   spaced-token  ')).toBe('spaced-token')
  })

  it('extracts HTTP Basic passwords and ignores usernames', () => {
    expect(resolveToken(undefined, `Basic ${btoa('fritz:pw:with:colons')}`)).toBe('pw:with:colons')
    expect(resolveToken(undefined, `basic ${btoa('user:secret')}`)).toBe('secret')
  })

  it('returns undefined for missing, unsupported, or malformed headers', () => {
    expect(resolveToken(undefined, undefined)).toBeUndefined()
    expect(resolveToken(undefined, 'TokenWithoutSpace')).toBeUndefined()
    expect(resolveToken(undefined, 'Bearer   ')).toBeUndefined()
    expect(resolveToken(undefined, 'Digest abc')).toBeUndefined()
    expect(resolveToken(undefined, 'Basic !!!not-base64!!!')).toBeUndefined()
    expect(resolveToken(undefined, `Basic ${btoa('no-colon')}`)).toBeUndefined()
    expect(resolveToken(undefined, `Basic ${btoa('user:')}`)).toBeUndefined()
  })
})

describe('resolveClientIp', () => {
  function eventWith(headers: Record<string, string | string[] | undefined>, remoteAddress?: string): H3Event {
    return {
      node: {
        req: {
          headers,
          socket: { remoteAddress },
        },
      },
    } as unknown as H3Event
  }

  it('prefers CF-Connecting-IP, then X-Real-IP, then socket remoteAddress', () => {
    expect(resolveClientIp(eventWith({ 'cf-connecting-ip': '198.51.100.1', 'x-real-ip': '192.0.2.2' }, '127.0.0.1')))
      .toBe('198.51.100.1')
    expect(resolveClientIp(eventWith({
      'cf-connecting-ip': ['2001:db8::5'],
    }, '127.0.0.1')))
      .toBe('2001:db8::5')
    expect(resolveClientIp(eventWith({
      'x-real-ip': ['192.0.2.2'],
    }, '127.0.0.1')))
      .toBe('192.0.2.2')
    expect(resolveClientIp(eventWith({}, '192.0.2.9')))
      .toBe('192.0.2.9')
  })

  it('strips ::ffff: IPv4-mapped IPv6 prefix', () => {
    expect(resolveClientIp(eventWith({}, '::ffff:203.0.113.7'))).toBe('203.0.113.7')
  })

  it('ignores empty or invalid candidate values and missing event', () => {
    expect(resolveClientIp(undefined)).toBeUndefined()
    expect(resolveClientIp(eventWith({ 'cf-connecting-ip': '   ', 'x-real-ip': 'invalid' }, 'nope')))
      .toBeUndefined()
  })
})
