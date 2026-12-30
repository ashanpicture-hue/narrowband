# Narrowband

![Narrowband](https://raw.githubusercontent.com/ashanpicture-hue/narrowband/main/narrowband.jfif)

**Only what the model needs.**

A drop-in MCP proxy (`@narrowband/proxy`) that slims tool definitions, loads tools on demand and caps oversized responses, so agents spend tokens on the task. No code changes, no telemetry.

In our benchmark (69 tools, 5 servers): 43% fewer upfront tokens from slimming, 94% fewer with `--lazy`. [$99 audit for teams](https://narrowband.us.ci/audit/).

## Quick Start

```bash
npx @narrowband/proxy -- <your server command>
```

Wrap an existing `mcp.json` (backup kept; `unwrap` undoes it):

```bash
npx @narrowband/proxy wrap ~/.cursor/mcp.json
```

Measure your current upfront token tax per server:

```bash
npx @narrowband/proxy audit ~/.cursor/mcp.json
```

Full usage, configuration and client snippets: [packages/proxy/README.md](./packages/proxy/README.md).

## Guides

- [How to reduce MCP token usage](https://narrowband.us.ci/guides/reduce-mcp-token-usage/)
- [MCP tool response too large: how to fix it](https://narrowband.us.ci/guides/mcp-tool-response-too-large/)
- [MCP lazy loading vs tool search](https://narrowband.us.ci/guides/mcp-lazy-loading-vs-tool-search/)

## Development

```bash
pnpm install
pnpm -F @narrowband/proxy build
pnpm -F @narrowband/proxy test
pnpm bench
pnpm -F site build
```

### Cursor
Edit `~/.cursor/mcp.json` (or `.cursor/mcp.json` in your project):

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### Windsurf
Edit `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### VS Code
Edit `.vscode/mcp.json` or your user `settings.json`:

```json
{
  "servers": {
    "github": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@narrowband/proxy", "--name", "github", "--", "npx", "-y", "@modelcontextprotocol/server-github"]
    }
  }
}
```

### Cline
In Cline's MCP Settings (`cline_mcp_settings.json`), prefix `command` and `args` with `npx -y @narrowband/proxy --name <server> --`.

### n8n
In the n8n **MCP Client Tool** node (stdio transport), set **Command** to `npx` and **Arguments** to `-y @narrowband/proxy --name myserver -- <original-command> <original-args>`.

- Website: https://narrowband.us.ci/
- Docs: https://narrowband.us.ci/docs/
- Benchmarks: https://narrowband.us.ci/benchmarks/
- Security: https://narrowband.us.ci/security/

---

## Safety & Trust

- **No shell execution:** Spawns child MCP servers directly (`shell: false`), never through `/bin/sh` or `cmd.exe`.
- **No telemetry:** it only talks to the MCP servers you configure.
- **Never truncates errors or media:** `isError: true` responses, `image` items, and `resource` items pass through untouched.
- **Local logs only:** Optional usage logs (`narrowband report`) are written locally and never leave your machine.

## Listed On:
[![Listed on getmcpindex](https://getmcpindex.com/badge/listed/io-github-ashanpicture-hue-narrowband.svg)](https://getmcpindex.com/s/io-github-ashanpicture-hue-narrowband)
[![Listed on AgentSidekick](https://www.agentsidekick.dev/badge.svg)](https://www.agentsidekick.dev/products/ashanpicture-hue-narrowband/)
[![M8ven Score](https://m8ven.ai/badge/mcp/ashanpicture-hue-narrowband-ayfyxk?v=1588de0a7be18388b08b896eabc9f88b)](https://m8ven.ai/mcp/ashanpicture-hue-narrowband-ayfyxk?s=readme)


---

## License

[MIT](LICENSE)
