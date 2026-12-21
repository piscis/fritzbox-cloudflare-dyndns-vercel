export const MISSING_IP_MESSAGE = 'Missing ipv4 or ipv6 URL parameter.'
export const MISSING_TOKEN_MESSAGE = 'Missing token URL parameter.'
export const INVALID_IPV4_MESSAGE = 'Invalid ipv4 URL parameter.'
export const INVALID_IPV6_MESSAGE = 'Invalid ipv6 URL parameter.'
export const MISSING_IPV6_PREFIX_MESSAGE = 'Missing ipv6prefix URL parameter.'
export const MISSING_IPV6_SUFFIX_MESSAGE = 'Missing ipv6suffix URL parameter.'
export const INVALID_IPV6_PREFIX_MESSAGE = 'Invalid ipv6prefix URL parameter.'
export const INVALID_IPV6_SUFFIX_MESSAGE = 'Invalid ipv6suffix URL parameter.'
export const AUTH_FAILED_MESSAGE = 'Cloudflare authentication failed.'
export const AUTHZ_FAILED_MESSAGE = 'Cloudflare authorization failed.'
export const RATE_LIMIT_MESSAGE = 'Too many requests.'
export const CF_RATE_LIMIT_MESSAGE = 'Cloudflare rate limit exceeded.'
export const UPSTREAM_UNREACHABLE_MESSAGE = 'Cloudflare API unreachable.'
export const SERVICE_UNAVAILABLE_MESSAGE = 'Service Unavailable'

export function zoneNotFound(zone: string): string {
  return `Zone "${zone}" not found.`
}

export function zoneNotAllowed(zone: string): string {
  return `Zone "${zone}" is not allowed on this instance.`
}

export function aRecordNotFound(record: string): string {
  return `A record for "${record}" does not exist.`
}

export function aaaaRecordNotFound(record: string): string {
  return `AAAA record for "${record}" does not exist.`
}

export function suffixRecordNotListed(record: string): string {
  return `Record "${record}" in ipv6suffix is not in record URL parameter.`
}
