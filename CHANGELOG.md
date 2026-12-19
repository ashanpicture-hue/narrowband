# Changelog

## 0.1.0

- Initial public MIT release of `@narrowband/proxy`.
- `tools/list` schema slimming with `allow`/`deny` glob filtering and preserved MCP `annotations` hints.
- `tools/call` response bounding with `isError` and media preservation.
- `narrowband wrap`, `narrowband report [--json]`, and free `narrowband audit`.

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
