import { describe, expect, it } from 'vitest'
import {
  aaaaRecordNotFound,
  aRecordNotFound,
  AUTH_FAILED_MESSAGE,
  AUTHZ_FAILED_MESSAGE,
  CF_RATE_LIMIT_MESSAGE,
  INVALID_IPV4_MESSAGE,
  INVALID_IPV6_MESSAGE,
  INVALID_IPV6_PREFIX_MESSAGE,
  INVALID_IPV6_SUFFIX_MESSAGE,
  MISSING_IP_MESSAGE,
  MISSING_IPV6_PREFIX_MESSAGE,
  MISSING_IPV6_SUFFIX_MESSAGE,
  MISSING_TOKEN_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  suffixRecordNotListed,
  UPSTREAM_UNREACHABLE_MESSAGE,
  zoneNotAllowed,
  zoneNotFound,
} from '~~/shared/dyndnsMessages'

describe('dyndns messages', () => {
  it('names the zone that was not found', () => {
    expect(zoneNotFound('example.com')).toBe('Zone "example.com" not found.')
  })

  it('names the zone that is not allowed', () => {
    expect(zoneNotAllowed('example.com')).toBe('Zone "example.com" is not allowed on this instance.')
  })

  it('names the record that has no A record', () => {
    expect(aRecordNotFound('fritz.example.com')).toBe('A record for "fritz.example.com" does not exist.')
  })

  it('names the record that has no AAAA record', () => {
    expect(aaaaRecordNotFound('fritz.example.com')).toBe('AAAA record for "fritz.example.com" does not exist.')
  })

  it('names the missing suffix record', () => {
    expect(suffixRecordNotListed('nas.example.com')).toBe('Record "nas.example.com" in ipv6suffix is not in record URL parameter.')
  })

  it('exports static validation and upstream messages', () => {
    expect(MISSING_IP_MESSAGE).toBe('Missing ipv4 or ipv6 URL parameter.')
    expect(MISSING_TOKEN_MESSAGE).toBe('Missing token URL parameter.')
    expect(INVALID_IPV4_MESSAGE).toBe('Invalid ipv4 URL parameter.')
    expect(INVALID_IPV6_MESSAGE).toBe('Invalid ipv6 URL parameter.')
    expect(MISSING_IPV6_PREFIX_MESSAGE).toBe('Missing ipv6prefix URL parameter.')
    expect(MISSING_IPV6_SUFFIX_MESSAGE).toBe('Missing ipv6suffix URL parameter.')
    expect(INVALID_IPV6_PREFIX_MESSAGE).toBe('Invalid ipv6prefix URL parameter.')
    expect(INVALID_IPV6_SUFFIX_MESSAGE).toBe('Invalid ipv6suffix URL parameter.')
    expect(AUTH_FAILED_MESSAGE).toBe('Cloudflare authentication failed.')
    expect(AUTHZ_FAILED_MESSAGE).toBe('Cloudflare authorization failed.')
    expect(RATE_LIMIT_MESSAGE).toBe('Too many requests.')
    expect(CF_RATE_LIMIT_MESSAGE).toBe('Cloudflare rate limit exceeded.')
    expect(UPSTREAM_UNREACHABLE_MESSAGE).toBe('Cloudflare API unreachable.')
    expect(SERVICE_UNAVAILABLE_MESSAGE).toBe('Service Unavailable')
  })
})
