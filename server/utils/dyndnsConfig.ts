import { normalizeZone } from '~~/server/utils/normalizeRecords'

export interface DynDnsConfig {
  allowedZones: string[]
  createMissingRecords: boolean
  defaultTtl: number
  defaultProxied: boolean
  zoneCacheTtl: number
  recordCacheTtl: number
  cfTimeoutMs: number
  cfMaxRetries: number
  docsEnabled: boolean
}

const DEFAULT_CONFIG: DynDnsConfig = {
  allowedZones: [],
  createMissingRecords: false,
  defaultTtl: 1,
  defaultProxied: false,
  zoneCacheTtl: 300,
  recordCacheTtl: 60,
  cfTimeoutMs: 10_000,
  cfMaxRetries: 2,
  docsEnabled: true,
}

function parseAllowedZones(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((entry): entry is string => typeof entry === 'string')
      .map(normalizeZone)
      .filter(Boolean)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) {
      return []
    }
    return trimmed
      .split(',')
      .map(normalizeZone)
      .filter(Boolean)
  }
  return []
}

function parseBoolean(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') {
    return raw
  }
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') {
      return true
    }
    if (normalized === 'false' || normalized === '0') {
      return false
    }
  }
  return fallback
}

function parseInteger(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isInteger(raw)) {
    return raw
  }
  if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
    return Number.parseInt(raw.trim(), 10)
  }
  return fallback
}

export function getDynDnsConfig(): DynDnsConfig {
  const runtimeConfig = useRuntimeConfig() as Record<string, unknown>

  const defaultTtl = parseInteger(runtimeConfig.defaultTtl, DEFAULT_CONFIG.defaultTtl)
  if (defaultTtl !== 1 && (defaultTtl < 60 || defaultTtl > 86_400)) {
    throw new Error('defaultTtl must be 1 (automatic) or between 60 and 86400.')
  }

  const zoneCacheTtl = parseInteger(runtimeConfig.zoneCacheTtl, DEFAULT_CONFIG.zoneCacheTtl)
  const recordCacheTtl = parseInteger(runtimeConfig.recordCacheTtl, DEFAULT_CONFIG.recordCacheTtl)
  const cfTimeoutMs = parseInteger(runtimeConfig.cfTimeoutMs, DEFAULT_CONFIG.cfTimeoutMs)
  const cfMaxRetries = parseInteger(runtimeConfig.cfMaxRetries, DEFAULT_CONFIG.cfMaxRetries)

  if (zoneCacheTtl < 0) {
    throw new Error('zoneCacheTtl must be >= 0.')
  }
  if (recordCacheTtl < 0) {
    throw new Error('recordCacheTtl must be >= 0.')
  }
  if (cfTimeoutMs <= 0) {
    throw new Error('cfTimeoutMs must be > 0.')
  }
  if (cfMaxRetries < 0) {
    throw new Error('cfMaxRetries must be >= 0.')
  }

  return {
    allowedZones: parseAllowedZones(runtimeConfig.allowedZones),
    createMissingRecords: parseBoolean(runtimeConfig.createMissingRecords, DEFAULT_CONFIG.createMissingRecords),
    defaultTtl,
    defaultProxied: parseBoolean(runtimeConfig.defaultProxied, DEFAULT_CONFIG.defaultProxied),
    zoneCacheTtl,
    recordCacheTtl,
    cfTimeoutMs,
    cfMaxRetries,
    docsEnabled: parseBoolean(runtimeConfig.docsEnabled, DEFAULT_CONFIG.docsEnabled),
  }
}
