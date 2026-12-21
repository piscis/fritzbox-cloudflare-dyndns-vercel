import type { H3Event } from 'h3'

export interface WorkersKvNamespace {
  get: (key: string) => Promise<string | null>
  put: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>
  delete: (key: string) => Promise<void>
}

export interface WorkersRateLimiter {
  limit: (options: { key: string }) => Promise<{ success: boolean }>
}

export interface WorkersAnalyticsEngineDataset {
  writeDataPoint: (point: {
    blobs?: string[]
    doubles?: number[]
    indexes?: string[]
  }) => void
}

export interface CloudflareWorkerEnv {
  DYNDNS_CACHE?: WorkersKvNamespace
  RATE_LIMITER?: WorkersRateLimiter
  ANALYTICS?: WorkersAnalyticsEngineDataset
}

export function getCloudflareEnv(event: H3Event | undefined): CloudflareWorkerEnv {
  const context = event?.context as { cloudflare?: { env?: CloudflareWorkerEnv } } | undefined
  return context?.cloudflare?.env ?? {}
}
