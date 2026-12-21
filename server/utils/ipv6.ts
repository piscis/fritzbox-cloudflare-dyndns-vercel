export interface ParsedIpv6Prefix {
  network: bigint
  mask: bigint
  prefixLength: number
}

export interface Ipv6SuffixEntry {
  rawLabel: string
  iid: string
}

const IPV4_PART_RE = /^(?:0|[1-9]\d{0,2})$/
const HEX_GROUP_RE = /^[0-9a-f]{1,4}$/i
const IPV6_MAX = (1n << 128n) - 1n

export function isValidIpv4(value: string): boolean {
  const parts = value.split('.')
  if (parts.length !== 4) {
    return false
  }
  return parts.every(part => IPV4_PART_RE.test(part) && Number(part) <= 255)
}

function parseIpv4ToBigInt(value: string): bigint | null {
  if (!isValidIpv4(value)) {
    return null
  }
  const parts = value.split('.').map(Number)
  return (BigInt(parts[0]!) << 24n)
    | (BigInt(parts[1]!) << 16n)
    | (BigInt(parts[2]!) << 8n)
    | BigInt(parts[3]!)
}

function parseSideGroups(side: string, allowIpv4Tail: boolean): number[] | null {
  if (side === '') {
    return []
  }
  const rawParts = side.split(':')
  const groups: number[] = []
  for (let i = 0; i < rawParts.length; i++) {
    const part = rawParts[i]!
    if (part === '') {
      return null
    }
    if (part.includes('.')) {
      if (!allowIpv4Tail || i !== rawParts.length - 1) {
        return null
      }
      const ipv4 = parseIpv4ToBigInt(part)
      if (ipv4 === null) {
        return null
      }
      groups.push(Number((ipv4 >> 16n) & 0xFFFFn))
      groups.push(Number(ipv4 & 0xFFFFn))
      continue
    }
    if (!HEX_GROUP_RE.test(part)) {
      return null
    }
    groups.push(Number.parseInt(part, 16))
  }
  return groups
}

export function parseIpv6ToBigInt(value: string): bigint {
  if (!value || value.includes('%')) {
    throw new Error('Invalid IPv6 address')
  }
  const parts = value.split('::')
  if (parts.length > 2) {
    throw new Error('Invalid IPv6 address')
  }

  let groups: number[]
  if (parts.length === 2) {
    const left = parseSideGroups(parts[0]!, false)
    const right = parseSideGroups(parts[1]!, true)
    if (left === null || right === null) {
      throw new Error('Invalid IPv6 address')
    }
    const missing = 8 - (left.length + right.length)
    if (missing < 1) {
      throw new Error('Invalid IPv6 address')
    }
    groups = [
      ...left,
      ...Array.from<number>({ length: missing }).fill(0),
      ...right,
    ]
  }
  else {
    const full = parseSideGroups(parts[0]!, true)
    if (full === null || full.length !== 8) {
      throw new Error('Invalid IPv6 address')
    }
    groups = full
  }

  let result = 0n
  for (const group of groups) {
    result = (result << 16n) | BigInt(group)
  }
  return result
}

export function isValidIpv6(value: string): boolean {
  try {
    parseIpv6ToBigInt(value)
    return true
  }
  catch {
    return false
  }
}

export function formatIpv6FromBigInt(value: bigint): string {
  if (value < 0n || value > IPV6_MAX) {
    throw new Error('IPv6 value out of range')
  }
  const groups: number[] = []
  for (let shift = 112n; shift >= 0n; shift -= 16n) {
    groups.push(Number((value >> shift) & 0xFFFFn))
  }

  let bestStart = -1
  let bestLength = 0
  let currentStart = -1
  let currentLength = 0

  for (let i = 0; i < groups.length; i++) {
    if (groups[i] === 0) {
      if (currentStart === -1) {
        currentStart = i
        currentLength = 1
      }
      else {
        currentLength += 1
      }
      if (currentLength > bestLength) {
        bestStart = currentStart
        bestLength = currentLength
      }
    }
    else {
      currentStart = -1
      currentLength = 0
    }
  }

  if (bestLength < 2) {
    return groups.map(group => group.toString(16)).join(':')
  }

  const head = groups.slice(0, bestStart).map(group => group.toString(16)).join(':')
  const tail = groups.slice(bestStart + bestLength).map(group => group.toString(16)).join(':')
  return `${head}::${tail}`
}

export function parseIpv6Prefix(value: string): ParsedIpv6Prefix {
  const trimmed = value.trim()
  if (!trimmed) {
    throw new Error('Invalid IPv6 prefix')
  }
  const slashIndex = trimmed.indexOf('/')
  let addressPart = trimmed
  let prefixLength = 64

  if (slashIndex !== -1) {
    if (trimmed.includes('/', slashIndex + 1)) {
      throw new Error('Invalid IPv6 prefix')
    }
    addressPart = trimmed.slice(0, slashIndex)
    const lengthPart = trimmed.slice(slashIndex + 1)
    if (!/^(?:0|[1-9]\d{0,2})$/.test(lengthPart)) {
      throw new Error('Invalid IPv6 prefix')
    }
    prefixLength = Number(lengthPart)
    if (prefixLength < 0 || prefixLength > 128) {
      throw new Error('Invalid IPv6 prefix')
    }
  }

  const address = parseIpv6ToBigInt(addressPart)
  const hostBits = BigInt(128 - prefixLength)
  const mask = prefixLength === 0
    ? 0n
    : (IPV6_MAX >> hostBits) << hostBits
  return {
    network: address & mask,
    mask,
    prefixLength,
  }
}

export function combineIpv6PrefixAndSuffix(prefix: ParsedIpv6Prefix, iid: string): string {
  const normalized = iid.trim()
  const suffix = parseIpv6ToBigInt(normalized.includes('::')
    ? normalized
    : `::${normalized}`)
  if ((suffix & prefix.mask) !== 0n) {
    throw new Error('Interface ID overlaps prefix')
  }
  return formatIpv6FromBigInt(prefix.network | suffix)
}

export function parseIpv6SuffixEntries(raw: string | string[] | undefined): Ipv6SuffixEntry[] {
  if (raw === undefined) {
    return []
  }
  const values = Array.isArray(raw)
    ? raw
    : [raw]
  const entries: Ipv6SuffixEntry[] = []

  for (const value of values) {
    for (const rawPart of value.split(',')) {
      const part = rawPart.trim()
      if (!part) {
        continue
      }
      const sepIndex = part.indexOf(':')
      if (sepIndex === -1) {
        throw new Error('Invalid ipv6suffix entry')
      }
      const rawLabel = part.slice(0, sepIndex).trim()
      const iid = part.slice(sepIndex + 1).trim()
      if (!rawLabel || !iid) {
        throw new Error('Invalid ipv6suffix entry')
      }
      entries.push({ rawLabel, iid })
    }
  }

  return entries
}
