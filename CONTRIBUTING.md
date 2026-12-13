# Contributing to Narrowband

Thank you for contributing to Narrowband!

## Setup

```bash
pnpm install
pnpm -F @narrowband/proxy build
pnpm -F @narrowband/proxy test
```

## Guidelines

- Keep `@narrowband/proxy` lightweight with minimal runtime dependencies.
- Never commit secrets, `.env` files, or personal `inspector.json` paths.
- Add unit tests in `packages/proxy/test/` for any bug fix or new transform rule.
