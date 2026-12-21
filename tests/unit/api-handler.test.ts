import { describe, expect, it, vi } from 'vitest'
import pkg from '~~/package.json'
import apiHandler from '~~/server/routes/api/[...]'
import { MISSING_IP_MESSAGE } from '~~/shared/dyndnsMessages'
import { createH3Event } from '../helpers/h3'

const cf = vi.hoisted(() => ({
  ctor: vi.fn(),
}))

vi.mock('cloudflare', () => ({
  default: class Cloudflare {
    zones = {
      list: vi.fn(),
    }

    dns = {
      records: {
        list: vi.fn(),
        update: vi.fn(),
      },
    }

    constructor(opts: { apiToken: string }) {
      cf.ctor(opts)
    }
  },
}))

async function hit(path: string, method = 'GET') {
  const { event, res } = createH3Event(path, method)
  ;(event as unknown as { web: unknown }).web = {
    request: new Request(`http://localhost:3000${path}`, { method }),
  }

  const out = await apiHandler(event)
  return { out, res }
}

describe('api catch-all handler', () => {
  it('returns a plain 404 for an unmatched route', async () => {
    const { out, res } = await hit('/api/definitely-not-a-route')

    expect(out).toBe('Not Found')
    expect(res.statusCode).toBe(404)
  })

  it('serves the health check as JSON', async () => {
    const { out } = await hit('/api/health-check')

    expect(out).toBeInstanceOf(Response)

    const json = await (out as Response).json()
    expect(json.state).toBe('ok')
    expect(typeof json.timestamp).toBe('number')
  })

  it('threads the Nitro context so the no-cache middleware runs', async () => {
    const { res } = await hit('/api/health-check')

    expect(res.getHeader('Cache-Control')).toBe('no-store, no-cache, must-revalidate, max-age=0')
    expect(res.getHeader('Pragma')).toBe('no-cache')
    expect(res.getHeader('Expires')).toBe('0')
  })

  it('rejects a non-GET method on a GET-only route', async () => {
    const { out } = await hit('/api/health-check', 'POST')

    expect(out).toBe('Not Found')
  })

  it('publishes an OpenAPI spec covering both procedures', async () => {
    const { out } = await hit('/api/spec.json')
    const spec = await (out as Response).json()

    expect(spec.openapi).toMatch(/^3\./)
    expect(spec.info.title).toBe('Fritzbox Cloudflare DynDNS')
    expect(spec.info.version).toBe(pkg.version)
    expect(spec.paths['/fritz-dyndns']).toBeDefined()
    expect(spec.paths['/health-check']).toBeDefined()
  })

  it('documents the DynDNS query parameters and error statuses', async () => {
    const { out } = await hit('/api/spec.json')
    const spec = await (out as Response).json()
    const op = spec.paths['/fritz-dyndns'].get

    expect(op.parameters.map((p: { name: string }) => p.name).sort())
      .toStrictEqual([
        'authorization',
        'ipv4',
        'ipv6',
        'ipv6prefix',
        'ipv6suffix',
        'record',
        'token',
        'zone',
      ])
    expect(op.responses['207']).toBeDefined()
    expect(op.responses['401']).toBeDefined()
    expect(op.responses['403']).toBeDefined()
    expect(op.responses['404']).toBeDefined()
    expect(op.responses['429']).toBeDefined()
    expect(op.responses['503']).toBeDefined()
    expect(op.responses['504']).toBeDefined()
  })

  it('serves the API reference UI at /api', async () => {
    const { out } = await hit('/api')

    expect((out as Response).status).toBe(200)
    expect((out as Response).headers.get('content-type')).toContain('text/html')
  })

  it('hides /api, /api/, and /api/spec.json when docsEnabled is false', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({
      docsEnabled: false,
      public: { version: pkg.version },
    }))
    try {
      for (const path of ['/api', '/api/', '/api/spec.json']) {
        const { out, res } = await hit(path)
        expect(out).toBe('Not Found')
        expect(res.statusCode).toBe(404)
      }
    }
    finally {
      vi.unstubAllGlobals()
      vi.stubGlobal('useRuntimeConfig', () => ({
        allowedZones: '',
        createMissingRecords: false,
        defaultTtl: 1,
        defaultProxied: false,
        zoneCacheTtl: 300,
        recordCacheTtl: 60,
        cfTimeoutMs: 10_000,
        cfMaxRetries: 2,
        docsEnabled: true,
        public: { version: pkg.version },
      }))
    }
  })

  it('rejects a DynDNS call with no address without touching Cloudflare', async () => {
    const { out } = await hit('/api/fritz-dyndns?token=t&zone=example.com&record=fritz.example.com')

    expect((out as Response).status).toBe(400)
    expect(JSON.stringify(await (out as Response).json()))
      .toContain(MISSING_IP_MESSAGE)
    expect(cf.ctor).not.toHaveBeenCalled()
  })

  it('re-exports the same handler from index.ts so bare /api matches', async () => {
    const indexHandler = (await import('~~/server/routes/api/index')).default

    expect(indexHandler).toBe(apiHandler)
  })
})
