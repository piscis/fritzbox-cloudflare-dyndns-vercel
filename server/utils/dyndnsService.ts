import type { CloudflareService, RecordAction, RecordResult } from '~~/server/utils/cloudflareClient'
import type { DynDnsConfig } from '~~/server/utils/dyndnsConfig'
import type { RecordType } from '~~/server/utils/dyndnsErrors'
import {
  AuthenticationError,
  AuthorizationError,
  DynDnsError,
  RateLimitedError,
  RecordNotFoundError,
  ZoneNotAllowedError,
  ZoneNotFoundError,
} from '~~/server/utils/dyndnsErrors'
import { normalizeZone } from '~~/server/utils/normalizeRecords'
import { aaaaRecordNotFound, aRecordNotFound, zoneNotAllowed } from '~~/shared/dyndnsMessages'

const MAX_CONCURRENCY = 5

export interface PerformUpdateInput {
  zone: string
  fqdns: string[]
  ipv4?: string
  ipv6?: string
  ipv6Overrides?: Map<string, string>
}

export interface PerformUpdateResult {
  httpStatus: 200 | 207
  status: 'success' | 'partial'
  message: string
  results: RecordResult[]
  families: RecordType[]
  actions: RecordAction[]
}

export interface PerformDynDns2Input {
  hostnames: string[]
  myip?: string
  myipv6?: string
}

export interface PerformDynDns2Result {
  lines: string[]
  zones: string[]
  fqdns: string[]
  families: RecordType[]
  actions: RecordAction[]
  status: 'success' | 'partial'
}

interface FqdnTask {
  fqdn: string
  items: Array<{ type: RecordType, content: string }>
}

function buildTasks(input: PerformUpdateInput): FqdnTask[] {
  const tasks: FqdnTask[] = []
  for (const fqdn of input.fqdns) {
    const items: Array<{ type: RecordType, content: string }> = []
    if (input.ipv4) {
      items.push({ type: 'A', content: input.ipv4 })
    }
    const ipv6 = input.ipv6Overrides?.get(fqdn) ?? input.ipv6
    if (ipv6) {
      items.push({ type: 'AAAA', content: ipv6 })
    }
    if (items.length > 0) {
      tasks.push({ fqdn, items })
    }
  }
  return tasks
}

function missingRecordError(fqdn: string, type: RecordType): RecordNotFoundError {
  return new RecordNotFoundError(
    type === 'A'
      ? aRecordNotFound(fqdn)
      : aaaaRecordNotFound(fqdn),
  )
}

async function runSingleRecord(
  task: FqdnTask,
  zoneId: string,
  config: DynDnsConfig,
  cfService: CloudflareService,
): Promise<RecordResult[]> {
  const types = task.items.map(item => item.type)
  const existing = await cfService.getRecordsForFqdn(zoneId, task.fqdn, types)

  if (!config.createMissingRecords) {
    for (const item of task.items) {
      if (existing[item.type] === null) {
        throw missingRecordError(task.fqdn, item.type)
      }
    }
  }

  const results: RecordResult[] = []
  for (const item of task.items) {
    results.push(
      await cfService.upsertRecord(zoneId, task.fqdn, item.type, item.content, existing[item.type]),
    )
  }
  return results
}

