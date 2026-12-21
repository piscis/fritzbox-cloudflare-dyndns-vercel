import type { WorkersKvNamespace } from '~~/server/utils/cloudflareEnv'
import type { DynDnsConfig } from '~~/server/utils/dyndnsConfig'
import type { RecordType } from '~~/server/utils/dyndnsErrors'

export interface DnsRecordSnapshot {
  id: string
  name: string
  type: RecordType
  content: string
  proxied: boolean
  ttl: number
}

export type CacheLookupResult<T>
  = | { hit: true, value: T }
    | { hit: false }

export interface DynDnsCache {
  getZoneId: (token: string, zone: string) => Promise<CacheLookupResult<string>>
  setZoneId: (token: string, zone: string, zoneId: string) => Promise<void>
  getRecord: (token: string, zoneId: string, fqdn: string, type: RecordType) => Promise<CacheLookupResult<DnsRecordSnapshot | null>>
  setRecord: (token: string, zoneId: string, fqdn: string, type: RecordType, record: DnsRecordSnapshot | null) => Promise<void>
  invalidateRecord: (token: string, zoneId: string, fqdn: string, type: RecordType) => Promise<void>
}

const MIN_KV_TTL_SECONDS = 60

async function hashToken(token: string): Promise<string> {
  const bytes = new TextEncoder().encode(token)
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [
    ...new Uint8Array(digest),
  ]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16)
}

async function zoneCacheKey(token: string, zone: string): Promise<string> {
  return `zone:${await hashToken(token)}:${zone}`
}

async function recordCacheKey(
  token: string,
  zoneId: string,
  fqdn: string,
  type: RecordType,
): Promise<string> {
  return `record:${await hashToken(token)}:${zoneId}:${fqdn}:${type}`
}

export function createDynDnsCache(
  kv: WorkersKvNamespace | undefined,
  config: Pick<DynDnsConfig, 'zoneCacheTtl' | 'recordCacheTtl'>,
): DynDnsCache {
  async function readJson<T>(key: string): Promise<CacheLookupResult<T>> {
    if (!kv) {
      return { hit: false }
    }
    try {
      const raw = await kv.get(key)
      if (raw === null) {
        return { hit: false }
      }
      const parsed = JSON.parse(raw) as { value: T }
      return { hit: true, value: parsed.value }
    }
    catch {
      return { hit: false }
    }
  }

  async function writeJson<T>(key: string, value: T, ttl: number): Promise<void> {
    if (!kv || ttl <= 0) {
      return
    }
    try {
      await kv.put(key, JSON.stringify({ value }), {
        expirationTtl: Math.max(MIN_KV_TTL_SECONDS, ttl),
      })
    }
    catch {
      return undefined
    }
  }

  return {
    async getZoneId(token, zone) {
      if (!kv || config.zoneCacheTtl <= 0) {
        return { hit: false }
      }
      return await readJson<string>(await zoneCacheKey(token, zone))
    },

    async setZoneId(token, zone, zoneId) {
      if (!kv || config.zoneCacheTtl <= 0) {
        return
      }
      await writeJson(await zoneCacheKey(token, zone), zoneId, config.zoneCacheTtl)
    },

    async getRecord(token, zoneId, fqdn, type) {
      if (!kv || config.recordCacheTtl <= 0) {
        return { hit: false }
      }
      return await readJson<DnsRecordSnapshot | null>(await recordCacheKey(token, zoneId, fqdn, type))
    },

    async setRecord(token, zoneId, fqdn, type, record) {
      if (!kv || config.recordCacheTtl <= 0) {
        return
      }
      await writeJson(await recordCacheKey(token, zoneId, fqdn, type), record, config.recordCacheTtl)
    },

    async invalidateRecord(token, zoneId, fqdn, type) {
      if (!kv) {
        return
      }
      try {
        await kv.delete(await recordCacheKey(token, zoneId, fqdn, type))
      }
      catch {
        return undefined
      }
    },
  }
}
