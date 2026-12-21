import type { DnsRecordSnapshot, DynDnsCache } from '~~/server/utils/dyndnsCache'
import type { DynDnsConfig } from '~~/server/utils/dyndnsConfig'
import type { RecordType } from '~~/server/utils/dyndnsErrors'
import Cloudflare from 'cloudflare'
import {
  mapCloudflareError,
  RecordNotFoundError,
  ZoneNotFoundError,
} from '~~/server/utils/dyndnsErrors'
import { aaaaRecordNotFound, aRecordNotFound, zoneNotFound } from '~~/shared/dyndnsMessages'

export type RecordAction = 'updated' | 'unchanged' | 'created' | 'error'

export interface RecordResult {
  fqdn: string
  type: RecordType
  content: string
  action: RecordAction
  message?: string
}

export interface CloudflareService {
  getZoneId: (zone: string) => Promise<string>
  findZoneForHostname: (hostname: string) => Promise<{ zoneId: string, zoneName: string } | null>
  getRecordsForFqdn: (zoneId: string, fqdn: string, types: RecordType[]) => Promise<Record<RecordType, DnsRecordSnapshot | null>>
  upsertRecord: (
    zoneId: string,
    fqdn: string,
    type: RecordType,
    content: string,
    existing: DnsRecordSnapshot | null,
  ) => Promise<RecordResult>
}

function toSnapshot(record: Cloudflare.DNS.RecordResponse): DnsRecordSnapshot {
  const raw = record as {
    id: string
    name: string
    type: RecordType
    content?: string
    proxied?: boolean
    ttl?: number
  }
  return {
    id: raw.id,
    name: raw.name,
    type: raw.type,
    content: raw.content ?? '',
    proxied: raw.proxied ?? false,
    ttl: Number(raw.ttl ?? 1),
  }
}

export function createCloudflareService(
  token: string,
  config: DynDnsConfig,
  cache: DynDnsCache,
): CloudflareService {
  const cf = new Cloudflare({
    apiToken: token,
    timeout: config.cfTimeoutMs,
    maxRetries: config.cfMaxRetries,
  })

  return {
    async getZoneId(zone) {
      const normalized = zone.toLowerCase()
      const cached = await cache.getZoneId(token, normalized)
      if (cached.hit) {
        return cached.value
      }

      try {
        for await (const cfZone of cf.zones.list({ name: normalized })) {
          if (cfZone?.name?.toLowerCase() === normalized) {
            await cache.setZoneId(token, normalized, cfZone.id)
            return cfZone.id
          }
        }
      }
      catch (error) {
        throw mapCloudflareError(error)
      }

      throw new ZoneNotFoundError(zoneNotFound(zone))
    },

    async findZoneForHostname(hostname) {
      const normalized = hostname.toLowerCase().replace(/\.+$/, '')
      let best: { zoneId: string, zoneName: string } | null = null

      try {
        for await (const cfZone of cf.zones.list()) {
          const zoneName = cfZone?.name?.toLowerCase()
          if (!zoneName) {
            continue
          }
          const matches = normalized === zoneName || normalized.endsWith(`.${zoneName}`)
          if (matches && (!best || zoneName.length > best.zoneName.length)) {
            best = { zoneId: cfZone.id, zoneName }
          }
        }
      }
      catch (error) {
        throw mapCloudflareError(error)
      }

      return best
    },

    async getRecordsForFqdn(zoneId, fqdn, types) {
      const result: Record<RecordType, DnsRecordSnapshot | null> = {
        A: null,
        AAAA: null,
      }
      const uncachedTypes: RecordType[] = []

      for (const type of types) {
        const cached = await cache.getRecord(token, zoneId, fqdn, type)
        if (cached.hit) {
          result[type] = cached.value
        }
        else {
          uncachedTypes.push(type)
        }
      }

      if (uncachedTypes.length === 0) {
        return result
      }

      const found: Record<RecordType, DnsRecordSnapshot | null> = {
        A: null,
        AAAA: null,
      }

      try {
        for await (const dnsRecord of cf.dns.records.list({
          zone_id: zoneId,
          name: { exact: fqdn },
        })) {
          if (
            dnsRecord.name?.toLowerCase() === fqdn.toLowerCase()
            && (dnsRecord.type === 'A' || dnsRecord.type === 'AAAA')
            && found[dnsRecord.type] === null
          ) {
            found[dnsRecord.type] = toSnapshot(dnsRecord)
          }
        }
      }
      catch (error) {
        throw mapCloudflareError(error, { fqdn })
      }

      for (const type of uncachedTypes) {
        result[type] = found[type]
        await cache.setRecord(token, zoneId, fqdn, type, found[type])
      }

      return result
    },

    async upsertRecord(zoneId, fqdn, type, content, existing) {
      if (existing !== null) {
        if (existing.content === content) {
          return {
            fqdn,
            type,
            content,
            action: 'unchanged',
          }
        }
        try {
          await cf.dns.records.update(existing.id, {
            zone_id: zoneId,
            name: existing.name,
            type,
            proxied: existing.proxied,
            ttl: existing.ttl,
            content,
          })
        }
        catch (error) {
          throw mapCloudflareError(error, { fqdn, type })
        }
        await cache.invalidateRecord(token, zoneId, fqdn, type)
        return {
          fqdn,
          type,
          content,
          action: 'updated',
        }
      }

      if (!config.createMissingRecords) {
        throw new RecordNotFoundError(
          type === 'A'
            ? aRecordNotFound(fqdn)
            : aaaaRecordNotFound(fqdn),
        )
      }

      try {
        await cf.dns.records.create({
          zone_id: zoneId,
          name: fqdn,
          type,
          content,
          ttl: config.defaultTtl,
          proxied: config.defaultProxied,
        })
      }
      catch (error) {
        throw mapCloudflareError(error, { fqdn, type })
      }
      await cache.invalidateRecord(token, zoneId, fqdn, type)
      return {
        fqdn,
        type,
        content,
        action: 'created',
      }
    },
  }
}
