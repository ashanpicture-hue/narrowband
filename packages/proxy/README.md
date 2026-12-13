# Narrowband

![Narrowband](./narrowband.jfif)

**Only what the model needs.**

A drop-in stdio MCP proxy (`@narrowband/proxy`) that slims `tools/list` schemas and bounds oversized `tools/call` responses so AI agents spend tokens on the task, not the tooling. No code changes.

## Quick Start

```bash
npx @narrowband/proxy -- <your server command>
```

Or wrap an existing `mcp.json`:

```bash
npx @narrowband/proxy wrap ~/.cursor/mcp.json
```

Measure your current upfront token tax per server:

```bash
npx @narrowband/proxy audit ~/.cursor/mcp.json
```

## Development

```bash
pnpm install
pnpm -F @narrowband/proxy build
pnpm -F @narrowband/proxy test
pnpm bench
pnpm -F site build
```

- Website: https://narrowband.us.ci/
- Docs: https://narrowband.us.ci/docs/
- Benchmarks: https://narrowband.us.ci/benchmarks/
- Security: https://narrowband.us.ci/security/
