# Changelog

## 0.1.0

- Initial public MIT release of `@narrowband/proxy`.
- `tools/list` schema slimming with `allow`/`deny` glob filtering and preserved MCP `annotations` hints.
- `tools/call` response bounding with `isError` and media preservation.
- `narrowband wrap`, `narrowband report [--json]`, and free `narrowband audit`.

## 0.1.1

### Fixed
- Replaced `resolveSpawnCommand` with `spawnChild` — child processes are spawned without ever invoking a shell (`shell: false`), so metacharacters stay literal args.
- Added pending-map cap (`MAX_PENDING = 1000`) with oldest-entry eviction to prevent unbounded memory growth.
- Reject JSON-RPC batches containing `tools/call` with error `-32600`.
- EPIPE handling on `child.stdin` — child already exited is a safe no-op.
- `SIGINT`/`SIGTERM` handlers kill the spawned child so orphans don't linger.
- Oversized-response guard (`MAX_SCAN_CHARS = 1_000_000`) clamps huge text payloads before token counting in `bound.ts`.
- `own()` helper using `Object.hasOwn` for prototype-safe config lookups in `config.ts` and `bound.ts`.
- Restricted log file permissions: `0o700` for directories, `0o600` for log files.
- Fixed invalid JSON in root `package.json` (missing comma before `"pnpm"`).

## 0.1.2

### Fixed
- `spawnChild` used in `cli.ts` `measureServer` and `bench/src/run.ts` with merged env (`{ ...process.env, ...env }`).
- `child.stdin!.on("error", () => {})` EPIPE handler in `measureServer`.
- Moved `measureServer` and `runAudit` out of `main()` to module level (no longer rely on function hoisting).
- `runAudit` prints the servers it will start before executing them.
- `runWrap` pins `@narrowband/proxy@${VERSION}`, backs up the input file to `.bak` before overwriting, and the "already wrapped" check now matches `a.startsWith("@narrowband/proxy")`.
- Set `"engines": { "node": ">=20.11" }` in both `packages/proxy/package.json` and `site/package.json`.
- Fixed `pnpm-workspace.yaml`: replaced invalid `allowBuilds` with correct `onlyBuiltDependencies: [esbuild, sharp]`.
- Deleted stray root `package-lock.json` (pnpm repo).

### Added
- New `test/proxy.test.ts` verifying `spawnChild` never uses a shell (metacharacters `a&b|c>d` stay literal args).

## 0.1.3

### Added
- SEO files: `site/public/llms.txt`, `site/public/robots.txt`, `site/public/sitemap.xml`.
- New site pages: `benchmarks.astro`, `docs.astro`, `security.astro`, `privacy.astro`, `terms.astro`.
- New components: `site/src/components/Analytics.astro`, `site/src/components/ConsentBanner.astro`.
- Supabase integration: `site/src/lib/supabase.ts` client and `site/supabase-audit-table.sql`.
- CTA links ("Book an audit", "Get the proxy", "Join the first 10") now point to `/audit` instead of `mailto:`.

### Changed
- Updated `site/src/styles/global.css` and `site/src/pages/index.astro` for the new page links and styling.

## 0.1.4

### Fixed
- `report`: per-turn savings use the latest `tools/list` per server instead of summing every restart; dry-run entries are excluded (`--include-dry-run` to count them); invalid `--since` is rejected.
- `audit`: uses cross-spawn (works with `npx` on Windows), skips url/remote servers, follows `nextCursor` pagination, adds `--timeout`.
- `wrap`: never overwrites an existing `.bak`; correct `--out` parsing; supports `servers` and `mcp.servers` (VS Code) and JSONC files.
- `structuredContent` is bounded against the full budget instead of the leftovers from `content`.
- Property descriptions keep constraint sentences ("must be base64 ...").
- `narrowband -- server --help` now reaches the server instead of printing narrowband help.
- Exit code is set only after stdout drains, so piped output is not truncated on Windows.
- Bounding is much faster on very large payloads.

### Added
- `narrowband unwrap`, `wrap --dry-run`, `audit --suggest/--share/--json`, `report --turns`, `--quiet`, startup summary line.
- `boundExclude` (file-read tools are never truncated by default).
- Windows/macOS and Node 20/22/24 CI matrix; tag must match package version on publish.

### Removed
- Unreleased Pro hooks (`license.ts`, `pro.ts`, `--pro`, `audit --optimize`).

## 0.2.0

### Added
- On-demand tool loading (`--lazy` / `"lazy": true`): only `find_tools` and `call_tool` are listed.
- Remote Streamable HTTP servers (`--url`, `--header`, `--header-env`), `wrap --remote`, and remote audits.
- `audit --report` (HTML or Markdown) with monthly cost, heaviest tools and recommendations.
- MCP Registry metadata (`server.json`, `mcpName`); releases update the registry and GitHub.

### Fixed
- `audit` measures the underlying servers when the config is already wrapped.
- Server-initiated requests are no longer mistaken for responses when ids collide.
- Broken README image.

### Removed
- Leftover license files that 0.1.4 still shipped.

## Unreleased

### Fixed
- `audit`, the startup line and the savings log count only what the model reads (name, description and input schema). Icons and other client-only fields inflated earlier totals.
