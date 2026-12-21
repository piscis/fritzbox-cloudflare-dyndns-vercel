import type { H3Event } from 'h3'
import { isValidIpv4, isValidIpv6 } from '~~/server/utils/ipv6'

function decodeBase64Utf8(input: string): string | undefined {
  try {
    const binary = atob(input)
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }
  catch {
    return undefined
  }
}

export function resolveToken(
  queryToken: string | undefined,
  authHeader: string | undefined,
): string | undefined {
  if (queryToken) {
    return queryToken
  }
  if (!authHeader) {
    return undefined
  }

  const spaceIndex = authHeader.indexOf(' ')
  if (spaceIndex === -1) {
    return undefined
  }

  const scheme = authHeader.slice(0, spaceIndex).toLowerCase()
  const value = authHeader.slice(spaceIndex + 1).trim()
  if (!value) {
    return undefined
  }

  if (scheme === 'bearer') {
    return value
  }

  if (scheme === 'basic') {
    const decoded = decodeBase64Utf8(value)
    if (decoded === undefined) {
      return undefined
    }
    const colonIndex = decoded.indexOf(':')
    if (colonIndex === -1) {
      return undefined
    }
    const password = decoded.slice(colonIndex + 1)
    return password || undefined
  }

  return undefined
}

function normalizeCandidateIp(raw: string | undefined): string | undefined {
  if (!raw) {
    return undefined
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return undefined
  }
  const mappedPrefix = '::ffff:'
  const candidate = trimmed.toLowerCase().startsWith(mappedPrefix) && isValidIpv4(trimmed.slice(mappedPrefix.length))
    ? trimmed.slice(mappedPrefix.length)
    : trimmed

  if (isValidIpv4(candidate) || isValidIpv6(candidate)) {
    return candidate
  }
  return undefined
}

export function resolveClientIp(event: H3Event | undefined): string | undefined {
  if (!event) {
    return undefined
  }
  const headers = event.node?.req?.headers
  const cfConnectingIp = headers?.['cf-connecting-ip']
  const xRealIp = headers?.['x-real-ip']
  const remoteAddress = event.node?.req?.socket?.remoteAddress

  const candidates = [
    Array.isArray(cfConnectingIp)
      ? cfConnectingIp[0]
      : cfConnectingIp,
    Array.isArray(xRealIp)
      ? xRealIp[0]
      : xRealIp,
    remoteAddress,
  ]

  for (const candidate of candidates) {
    const ip = normalizeCandidateIp(candidate)
    if (ip) {
      return ip
    }
  }

  return undefined
}
