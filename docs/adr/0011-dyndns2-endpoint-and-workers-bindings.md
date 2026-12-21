# `dyndns2` endpoint, response contract, and optional Workers bindings

This service ports the missing features of `L480/cloudflare-dyndns` for Cloudflare Workers
while keeping zero-config one-click deploys working without any required bindings.

## `GET /nic/update` lives outside `/api`

Standard `dyndns2` clients (`ddclient`, `inadyn`, and router presets) hardcode the
`/nic/update` path and require `text/plain` one-line status responses (`good <ip>`,
`nochg <ip>`, `badauth`, `nohost`, `!yours`, `notfqdn`, `abuse`, `911`). Mounting it inside
the oRPC catch-all at `/api` would move the path and wrap errors as JSON. So
`server/routes/nic/update.get.ts` is a thin Nitro handler that delegates to the shared
`server/utils/dyndnsService.ts`, reuses `resolveToken`, `redactToken`, `no-store` cache
headers, and optional Workers bindings.

## Optional Workers bindings fail open

`DYNDNS_CACHE` (KV), `RATE_LIMITER` (Workers Rate Limiting), and `ANALYTICS` (Analytics
Engine) are emitted into the generated Wrangler config only when `CF_KV_NAMESPACE_ID`,
`CF_RATE_LIMIT_NAMESPACE_ID`, or `CF_ANALYTICS_DATASET` are set at build time (following
ADR 0001). When a binding is absent or throws at runtime, each adapter degrades to a
no-op / allow-through so a single-click fork behaves identically to before and a transient
KV or limiter error does not block a legitimate IP update.

## KV cache keys hash tokens and clamp TTLs

Per-tenant caching must never store raw API tokens or leak one caller's zone/record IDs
to another. `server/utils/dyndnsCache.ts` prefixes every key with the first 16 hex chars
of `SHA-256(token)` via Web Crypto. Values are wrapped in `{ value }` so a cached miss
(`null`) is distinct from an absent cache entry, and `expirationTtl` is clamped to at
least 60 seconds because Cloudflare KV rejects shorter TTLs.

## `/api/fritz-dyndns` keeps `record` required and uses `status` + `results`

`record` remains required on `/api/fritz-dyndns` to avoid silently rewriting the zone
apex on a mistyped Update URL. It now accepts relative labels, `@`, full FQDNs, and
comma-separated or repeated values. The JSON response body uses `status` (`"success"` or
`"partial"`) with an additive `results` array describing every record action; multi-record
partial failures return `207 Multi-Status`, while single-record calls keep atomic
existence checks before writing. `/api/health-check` stays unchanged (`state: "ok"`).

## Cloudflare API filtering and strict IPv6 math

Zone lookups pass `name` and record lookups pass `name: { exact: fqdn }` to Cloudflare,
fetching both `A` and `AAAA` records for a hostname in one call instead of listing the
entire zone. IPv6 prefix/suffix combination (`ipv6prefix` + `ipv6suffix`) uses pure
`BigInt` arithmetic and RFC 5952 compression in `server/utils/ipv6.ts` so it runs cleanly
in Workers without external dependencies.