async function runMultipleRecords(
  tasks: FqdnTask[],
  zoneId: string,
  cfService: CloudflareService,
): Promise<RecordResult[]> {
  const grouped: RecordResult[][] = Array.from({ length: tasks.length }, () => [])
  let nextIndex = 0

  async function worker() {
    while (nextIndex < tasks.length) {
      const index = nextIndex
      nextIndex += 1
      const task = tasks[index]!
      const types = task.items.map(item => item.type)
      let existing: Awaited<ReturnType<CloudflareService['getRecordsForFqdn']>>

      try {
        existing = await cfService.getRecordsForFqdn(zoneId, task.fqdn, types)
      }
      catch (error) {
        if (error instanceof DynDnsError) {
          grouped[index] = task.items.map(item => ({
            fqdn: task.fqdn,
            type: item.type,
            content: item.content,
            action: 'error',
            message: error.message,
          }))
          continue
        }
        throw error
      }

      const taskResults: RecordResult[] = []
      for (const item of task.items) {
        try {
          taskResults.push(
            await cfService.upsertRecord(zoneId, task.fqdn, item.type, item.content, existing[item.type]),
          )
        }
        catch (error) {
          if (error instanceof DynDnsError) {
            taskResults.push({
              fqdn: task.fqdn,
              type: item.type,
              content: item.content,
              action: 'error',
              message: error.message,
            })
            continue
          }
          throw error
        }
      }
      grouped[index] = taskResults
    }
  }

  const workerCount = Math.min(MAX_CONCURRENCY, tasks.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  return grouped.flat()
}

export async function performUpdate(
  input: PerformUpdateInput,
  config: DynDnsConfig,
  cfService: CloudflareService,
): Promise<PerformUpdateResult> {
  const zone = normalizeZone(input.zone)

  if (config.allowedZones.length > 0 && !config.allowedZones.includes(zone)) {
    throw new ZoneNotAllowedError(zoneNotAllowed(zone))
  }

  const tasks = buildTasks(input)
  const families = [
    ...new Set(tasks.flatMap(task => task.items.map(item => item.type))),
  ].sort()
  const zoneId = await cfService.getZoneId(zone)

  const results = input.fqdns.length === 1
    ? await runSingleRecord(tasks[0]!, zoneId, config, cfService)
    : await runMultipleRecords(tasks, zoneId, cfService)

  const hasError = results.some(result => result.action === 'error')
  return {
    httpStatus: hasError ? 207 : 200,
    status: hasError ? 'partial' : 'success',
    message: 'Update successful.',
    results,
    families,
    actions: results.map(result => result.action),
  }
}

function mapDynDns2ErrorCode(error: DynDnsError): string {
  if (error instanceof AuthenticationError) {
    return 'badauth'
  }
  if (error instanceof AuthorizationError || error instanceof ZoneNotAllowedError) {
    return '!yours'
  }
  if (error instanceof RateLimitedError) {
    return 'abuse'
  }
  if (error instanceof ZoneNotFoundError || error instanceof RecordNotFoundError) {
    return 'nohost'
  }
  return '911'
}

export async function performDynDns2Update(
  input: PerformDynDns2Input,
  config: DynDnsConfig,
  cfService: CloudflareService,
): Promise<PerformDynDns2Result> {
  const lines: string[] = []
  const zoneSet = new Set<string>()
  const fqdns: string[] = []
  const familySet = new Set<RecordType>()
  const actions: RecordAction[] = []
  let hasError = false

  const items: Array<{ type: RecordType, content: string }> = []
  if (input.myip) {
    items.push({ type: 'A', content: input.myip })
    familySet.add('A')
  }
  if (input.myipv6) {
    items.push({ type: 'AAAA', content: input.myipv6 })
    familySet.add('AAAA')
  }

  for (const rawHost of input.hostnames) {
    const hostname = normalizeZone(rawHost)
    if (!hostname) {
      continue
    }
    fqdns.push(hostname)

    if (items.length === 0) {
      lines.push('nohost')
      actions.push('error')
      hasError = true
      continue
    }

    try {
      const match = await cfService.findZoneForHostname(hostname)
      if (!match) {
        lines.push('nohost')
        actions.push('error')
        hasError = true
        continue
      }

      zoneSet.add(match.zoneName)
      if (config.allowedZones.length > 0 && !config.allowedZones.includes(match.zoneName)) {
        lines.push('!yours')
        actions.push('error')
        hasError = true
        continue
      }

      const types = items.map(item => item.type)
      const existing = await cfService.getRecordsForFqdn(match.zoneId, hostname, types)

      if (!config.createMissingRecords && items.some(item => existing[item.type] === null)) {
        lines.push('nohost')
        actions.push('error')
        hasError = true
        continue
      }

      const hostResults: RecordResult[] = []
      for (const item of items) {
        hostResults.push(
          await cfService.upsertRecord(match.zoneId, hostname, item.type, item.content, existing[item.type]),
        )
      }

      for (const result of hostResults) {
        actions.push(result.action)
      }

      const lastContent = hostResults.at(-1)!.content
      const changed = hostResults.some(result => result.action === 'updated' || result.action === 'created')
      lines.push(`${changed ? 'good' : 'nochg'} ${lastContent}`)
    }
    catch (error) {
      if (error instanceof DynDnsError) {
        lines.push(mapDynDns2ErrorCode(error))
        actions.push('error')
        hasError = true
        continue
      }
      throw error
    }
  }

  return {
    lines,
    zones: [...zoneSet],
    fqdns,
    families: [...familySet].sort(),
    actions,
    status: hasError ? 'partial' : 'success',
  }
}
