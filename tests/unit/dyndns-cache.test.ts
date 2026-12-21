import type { WorkersKvNamespace } from '~~/server/utils/cloudflareEnv'
import { describe, expect, it, vi } from 'vitest'
import { createDynDnsCache } from '~~/server/utils/dyndnsCache'

function createMockKv() {
  const store = new Map<string, string>()
  const kv: WorkersKvNamespace = {
    get: vi.fn(async key => store.get(key) ?? null),
    put: vi.fn(async (key, value) => {
      store.set(key, value)
    }),
    delete: vi.fn(async (key) => {
      store.delete(key)
    }),
  }
  return { store, kv }
}

describe('dyndnsCache', () => {
  it('behaves as a no-op when KV is unbound or TTL is 0', async () => {
    const unbound = createDynDnsCache(undefined, { zoneCacheTtl: 300, recordCacheTtl: 60 })
    await unbound.setZoneId('token-a', 'example.com', 'z1')
    expect(await unbound.getZoneId('token-a', 'example.com')).toStrictEqual({ hit: false })
    await unbound.setRecord('token-a', 'z1', 'a.example.com', 'A', null)
    expect(await unbound.getRecord('token-a', 'z1', 'a.example.com', 'A')).toStrictEqual({ hit: false })
    await unbound.invalidateRecord('token-a', 'z1', 'a.example.com', 'A')

    const { kv } = createMockKv()
    const disabled = createDynDnsCache(kv, { zoneCacheTtl: 0, recordCacheTtl: 0 })
    await disabled.setZoneId('token-a', 'example.com', 'z1')
    expect(await disabled.getZoneId('token-a', 'example.com')).toStrictEqual({ hit: false })
    await disabled.setRecord('token-a', 'z1', 'a.example.com', 'A', null)
    expect(await disabled.getRecord('token-a', 'z1', 'a.example.com', 'A')).toStrictEqual({ hit: false })
    expect(kv.put).not.toHaveBeenCalled()
  })

  it('isolates tenants by hashing tokens and never stores raw tokens in keys', async () => {
    const { store, kv } = createMockKv()
    const cache = createDynDnsCache(kv, { zoneCacheTtl: 300, recordCacheTtl: 60 })

    await cache.setZoneId('secret-token-one', 'example.com', 'zone-1')
    await cache.setZoneId('secret-token-two', 'example.com', 'zone-2')

    expect(await cache.getZoneId('secret-token-one', 'example.com')).toStrictEqual({ hit: true, value: 'zone-1' })
    expect(await cache.getZoneId('secret-token-two', 'example.com')).toStrictEqual({ hit: true, value: 'zone-2' })
    for (const key of store.keys()) {
      expect(key).not.toContain('secret-token-one')
      expect(key).not.toContain('secret-token-two')
    }
  })

  it('distinguishes cached null records from cache misses, clamps TTL >= 60s, and invalidates', async () => {
    const { kv } = createMockKv()
    const cache = createDynDnsCache(kv, { zoneCacheTtl: 10, recordCacheTtl: 15 })

    expect(await cache.getRecord('tok', 'z1', 'a.example.com', 'A')).toStrictEqual({ hit: false })

    await cache.setRecord('tok', 'z1', 'a.example.com', 'A', null)
    expect(kv.put).toHaveBeenCalledWith(expect.any(String), '{"value":null}', { expirationTtl: 60 })
    expect(await cache.getRecord('tok', 'z1', 'a.example.com', 'A')).toStrictEqual({ hit: true, value: null })

    await cache.invalidateRecord('tok', 'z1', 'a.example.com', 'A')
    expect(await cache.getRecord('tok', 'z1', 'a.example.com', 'A')).toStrictEqual({ hit: false })
  })

  it('fails open when KV throws errors', async () => {
    const kv: WorkersKvNamespace = {
      get: vi.fn().mockRejectedValue(new Error('kv down')),
      put: vi.fn().mockRejectedValue(new Error('kv down')),
      delete: vi.fn().mockRejectedValue(new Error('kv down')),
    }
    const cache = createDynDnsCache(kv, { zoneCacheTtl: 300, recordCacheTtl: 60 })

    expect(await cache.getZoneId('tok', 'example.com')).toStrictEqual({ hit: false })
    await expect(cache.setZoneId('tok', 'example.com', 'z1')).resolves.toBeUndefined()
    await expect(cache.invalidateRecord('tok', 'z1', 'a.example.com', 'A')).resolves.toBeUndefined()
  })
})
