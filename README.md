![Your FRITZ!Box dials this service whenever its IP changes, and it rewrites the Cloudflare A and AAAA records for one hostname in your zone.](./docs/images/docs-hero.png "FRITZ!Box · DynDNS · Cloudflare")

# Fritz!Box Cloudflare DynDNS Updater via Vercel / Cloudflare / etc. (Nuxt4 /VueJS / ORPC)

This is a DynDNS Service that can be used to update the IP address of a Fritz!Box to a Cloudflare DNS record. It supports updates of A- and AAAA-records. Every time your IP Address changes the service will be called by your Fritz!Box and the IP address will be updated.

✅ Key features:
1️⃣ Automatic Cloudflare DNS updates 🔄
2️⃣ Effortless One-Click deployment on Cloudflare or Vercel 🚀
3️⃣ Powered by Nuxt.js 🎨
4️⃣ Open-source for community collaboration 🌍
5️⃣ Supports both IPv4 and IPv6
6️⃣ Utilizes DNS A-Records and AAAA-Records instead of CNAME-Records (e.g., via Fritz.net)
7️⃣ Runs on the cloud in a serverless environment (vercel / cloudflare)

## Setup Service and configure Fritz!Box

Prefer a guided version with a URL builder? Follow the steps at [fritzdns.piscis.dev/setup](https://fritzdns.piscis.dev/setup).

### Create a Cloudflare API token

Create a [Cloudflare API token](https://dash.cloudflare.com/profile/api-tokens) with **read permissions** for the scope `Zone.Zone` and **edit permissions** for the scope `Zone.DNS`.

Under **Zone Resources → Include → Specific zone**, pick the one zone your FRITZ!Box lives in. Then a leaked token can't touch your other domains.

![Create a Cloudflare custom token](./public/setup/cloudflare-token.png "Create a Cloudflare custom token")

### Create A- and AAAA-records for your domain in Cloudflare

Create an A- and AAAA-record for your domain in Cloudflare. The A-record should point to your IPv4 address and the AAAA-record should point to your IPv6 address.

Set the TTL of each Record to 1 minute. The Service will only update existing records. It will not delete or create new records, to avoid polluting your DNS zone in case of a configuration error.

#### A-Record example

The A-Record will be used to update your FRITZ!Box IPv4 address in Cloudflare DNS. To create this record use a random IP Address for example `192.0.2.1` and make sure the proxy is disabled and the TTL is set to 1 minute. After the configuration of your FRITZ!Box is done the record should be updated with your current IPv4 address.

![Example for an A-Record configured on Cloudflare](./public/setup/a-record.png "Example for an A-Record configured on Cloudflare")

#### AAAA-Record example

The AAAA-Record will be used to update your FRITZ!Box IPv6 address in Cloudflare DNS. To create this record use a random IP Address for example `2001:0db8:85a3:0000:0000:8a2e:0370:7334` and make sure the proxy is disabled and the TTL is set to 1 minute. After the configuration of your FRITZ!Box is done the record should be updated with your current IPv6 address.

![Example for an AAAA-Record configured on Cloudflare](./public/setup/aaaa-record.png "Example for an AAAA-Record configured on Cloudflare")

----

### Use the service

#### :rocket: Option 1: Self-host on Cloudflare

Deploy this project to your own Cloudflare account and use it as a service for your FRITZ!Box.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/piscis/fritzbox-cloudflare-dyndns-vercel)

Cloudflare clones this repository into your GitHub account, lets you pick a Worker name,
then builds and deploys it. Nothing to configure: the service holds no secrets, and the
build detects Cloudflare on its own.

You end up with a Worker on `https://<worker-name>.<your-subdomain>.workers.dev`, so the
Update URL for your FRITZ!Box is:

```
https://<worker-name>.<your-subdomain>.workers.dev/api/fritz-dyndns/?token=<pass>&record=home.example.com&zone=example.com&ipv4=<ipaddr>&ipv6=<ip6addr>
```

To serve it from your own domain instead, set `CF_ROUTE_PATTERN` (see
[Environment variables](#environment-variables)) and redeploy — the workers.dev
subdomain is switched off automatically once a custom domain is configured.

> **If the build fails while installing dependencies**, Workers Builds picked its default
> pnpm rather than the version this repo pins. Set `PNPM_VERSION` to the version in the
> `packageManager` field of [`package.json`](./package.json) under **Worker → Settings →
> Build → Variables** and retry. The Node version needs no help — the builder reads
> [`.nvmrc`](./.nvmrc).

<details>
<summary>Manual deploy (advanced)</summary>

Use this if you would rather deploy from your machine than through Workers Builds. Adjust
the environment variables in the `.env` file to match your Cloudflare account and routing
patterns.

```bash
cp .env.example .env

# Nuxt loads .env natively for `nuxt build`, so no extra tooling is needed.
NITRO_PRESET=cloudflare_module pnpm exec nuxt build

# wrangler does NOT read .env, so export the values for the deploy step.
set -a && . ./.env && set +a
pnpm exec wrangler --cwd .output deploy
```

> The `pnpm build:cf` and `pnpm deploy:cf` shortcuts are for maintainers — they pull
> configuration from Phase (see [Secrets](#secrets-maintainers)) and will not work
> without access to that org. The commands above are the equivalent for a fork.

If necessary make some adjustments to `nuxt.config.ts` to match your Cloudflare account and routing patterns. (see the nitro preset config in the [nuxt.config.ts](./nuxt.config.ts) file)

</details>

#### :rocket: Option 2: Self-host on Vercel

Deploy this project to your Vercel account and use it as a service for your FRITZ!Box.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fpiscis%2Ffritzbox-cloudflare-dyndns-vercel&project-name=fritzbox-cloudflare-dyndns-vercel&repository-name=fritzbox-cloudflare-dyndns-vercel)

#### :cloud: Option 3: Use my ~~Vercel~~ Cloudflare cloud service for free

If you don't want to host "FRITZ!Box Cloudflare DynDNS" yourself, feel free to use my cloud service. Just use this Update URL in your FRITZ!Box:
This service is provided for free and without any warranty. Since this service is provided for free, I can't guarantee that it will always be available. If you need a more reliable service, please consider self-hosting.

**Please note** that this option is not secure due to the fact that the API token is visible in the URL. Although cloudflare REDACTS the API token in the logs it is still possible to get your API token by inspecting the network traffic. If you need a more secure option, please consider self-hosting.

```
https://fritzdns.piscis.dev/api/fritz-dyndns/?token=<pass>&record=home.example.com&zone=example.com&ipv4=<ipaddr>&ipv6=<ip6addr>
```

### Configure your FRITZ!Box DynDNS Settings

![Configure DynDNS settings](./public/setup/fritzbox-dyndns.png "Configure DynDNS settings in your FRITZ!Box Admin interface")

| FRITZ!Box Setting | Value                                                                                                                              | Description                                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Update URL        | `https://fritzdns.piscis.dev/api/fritz-dyndns/?token=<pass>&record=home.example.com&zone=example.com&ipv4=<ipaddr>&ipv6=<ip6addr>` | Replace the URL parameter `record` and `zone` with your domain name. If required you can omit either the `ipv4` or `ipv6` URL parameter. |
| Domain Name       | home.example.com                                                                                                                   | The FQDN from the URL parameter `record` and `zone`.                                                                                     |
| Username          | fritz                                                                                                                              | You can choose whatever value you want.                                                                                                  |
| Password          | ●●●●●●                                                                                                                             | The Cloudflare API token you’ve created earlier.                                                                                         |

Please note, if you self-host your service URL will be different — replace the host and keep
the rest of the URL as-is. A Cloudflare deployment made with the button above answers on
`https://<worker-name>.<your-subdomain>.workers.dev/api/fritz-dyndns/?token=...`, and a Vercel
deployment on `https://some-random-name.vercel.app/api/fritz-dyndns/?token=...`.

### API reference

The service publishes an interactive OpenAPI reference. Open
`http://localhost:3000/api/` locally, or visit
[fritzdns.piscis.dev/api](https://fritzdns.piscis.dev/api/). The raw spec is at
`/api/spec.json`. Set `NUXT_DOCS_ENABLED=false` to disable both paths.

A health endpoint is available at `/api/health-check`.

#### `GET /api/fritz-dyndns`

- **`token`**: Cloudflare API token (optional if passed as `Authorization: Bearer <token>` or HTTP Basic password).
- **`zone`**: Zone name, e.g. `example.com` (case-insensitive, trailing dot stripped).
- **`record`**: Required. Relative label (`home`), `@` or the zone name (apex), full FQDN (`home.example.com`), comma-separated list (`home,nas`), or repeated parameter.
- **`ipv4` / `ipv6`**: Valid IPv4 / IPv6 literals (empty strings are treated as omitted).
- **`ipv6prefix` + `ipv6suffix`**: Combine a FRITZ!Box delegated prefix (`<ip6lanprefix>`) with per-record interface IDs (`nas:9e6b:ff:fe50:179a`) to update AAAA records for LAN hosts behind the box. Both parameters must be supplied together, and every host named in `ipv6suffix` must also appear in `record`.
- **Response**: `{ "status": "success" | "partial", "message": "Update successful.", "results": [{ "fqdn", "type", "content", "action": "updated" | "unchanged" | "created" | "error", "message"? }] }`. Multi-record partial failures return `207 Multi-Status`.
- **Errors**: `400` validation error, `401` invalid token, `403` forbidden or disallowed zone, `404` missing zone/record, `429` rate limit (with `Retry-After`), `503` upstream error, `504` upstream timeout.

#### `GET /nic/update` (`dyndns2`)

Compatible with `ddclient`, `inadyn`, and standard `dyndns2` clients. Authenticate with HTTP Basic (token as password) or `Authorization: Bearer <token>`.

- **`hostname`**: Required. One or more FQDNs (comma-separated or repeated). The zone is matched automatically by longest suffix among zones visible to the token.
- **`myip` / `myipv6`**: Target IPv4 / IPv6 address. If both are omitted, the client IP is detected from `CF-Connecting-IP` (or `X-Real-IP` / peer socket) and routed to `A` or `AAAA`.
- **Response** (`text/plain`, one line per host): `good <ip>`, `nochg <ip>`, `badauth`, `nohost`, `!yours`, `notfqdn`, `abuse`, or `911`.

```conf
# ddclient
protocol=dyndns2
use=web, web=checkip.amazonaws.com
server=fritzdns.example.com
login=fritz
password='<your-cloudflare-token>'
home.example.com
```

```conf
# inadyn
provider default@dyndns.org {
    hostname    = "home.example.com"
    username    = "fritz"
    password    = "<your-cloudflare-token>"
    ddns-server = "fritzdns.example.com"
    ddns-path   = "/nic/update?hostname=%h&myip=%i"
}
```

```bash
curl -fsS -u "fritz:<token>" \
  "https://fritzdns.example.com/nic/update?hostname=home.example.com&myip=$(curl -fsS https://api.ipify.org)"
```

----

## Development

### Prerequisites for Development

- Node.js 24 — pinned in [`.nvmrc`](./.nvmrc)
- pnpm 12 — pinned by the `packageManager` field in [`package.json`](./package.json)

Those two versions are the only requirement; no particular version manager is. Most
of them read `.nvmrc` for Node, and `corepack enable` picks pnpm up from
`packageManager`. Installing both by hand works just as well. `node -v` and `pnpm -v`
in the project root should match the pins, and every `pnpm` command below then works
as written.

### Setup

Make sure to install the dependencies:

```bash
# Install dependencies via pnpm
pnpm install
```

### Development Server

Start the development server on `http://localhost:3000`

```bash
# Run development server
pnpm dev
```

### Production
Build the production application:

```bash
# Run production build
pnpm build
```

Locally preview production build:

```bash
# Run production build locally
pnpm preview
```

Check out the [deployment documentation](https://nuxt.com/docs/getting-started/deployment) for more information.

### Environment variables

None of these is a runtime secret. The Cloudflare API token this service uses to change
DNS is the one your FRITZ!Box sends as the `token` query parameter (or `Authorization`
header) on every request — it is never read from the environment and never stored.

| Variable | Consumed by | When | Required |
| --- | --- | --- | --- |
| `NITRO_PRESET` | `nuxt.config.ts` → `nitro.preset` | build | manual builds only — hosts auto-detect |
| `CF_WORKER_NAME` | `nuxt.config.ts` → `wrangler.name` | build | no — falls back to `wrangler.jsonc` |
| `CF_ROUTE_PATTERN` | `nuxt.config.ts` → `wrangler.route.pattern` | build | no — unset ⇒ workers.dev |
| `CF_LOG_ENABLED` | `nuxt.config.ts` → `wrangler.observability.enabled` | build | no |
| `CF_KV_NAMESPACE_ID` | `nuxt.config.ts` → `wrangler.kv_namespaces` (`DYNDNS_CACHE`) | build | no — optional SHA-256-keyed cache |
| `CF_RATE_LIMIT_NAMESPACE_ID` | `nuxt.config.ts` → `wrangler.ratelimits` (`RATE_LIMITER`) | build | no — optional edge rate limiter |
| `CF_RATE_LIMIT_LIMIT` | `nuxt.config.ts` → `ratelimits[].simple.limit` | build | no — default `30` |
| `CF_RATE_LIMIT_PERIOD` | `nuxt.config.ts` → `ratelimits[].simple.period` | build | no — `10` or `60` (default `60`) |
| `CF_ANALYTICS_DATASET` | `nuxt.config.ts` → `wrangler.analytics_engine_datasets` (`ANALYTICS`) | build | no — optional Analytics Engine metrics |
| `NUXT_ALLOWED_ZONES` | `runtimeConfig.allowedZones` | runtime | no — comma-separated allowlist (default: all) |
| `NUXT_CREATE_MISSING_RECORDS` | `runtimeConfig.createMissingRecords` | runtime | no — default `false` |
| `NUXT_DEFAULT_TTL` | `runtimeConfig.defaultTtl` | runtime | no — `1` (auto) or `60`–`86400` (default `1`) |
| `NUXT_DEFAULT_PROXIED` | `runtimeConfig.defaultProxied` | runtime | no — default `false` |
| `NUXT_ZONE_CACHE_TTL` | `runtimeConfig.zoneCacheTtl` | runtime | no — seconds (default `300`, KV min `60`) |
| `NUXT_RECORD_CACHE_TTL` | `runtimeConfig.recordCacheTtl` | runtime | no — seconds (default `60`, KV min `60`) |
| `NUXT_CF_TIMEOUT_MS` | `runtimeConfig.cfTimeoutMs` | runtime | no — default `10000` |
| `NUXT_CF_MAX_RETRIES` | `runtimeConfig.cfMaxRetries` | runtime | no — default `2` |
| `NUXT_DOCS_ENABLED` | `runtimeConfig.docsEnabled` | runtime | no — default `true` |
| `WORKERS_CI` | Nitro's host auto-detection | build | set by Workers Builds itself |
| `CLOUDFLARE_API_TOKEN` | `wrangler deploy` | deploy | manual Cloudflare deploy only |
| `CLOUDFLARE_ACCOUNT_ID` | `wrangler deploy` | deploy | manual Cloudflare deploy only |

For public Workers without a Rate Limiting binding, configuring a free Cloudflare WAF
Rate Limiting rule targeting `/api/fritz-dyndns` and `/nic/update` is recommended.

Every `CF_*` variable is consumed at **build** time, because `nuxt.config.ts` generates
`.output/server/wrangler.json` — so they must be set for `build:cf`, not only for
`deploy:cf`.

Leaving `CF_ROUTE_PATTERN` empty is what a one-click deploy does: no custom-domain route is
emitted and the `workers.dev` subdomain is enabled instead, so the Worker is still reachable.
Setting it flips both back. Likewise an empty `CF_WORKER_NAME` leaves the name to
`wrangler.jsonc`.

`NITRO_PRESET` is only needed when you build for a host by hand. Unset, `nuxt.config.ts` pins
no preset at all and Nitro detects the host it is running on — the `vercel` preset on Vercel,
`cloudflare_module` under Workers Builds, which exports `WORKERS_CI` for exactly that purpose.
That is what lets both one-click buttons work without configuration.

The route is configured as a Cloudflare **custom domain**, which needs only a `pattern`;
Cloudflare infers the zone from the hostname. No `CF_ROUTE_ZONE_NAME` is required.

#### Two Wrangler configs, and which one wins

[`wrangler.jsonc`](./wrangler.jsonc) is checked in **only** so the Deploy to Cloudflare button
recognises this repo as a Workers app and has a `name` to rewrite. No deploy uses it: `nuxt
build` generates `.output/server/wrangler.json` from `nuxt.config.ts` and writes a
`.wrangler/deploy/config.json` redirect next to it, which wrangler follows in preference to any
root config — it prints `Using redirected Wrangler configuration` when it does. Nitro also
merges `wrangler.jsonc` *underneath* the `nitro.cloudflare.wrangler` block, so anything set in
both is won by `nuxt.config.ts`, and `main`/`assets` are always re-derived from the build (which
is why each Cloudflare build logs two `is overridden and will be ignored` warnings).

**Editing `wrangler.jsonc` therefore has no effect on staging or production** — change
`nuxt.config.ts` instead.

#### The two Cloudflare tokens are not interchangeable

This project uses Cloudflare API tokens for two unrelated purposes, and they need
different permissions. Mixing them up produces a confusing failure, because the wrong
token still authenticates — it just cannot do the job.

| | DynDNS token | Deploy token (`CLOUDFLARE_API_TOKEN`) |
| --- | --- | --- |
| Sent by | your FRITZ!Box, as `?token=` | `wrangler deploy`, from CI |
| Used to | update one A/AAAA record | upload and route a Worker |
| Permissions | `Zone.Zone: Read`, `Zone.DNS: Edit` | see below |

A deploy token needs, at minimum:

- **Account → Workers Scripts: Edit** — upload the Worker
- **Account → Account Settings: Read** — resolve the account
- **Zone → Workers Routes: Edit** — attach the custom-domain route
- **Zone → DNS: Edit** — a custom domain creates a DNS record
- **Zone → Zone: Read**

A DynDNS-scoped token used for deployment fails with
`Authentication error [code: 10000]` on `/accounts/<id>/workers/services/<name>`, *after*
wrangler has already printed the account name — so the log reads as if authentication
succeeded. Check the token's permissions rather than its value.

### Secrets (maintainers)

Build and deploy configuration lives in [Phase](https://phase.dev), on a self-hosted
instance. [`.phase.json`](./.phase.json) links this repo to the app; it contains only
opaque identifiers and is safe to commit. Maintainers: ask for the host URL and an
invite to the org.

```bash
brew install phase                        # or https://pkg.phase.dev/install.sh
export PHASE_HOST=https://phase.example.com   # the self-hosted host; add to your shell profile
phase auth
phase secrets list                        # sanity check: the Development set

pnpm dev                                  # runs through `phase run`
```

`phase run` spawns the child via `sh -c`, which does not have `node_modules/.bin` on
`PATH` — use `pnpm exec <bin>` inside it. Quote the whole command when it takes flags of
its own (`phase run "pnpm exec wrangler --cwd .output deploy"`), otherwise `phase` parses
them as its own.

Contributors without access to that Phase org should follow
[Option 1](#rocket-option-1-self-host-on-cloudflare) and use a `.env` instead.

### Deployments

Two Cloudflare Workers, one per stage. Which one a push targets is derived from the
branch, and the matching Phase environment supplies the Worker name and route — so
the two can never overwrite each other.

| Push to | GitHub Environment | Phase environment | Worker |
| --- | --- | --- | --- |
| `main` | `staging` | `Staging` | `fritzbox-cf-dyndns-stage` on `stage-fritzdns.piscis.dev` |
| `released` | `production` | `Production` | `fritzbox-cf-dyndns` on `fritzdns.piscis.dev` |

Pull requests run lint, typecheck and test only — they never deploy.

Both Workers use Cloudflare [Smart Placement](https://developers.cloudflare.com/workers/configuration/smart-placement/)
(`placement.mode: 'smart'`) and observability with full head sampling. That is set in
[`nuxt.config.ts`](./nuxt.config.ts) and baked into the generated
`.output/server/wrangler.json` at build time.

Release path: merge into `main` (deploys staging) → merge `main` into `released`
(deploys production).

### Testing

The suite is split into three Vitest projects:

| Project | Location | Environment | Covers |
| --- | --- | --- | --- |
| `unit` | `tests/unit/` | node | Everything under `server/`, with the Cloudflare SDK mocked — fast, never hits the network |
| `nuxt` | `tests/nuxt/` | nuxt | Component rendering under `app/` |
| `e2e` | `tests/e2e/` | node | A real Nuxt server booted via `@nuxt/test-utils/e2e` |

```bash
# Run everything once
pnpm test

# Watch mode for the local loop
pnpm test:watch

# A single project — `unit` runs in well under a second
pnpm test:unit
pnpm test:e2e

# With a coverage report (text + lcov + html in ./coverage)
pnpm test:coverage
```

Coverage is measured over `server/**` and gated in CI. Note that `--coverage` must
be passed as a flag rather than enabled in config: `@nuxt/test-utils` watches for it
to turn on client sourcemaps, without which `.vue` coverage is inaccurate.

> The DynDNS happy path is deliberately **not** covered end-to-end. The handler builds
> a real Cloudflare client from the caller-supplied token, so an e2e request would
> reach `api.cloudflare.com`. Only the validation failures — which are rejected before
> the client is constructed — are exercised over HTTP.

### Sources

  - Look at the [Nuxt 4 documentation](https://nuxt.com/docs/getting-started/introduction) to learn more.

----

## Working with AI agents

[`AGENTS.md`](./AGENTS.md) is the entry point: the conventions that are not obvious
from the code. `CLAUDE.md` holds a single `@AGENTS.md` import, so Claude Code reads the
same guide.

Skills live in [`.agents/skills/`](./.agents/skills/) (the canonical, vendor-neutral
location). `.claude/skills` is one committed relative symlink to that directory, so the
same set is available to Claude Code and to any tool that reads `.agents/`.

Every skill is pinned in [`skills-lock.json`](./skills-lock.json) — manage them with
`npx skills@latest add|update|remove`, never by editing the lock file or the skill
folders. The repo-specific `orpc-api` skill is authored in
[`piscis/agent-skills`](https://github.com/piscis/agent-skills); change it there, then
run `npx skills@latest update -p`.

> On Windows, git needs `core.symlinks true` and a fresh checkout, or the
> `.claude/skills` symlink materialises as a plain text file.

Three MCP servers are registered per project in [`.mcp.json`](./.mcp.json) for Claude
Code. Two point at Nuxt's hosted documentation endpoints — `https://nuxt.com/mcp` and
`https://ui.nuxt.com/mcp` — so an agent can look up current Nuxt APIs instead of
recalling them from training data. They carry no credentials. The third is
[Context7](https://context7.com) for other libraries' docs. It sends the
`CONTEXT7_API_KEY` environment variable as a header, so set that variable in your shell.

> Claude Code asks for approval the first time it sees a project `.mcp.json`. Answer
> yes once per clone — `claude mcp reset-project-choices` clears the answer.

## Contributing

Fork, branch, and open a PR against `main`. Please use
[Conventional Commits](https://www.conventionalcommits.org/) — `CHANGELOG.md` is
generated from them. Run `pnpm lint:fix && pnpm typecheck && pnpm test` before
opening the PR, and read [`AGENTS.md`](./AGENTS.md) first.

Security issues should go through [`SECURITY.md`](./SECURITY.md), not a public issue.

## Credits

Original port for Vercel from: https://github.com/L480/cloudflare-dyndns
