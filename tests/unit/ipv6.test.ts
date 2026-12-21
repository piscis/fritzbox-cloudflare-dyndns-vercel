import { describe, expect, it } from 'vitest'
import {
  combineIpv6PrefixAndSuffix,
  formatIpv6FromBigInt,
  isValidIpv4,
  isValidIpv6,
  parseIpv6Prefix,
  parseIpv6SuffixEntries,
  parseIpv6ToBigInt,
} from '~~/server/utils/ipv6'

describe('ipv4 validation', () => {
  it.each([
    '0.0.0.0',
    '192.0.2.1',
    '203.0.113.7',
    '255.255.255.255',
  ])('accepts %s', (ip) => {
    expect(isValidIpv4(ip)).toBe(true)
  })

  it.each([
    '',
    '1.2.3',
    '1.2.3.4.5',
    '256.0.0.1',
    '01.2.3.4',
    'a.b.c.d',
    '1.2.3.-1',
  ])('rejects %s', (ip) => {
    expect(isValidIpv4(ip)).toBe(false)
  })
})

describe('ipv6 parsing and RFC 5952 formatting', () => {
  it.each([
    ['2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8::1'],
    ['2001:db8:0:1:1:1:1:1', '2001:db8:0:1:1:1:1:1'],
    ['2001:db8:0:0:1:0:0:1', '2001:db8::1:0:0:1'],
    ['::', '::'],
    ['::1', '::1'],
    ['::ffff:192.0.2.1', '::ffff:c000:201'],
    ['fe80::1', 'fe80::1'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(isValidIpv6(input)).toBe(true)
    expect(formatIpv6FromBigInt(parseIpv6ToBigInt(input))).toBe(expected)
  })

  it.each([
    '',
    '2001:db8::1::2',
    '2001:db8:::1',
    '2001:db8:gggg::1',
    '2001:db8::1%eth0',
    '1:2:3:4:5:6:7',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7:8::',
    '2001:db8::192.0.2.1:1',
    '2001:db8::999.0.2.1',
  ])('rejects invalid ipv6 %s', (input) => {
    expect(isValidIpv6(input)).toBe(false)
  })

  it('rejects out-of-range BigInt values when formatting', () => {
    expect(() => formatIpv6FromBigInt(-1n)).toThrow()
    expect(() => formatIpv6FromBigInt(1n << 128n)).toThrow()
  })
})

describe('ipv6 prefix and suffix combination', () => {
  it('combines a /64 prefix with an interface ID', () => {
    const prefix = parseIpv6Prefix('2001:db8:1:2::/64')

    expect(prefix.prefixLength).toBe(64)
    expect(combineIpv6PrefixAndSuffix(prefix, '9e6b:ff:fe50:179a')).toBe('2001:db8:1:2:9e6b:ff:fe50:179a')
    expect(combineIpv6PrefixAndSuffix(prefix, '::9e6b:ff:fe50:179a')).toBe('2001:db8:1:2:9e6b:ff:fe50:179a')
  })

  it('masks host bits and supports /56, /0, and bare prefixes defaulting to /64', () => {
    const masked = parseIpv6Prefix('2001:db8:1:2:abcd::1234/64')
    expect(formatIpv6FromBigInt(masked.network)).toBe('2001:db8:1:2::')

    const prefix56 = parseIpv6Prefix('2001:db8:1:200::/56')
    expect(combineIpv6PrefixAndSuffix(prefix56, '0:1:2:3:4')).toBe('2001:db8:1:200:1:2:3:4')

    const bare = parseIpv6Prefix('2001:db8:1:2::')
    expect(bare.prefixLength).toBe(64)

    const zero = parseIpv6Prefix('::/0')
    expect(zero.mask).toBe(0n)
    expect(combineIpv6PrefixAndSuffix(zero, '2001:db8::1')).toBe('2001:db8::1')
  })

  it('rejects overlapping interface IDs and malformed prefixes', () => {
    const prefix = parseIpv6Prefix('2001:db8:1:2::/64')
    expect(() => combineIpv6PrefixAndSuffix(prefix, '2001:db8::1')).toThrow()
    expect(() => parseIpv6Prefix('')).toThrow()
    expect(() => parseIpv6Prefix('2001:db8::/64/1')).toThrow()
    expect(() => parseIpv6Prefix('2001:db8::/129')).toThrow()
    expect(() => parseIpv6Prefix('2001:db8::/abc')).toThrow()
  })

  it('parses comma-separated and repeated ipv6suffix entries', () => {
    expect(parseIpv6SuffixEntries(undefined)).toStrictEqual([])
    expect(parseIpv6SuffixEntries('nas:9e6b:ff:fe50:179a, , server:::1')).toStrictEqual([
      { rawLabel: 'nas', iid: '9e6b:ff:fe50:179a' },
      { rawLabel: 'server', iid: '::1' },
    ])
    expect(parseIpv6SuffixEntries(['a:1::1', 'b:2::2'])).toStrictEqual([
      { rawLabel: 'a', iid: '1::1' },
      { rawLabel: 'b', iid: '2::2' },
    ])
  })

  it('rejects malformed ipv6suffix entries', () => {
    expect(() => parseIpv6SuffixEntries('missing-colon')).toThrow()
    expect(() => parseIpv6SuffixEntries(':1:2:3:4')).toThrow()
    expect(() => parseIpv6SuffixEntries('nas:')).toThrow()
  })
})
