import type { H3Event } from 'h3'
import { ORPCError, os } from '@orpc/server'
import { z } from 'zod'
import noCacheHeaders from '~~/server/router/middlewares/noCacheHeaders'
import { recordAnalyticsPoint } from '~~/server/utils/analytics'
import { createCloudflareService } from '~~/server/utils/cloudflareClient'
import { getCloudflareEnv } from '~~/server/utils/cloudflareEnv'
import { createDynDnsCache } from '~~/server/utils/dyndnsCache'
import { getDynDnsConfig } from '~~/server/utils/dyndnsConfig'
import { performUpdate } from '~~/server/utils/dyndnsService'
import {
  combineIpv6PrefixAndSuffix,
  isValidIpv4,
  isValidIpv6,
  parseIpv6Prefix,
  parseIpv6SuffixEntries,
} from '~~/server/utils/ipv6'
import { normalizeRecordToFqdn, normalizeZone, parseRecordList } from '~~/server/utils/normalizeRecords'
import { checkRateLimit } from '~~/server/utils/rateLimiter'
import redactToken from '~~/server/utils/redactToken'
import { resolveClientIp, resolveToken } from '~~/server/utils/resolveToken'
import useLogger, { logUpdateSummary } from '~~/server/utils/useLogger'
import {
  INVALID_IPV4_MESSAGE,
  INVALID_IPV6_MESSAGE,
  INVALID_IPV6_PREFIX_MESSAGE,
  INVALID_IPV6_SUFFIX_MESSAGE,
  MISSING_IP_MESSAGE,
  MISSING_IPV6_PREFIX_MESSAGE,
  MISSING_IPV6_SUFFIX_MESSAGE,
  MISSING_TOKEN_MESSAGE,
  RATE_LIMIT_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
  suffixRecordNotListed,
} from '~~/shared/dyndnsMessages'

const recordResultSchema = z.object({
  fqdn: z.string().describe('Fully-qualified domain name.'),
  type: z.enum(['A', 'AAAA']).describe('DNS record type.'),
  content: z.string().describe('Target IP address.'),
  action: z.enum([
    'updated',
    'unchanged',
    'created',
    'error',
  ]).describe('Outcome for this record.'),
  message: z.string().optional().describe('Error detail when action is error.'),
})

const responseBodySchema = z.object({
  status: z.enum(['success', 'partial']).describe('Overall update status.'),
  message: z.string().describe('Human-readable summary.'),
  results: z.array(recordResultSchema).describe('Per-record update results.'),
})

const stringOrArraySchema = z.union([
  z.string().min(1),
  z.array(z.string().min(1)).min(1),
])

function trimOptional(value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  return trimmed || undefined
}

