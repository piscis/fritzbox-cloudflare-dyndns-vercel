import { describe, expect, it, vi } from 'vitest'
import { router } from '~~/server/router'
import useLogger, { logUpdateSummary } from '~~/server/utils/useLogger'

describe('router', () => {
  it('exposes exactly the two API procedures', () => {
    expect(Object.keys(router)).toStrictEqual(['api'])
    expect(Object.keys(router.api).sort()).toStrictEqual(['fritzDynDnsRoute', 'healthCheck'])
  })

  it('declares the documented routes', () => {
    const dyndns = (router.api.fritzDynDnsRoute as never as { '~orpc': { route: Record<string, unknown> } })['~orpc'].route
    const health = (router.api.healthCheck as never as { '~orpc': { route: Record<string, unknown> } })['~orpc'].route

    expect(dyndns.path).toBe('/fritz-dyndns')
    expect(dyndns.method).toBe('GET')
    expect(health.path).toBe('/health-check')
    expect(health.method).toBe('GET')
  })

  it('maps its error codes to the documented statuses', () => {
    const errorMap = (router.api.fritzDynDnsRoute as never as {
      '~orpc': { errorMap: Record<string, { status: number }> }
    })['~orpc'].errorMap

    expect(errorMap.BAD_REQUEST?.status).toBe(400)
    expect(errorMap.UNAUTHORIZED?.status).toBe(401)
    expect(errorMap.FORBIDDEN?.status).toBe(403)
    expect(errorMap.NOT_FOUND?.status).toBe(404)
    expect(errorMap.TOO_MANY_REQUESTS?.status).toBe(429)
    expect(errorMap.INTERNAL_SERVER_ERROR?.status).toBe(503)
    expect(errorMap.GATEWAY_TIMEOUT?.status).toBe(504)
  })
})

describe('useLogger', () => {
  it('returns a logger with the console methods', () => {
    const { logger } = useLogger()

    expect(typeof logger.error).toBe('function')
    expect(typeof logger.info).toBe('function')
  })

  it('creates a fresh instance per call', () => {
    expect(useLogger().logger).not.toBe(useLogger().logger)
  })

  it('serializes a structured JSON summary line via logUpdateSummary', () => {
    const info = vi.fn()
    const summary = {
      requestId: 'req-42',
      endpoint: 'fritz-dyndns' as const,
      zone: 'example.com',
      fqdns: ['home.example.com'],
      families: ['A'],
      actions: ['updated'],
      status: 'success',
      httpStatus: 200,
      durationMs: 12,
    }

    logUpdateSummary({ info }, summary)

    expect(info).toHaveBeenCalledOnce()
    expect(JSON.parse(info.mock.calls[0]?.[0] as string)).toStrictEqual({
      event: 'dyndns_update_processed',
      ...summary,
    })
  })
})
