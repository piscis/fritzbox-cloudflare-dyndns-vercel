import type { CloudflareWorkerEnv } from '~~/server/utils/cloudflareEnv'

export interface AnalyticsPoint {
  endpoint: 'fritz-dyndns' | 'nic-update'
  zone: string
  status: string
  httpStatus: number
  durationMs: number
}

export function recordAnalyticsPoint(
  env: CloudflareWorkerEnv,
  point: AnalyticsPoint,
): void {
  if (!env.ANALYTICS) {
    return
  }
  try {
    env.ANALYTICS.writeDataPoint({
      blobs: [point.endpoint, point.zone, point.status],
      doubles: [point.httpStatus, point.durationMs],
      indexes: [point.endpoint],
    })
  }
  catch {
    return undefined
  }
}