const querySchema = z.object({
  token: z.string().optional().describe('Cloudflare API token. Optional when supplied via Authorization header.'),
  zone: z.string().min(1).describe('Cloudflare zone name, e.g. example.com.'),
  record: stringOrArraySchema.describe('Record label(s) or FQDN(s), comma-separated or repeated. Use @ or the zone name for the apex.'),
  ipv4: z.string().optional().describe('IPv4 address for A records.'),
  ipv6: z.string().optional().describe('IPv6 address for AAAA records without an ipv6suffix override.'),
  ipv6prefix: z.string().optional().describe('Delegated LAN IPv6 prefix (e.g. 2001:db8:1:2::/64) combined with ipv6suffix.'),
  ipv6suffix: stringOrArraySchema.optional().describe('Per-record IPv6 interface ID override as <record>:<interface-id>, comma-separated or repeated.'),
}).superRefine((data, ctx) => {
  const zone = normalizeZone(data.zone)
  if (!zone) {
    ctx.addIssue({
      code: 'custom',
      path: ['zone'],
      message: 'Missing zone URL parameter.',
    })
  }

  const fqdns = zone
    ? parseRecordList(data.record, zone)
    : []
  if (zone && fqdns.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['record'],
      message: 'Missing record URL parameter.',
    })
  }

  const ipv4 = trimOptional(data.ipv4)
  if (ipv4 && !isValidIpv4(ipv4)) {
    ctx.addIssue({
      code: 'custom',
      path: ['ipv4'],
      message: INVALID_IPV4_MESSAGE,
    })
  }

  const ipv6 = trimOptional(data.ipv6)
  if (ipv6 && !isValidIpv6(ipv6)) {
    ctx.addIssue({
      code: 'custom',
      path: ['ipv6'],
      message: INVALID_IPV6_MESSAGE,
    })
  }

  const rawPrefix = trimOptional(data.ipv6prefix)
  let suffixEntries: ReturnType<typeof parseIpv6SuffixEntries> = []
  let suffixParseFailed = false

  if (data.ipv6suffix !== undefined) {
    try {
      suffixEntries = parseIpv6SuffixEntries(data.ipv6suffix)
    }
    catch {
      suffixParseFailed = true
      ctx.addIssue({
        code: 'custom',
        path: ['ipv6suffix'],
        message: INVALID_IPV6_SUFFIX_MESSAGE,
      })
    }
  }

  if (!suffixParseFailed && suffixEntries.length > 0 && !rawPrefix) {
    ctx.addIssue({
      code: 'custom',
      path: ['ipv6prefix'],
      message: MISSING_IPV6_PREFIX_MESSAGE,
    })
  }

  if (rawPrefix && !suffixParseFailed && suffixEntries.length === 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['ipv6suffix'],
      message: MISSING_IPV6_SUFFIX_MESSAGE,
    })
  }

  if (rawPrefix) {
    let parsedPrefix: ReturnType<typeof parseIpv6Prefix> | undefined
    try {
      parsedPrefix = parseIpv6Prefix(rawPrefix)
    }
    catch {
      ctx.addIssue({
        code: 'custom',
        path: ['ipv6prefix'],
        message: INVALID_IPV6_PREFIX_MESSAGE,
      })
    }

    if (parsedPrefix && !suffixParseFailed && suffixEntries.length > 0) {
      const seen = new Set<string>()
      const recordSet = new Set(fqdns)
      for (const entry of suffixEntries) {
        const fqdn = normalizeRecordToFqdn(entry.rawLabel, zone)
        if (seen.has(fqdn)) {
          ctx.addIssue({
            code: 'custom',
            path: ['ipv6suffix'],
            message: INVALID_IPV6_SUFFIX_MESSAGE,
          })
          continue
        }
        seen.add(fqdn)

        try {
          combineIpv6PrefixAndSuffix(parsedPrefix, entry.iid)
        }
        catch {
          ctx.addIssue({
            code: 'custom',
            path: ['ipv6suffix'],
            message: INVALID_IPV6_SUFFIX_MESSAGE,
          })
          continue
        }

        if (fqdns.length > 0 && !recordSet.has(fqdn)) {
          ctx.addIssue({
            code: 'custom',
            path: ['ipv6suffix'],
            message: suffixRecordNotListed(fqdn),
          })
        }
      }
    }
  }

  if (!ipv4 && !ipv6 && suffixEntries.length === 0 && !rawPrefix) {
    ctx.addIssue({
      code: 'custom',
      path: [],
      message: MISSING_IP_MESSAGE,
    })
  }
})

const headersSchema = z.object({
  authorization: z.string().optional().describe('Optional Authorization header using Bearer or HTTP Basic (token as password).'),
}).optional()

