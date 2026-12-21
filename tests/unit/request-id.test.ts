import { describe, expect, it } from 'vitest'
import requestIdMiddleware from '~~/server/middleware/requestId'
import { createH3Event } from '../helpers/h3'

describe('requestId middleware', () => {
  it('echoes an incoming X-Request-ID header', () => {
    const { event, req, res } = createH3Event('/api/health-check')
    req.headers['x-request-id'] = 'client-req-123'

    requestIdMiddleware(event)

    expect(event.context.requestId).toBe('client-req-123')
    expect(res.getHeader('X-Request-ID')).toBe('client-req-123')
  })

  it('falls back to CF-Ray when X-Request-ID is absent', () => {
    const { event, req, res } = createH3Event('/api/health-check')
    req.headers['cf-ray'] = 'abc123-FRA'

    requestIdMiddleware(event)

    expect(event.context.requestId).toBe('abc123-FRA')
    expect(res.getHeader('X-Request-ID')).toBe('abc123-FRA')
  })

  it('generates a UUID when neither header is present', () => {
    const { event, res } = createH3Event('/api/health-check')

    requestIdMiddleware(event)

    expect(event.context.requestId).toMatch(/^[0-9a-f-]{36}$/i)
    expect(res.getHeader('X-Request-ID')).toBe(event.context.requestId)
  })
})
