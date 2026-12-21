import { afterEach, describe, expect, it, vi } from 'vitest'
import pkg from '~~/package.json'
import { getDynDnsConfig } from '~~/server/utils/dyndnsConfig'

function stubConfig(overrides: Record<string, unknown>) {
  vi.stubGlobal('useRuntimeConfig', () => ({
    ...overrides,
    public: { version: pkg.version },
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('getDynDnsConfig', () => {
  it('falls back to safe defaults when server runtimeConfig keys are absent', () => {
    stubConfig({})

    expect(getDynDnsConfig()).toStrictEqual({
      allowedZones: [],
      createMissingRecords: false,
      defaultTtl: 1,
      defaultProxied: false,
      zoneCacheTtl: 300,
      recordCacheTtl: 60,
      cfTimeoutMs: 10_000,
      cfMaxRetries: 2,
      docsEnabled: true,
    })
  })

  it('parses comma-separated and array allowedZones, booleans, and integers from strings', () => {
    stubConfig({
      allowedZones: ' Example.COM., sub.example.org , ',
      createMissingRecords: 'true',
      defaultTtl: '300',
      defaultProxied: 'false',
      zoneCacheTtl: '0',
      recordCacheTtl: '120',
      cfTimeoutMs: '5000',
      cfMaxRetries: '4',
      docsEnabled: '0',
    })

    expect(getDynDnsConfig()).toStrictEqual({
      allowedZones: ['example.com', 'sub.example.org'],
      createMissingRecords: true,
      defaultTtl: 300,
      defaultProxied: false,
      zoneCacheTtl: 0,
      recordCacheTtl: 120,
      cfTimeoutMs: 5000,
      cfMaxRetries: 4,
      docsEnabled: false,
    })

    stubConfig({
      allowedZones: ['One.COM.', 123, ''],
      createMissingRecords: '1',
      defaultProxied: 'invalid',
    })
    expect(getDynDnsConfig().allowedZones).toStrictEqual(['one.com'])
    expect(getDynDnsConfig().createMissingRecords).toBe(true)
    expect(getDynDnsConfig().defaultProxied).toBe(false)

    stubConfig({ allowedZones: 42, docsEnabled: 'false' })
    expect(getDynDnsConfig().allowedZones).toStrictEqual([])
    expect(getDynDnsConfig().docsEnabled).toBe(false)
  })

  it('rejects invalid TTL, cache TTL, timeout, and retry bounds', () => {
    stubConfig({ defaultTtl: 30 })
    expect(() => getDynDnsConfig()).toThrow('defaultTtl')

    stubConfig({ defaultTtl: 86_401 })
    expect(() => getDynDnsConfig()).toThrow('defaultTtl')

    stubConfig({ zoneCacheTtl: -1 })
    expect(() => getDynDnsConfig()).toThrow('zoneCacheTtl')

    stubConfig({ recordCacheTtl: -1 })
    expect(() => getDynDnsConfig()).toThrow('recordCacheTtl')

    stubConfig({ cfTimeoutMs: 0 })
    expect(() => getDynDnsConfig()).toThrow('cfTimeoutMs')

    stubConfig({ cfMaxRetries: -1 })
    expect(() => getDynDnsConfig()).toThrow('cfMaxRetries')
  })
})