export const fritzDynDnsRoute = os
  .$context<{ nitroContext: H3Event }>()
  .use(noCacheHeaders)
  .route({
    method: 'GET',
    path: '/fritz-dyndns',
    tags: ['DNS'],
    successStatus: 200,
    summary: 'Update Cloudflare DNS record',
    description: `
Updates existing (or optionally creates missing) **A** and **AAAA** records in a Cloudflare DNS zone.
Accepts a single record or multiple records (comma-separated or repeated), relative labels, \`@\` for the zone apex, or full FQDNs.
Supports optional per-record LAN host IPv6 updates via **ipv6prefix** and **ipv6suffix**.
Provide the Cloudflare API token via **?token=**, \`Authorization: Bearer <token>\`, or HTTP Basic password.
    `,
    inputStructure: 'detailed',
    outputStructure: 'detailed',
  })
  .input(z.object({
    query: querySchema,
    headers: headersSchema,
  }))
  .output(z.union([
    z.object({
      status: z.literal(200).describe('All requested records updated or already current'),
      body: responseBodySchema,
    }),
    z.object({
      status: z.literal(207).describe('Multi-record update partially succeeded'),
      body: responseBodySchema,
    }),
  ]))
  .errors({
    BAD_REQUEST: {
      status: 400,
      message: 'Bad Request',
    },
    UNAUTHORIZED: {
      status: 401,
      message: 'Unauthorized',
    },
    FORBIDDEN: {
      status: 403,
      message: 'Forbidden',
    },
    NOT_FOUND: {
      status: 404,
      message: 'Not Found',
    },
    TOO_MANY_REQUESTS: {
      status: 429,
      message: 'Too Many Requests',
    },
    INTERNAL_SERVER_ERROR: {
      status: 503,
      message: SERVICE_UNAVAILABLE_MESSAGE,
    },
    GATEWAY_TIMEOUT: {
      status: 504,
      message: 'Gateway Timeout',
    },
  })
  .handler(async ({ input: { query, headers }, context, errors }) => {
    const start = Date.now()
    const { logger } = useLogger()
    const env = getCloudflareEnv(context.nitroContext)
    const requestId = (context.nitroContext?.context as { requestId?: string } | undefined)?.requestId

    const rateLimit = await checkRateLimit(env, resolveClientIp(context.nitroContext))
    if (!rateLimit.allowed) {
      if (rateLimit.retryAfterSeconds !== undefined) {
        context.nitroContext.node.res.setHeader('Retry-After', String(rateLimit.retryAfterSeconds))
      }
      throw errors.TOO_MANY_REQUESTS({ message: RATE_LIMIT_MESSAGE })
    }

    const token = resolveToken(query.token, headers?.authorization)
    if (!token) {
      throw errors.BAD_REQUEST({ message: MISSING_TOKEN_MESSAGE })
    }

    const zone = normalizeZone(query.zone)
    const fqdns = parseRecordList(query.record, zone)
    const ipv4 = trimOptional(query.ipv4)
    const ipv6 = trimOptional(query.ipv6)
    const rawPrefix = trimOptional(query.ipv6prefix)
    const ipv6Overrides = new Map<string, string>()

    if (rawPrefix && query.ipv6suffix !== undefined) {
      const prefix = parseIpv6Prefix(rawPrefix)
      for (const entry of parseIpv6SuffixEntries(query.ipv6suffix)) {
        const fqdn = normalizeRecordToFqdn(entry.rawLabel, zone)
        ipv6Overrides.set(fqdn, combineIpv6PrefixAndSuffix(prefix, entry.iid))
      }
    }

    try {
      const config = getDynDnsConfig()
      const cache = createDynDnsCache(env.DYNDNS_CACHE, config)
      const cfService = createCloudflareService(token, config, cache)
      const result = await performUpdate(
        {
          zone,
          fqdns,
          ipv4,
          ipv6,
          ipv6Overrides,
        },
        config,
        cfService,
      )
      const durationMs = Date.now() - start

      logUpdateSummary(logger, {
        requestId,
        endpoint: 'fritz-dyndns',
        zone,
        fqdns,
        families: result.families,
        actions: result.actions,
        status: result.status,
        httpStatus: result.httpStatus,
        durationMs,
      })

      recordAnalyticsPoint(env, {
        endpoint: 'fritz-dyndns',
        zone,
        status: result.status,
        httpStatus: result.httpStatus,
        durationMs,
      })

      return {
        status: result.httpStatus,
        body: {
          status: result.status,
          message: result.message,
          results: result.results,
        },
      }
    }
    catch (error) {
      logger.error(redactToken(error, token))

      if (error instanceof ORPCError) {
        throw error
      }

      if (error && typeof error === 'object' && 'orpcCode' in error && 'message' in error) {
        const domainError = error as { orpcCode: keyof typeof errors, message: string, retryAfter?: number }
        if (domainError.retryAfter !== undefined) {
          context.nitroContext.node.res.setHeader('Retry-After', String(domainError.retryAfter))
        }
        const factory = errors[domainError.orpcCode]
        if (typeof factory === 'function') {
          throw factory({ message: domainError.message })
        }
      }

      throw errors.INTERNAL_SERVER_ERROR({
        message: SERVICE_UNAVAILABLE_MESSAGE,
      })
    }
  })
