import type { ConsolaInstance } from 'consola'
import { createConsola } from 'consola'

export interface UpdateLogSummary {
  requestId?: string
  endpoint: 'fritz-dyndns' | 'nic-update'
  zone: string
  fqdns: string[]
  families: string[]
  actions: string[]
  status: string
  httpStatus: number
  durationMs: number
}

export function logUpdateSummary(
  logger: Pick<ConsolaInstance, 'info'>,
  summary: UpdateLogSummary,
): void {
  logger.info(JSON.stringify({
    event: 'dyndns_update_processed',
    ...summary,
  }))
}

export default function () {
  return {
    logger: createConsola(),
  }
}
