export interface ParsedProxyArgs {
  name?: string;
  configPath?: string;
  maxResponseTokens?: number;
  descMaxChars?: number;
  slim?: boolean;
  bound?: boolean;
  logPath?: string;
  profile?: string;
  dryRun: boolean;
  childCmd: string;
  childArgs: string[];
}

const VALUE_FLAGS = new Set([
  "--name",
  "--config",
  "--max-response-tokens",
  "--desc-max-chars",
  "--log",
  "--profile",
]);

const BOOL_FLAGS = new Set(["--no-slim", "--no-bound", "--dry-run"]);

/**
 * Parses proxy CLI arguments, supporting both `-- <cmd> [args...]` and
 * environments (like MCP Inspector) that strip the `--` separator.
 */
export function parseProxyArgs(argv: string[]): ParsedProxyArgs {
  const dashIdx = argv.indexOf("--");
  let opts: string[];
  let childParts: string[];

  if (dashIdx !== -1) {
    opts = argv.slice(0, dashIdx);
    childParts = argv.slice(dashIdx + 1);
  } else {
    opts = [];
    let splitIdx = argv.length;
    for (let i = 0; i < argv.length; i++) {
      const arg = argv[i];
      if (VALUE_FLAGS.has(arg)) {
        opts.push(arg);
        if (i + 1 < argv.length) {
          opts.push(argv[++i]);
        }
      } else if (BOOL_FLAGS.has(arg)) {
        opts.push(arg);
      } else {
        splitIdx = i;
        break;
      }
    }
    childParts = argv.slice(splitIdx);
  }

  if (childParts.length === 0) {
    throw new Error(
      `missing child command (received args: ${JSON.stringify(argv)}). Usage: narrowband [options] -- <command> [args...]`
    );
  }

  const parsed: ParsedProxyArgs = {
    dryRun: false,
    childCmd: childParts[0],
    childArgs: childParts.slice(1),
  };

  for (let i = 0; i < opts.length; i++) {
    const flag = opts[i];
    if (flag === "--name") parsed.name = opts[++i];
    else if (flag === "--config") parsed.configPath = opts[++i];
    else if (flag === "--max-response-tokens") {
      const raw = opts[++i];
      const val = Number(raw);
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`invalid --max-response-tokens "${raw}": expected a non-negative integer.`);
      }
      parsed.maxResponseTokens = val;
    } else if (flag === "--desc-max-chars") {
      const raw = opts[++i];
      const val = Number(raw);
      if (!Number.isInteger(val) || val < 1) {
        throw new Error(`invalid --desc-max-chars "${raw}": expected a positive integer.`);
      }
      parsed.descMaxChars = val;
    } else if (flag === "--no-slim") parsed.slim = false;
    else if (flag === "--no-bound") parsed.bound = false;
    else if (flag === "--log") parsed.logPath = opts[++i];
    else if (flag === "--profile") parsed.profile = opts[++i];
    else if (flag === "--dry-run") parsed.dryRun = true;
    else {
      throw new Error(`unknown option "${flag}" (received args: ${JSON.stringify(argv)}). Run with --help for usage.`);
    }
  }

  return parsed;
}
