import type { CloudflareWorkerEnv } from '~~/server/utils/cloudflareEnv'

export interface RateLimitCheckResult {
  allowed: boolean
  retryAfterSeconds?: number
}

const DEFAULT_RETRY_AFTER_SECONDS = 60

export async function checkRateLimit(
  env: CloudflareWorkerEnv,
  clientIp: string | undefined,
): Promise<RateLimitCheckResult> {
  if (!env.RATE_LIMITER) {
    return { allowed: true }
  }
  const key = clientIp || 'unknown'
  try {
    const outcome = await env.RATE_LIMITER.limit({ key })
    if (outcome.success) {
      return { allowed: true }
    }
    return {
      allowed: false,
      retryAfterSeconds: DEFAULT_RETRY_AFTER_SECONDS,
    }
  }
  catch {
    return { allowed: true }
  }
}
