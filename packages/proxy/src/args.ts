export interface ParsedProxyArgs {
  name?: string;
  configPath?: string;
  maxResponseTokens?: number;
  descMaxChars?: number;
  slim?: boolean;
  bound?: boolean;
  logPath?: string;
  profile?: string;
  quiet?: boolean;
  lazy?: boolean;
  dryRun: boolean;
  url?: string;
  headers?: Record<string, string>;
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
  "--url",
  "--header",
  "--header-env",
  "--remote-type",
]);

const BOOL_FLAGS = new Set(["--no-slim", "--no-bound", "--dry-run", "--quiet", "--lazy"]);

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

  const remote = opts.includes("--url");
  if (remote && childParts.length > 0) {
    throw new Error(`use either --url or a server command, not both (received args: ${JSON.stringify(argv)}).`);
  }
  if (!remote && childParts.length === 0) {
    throw new Error(
      `missing child command (received args: ${JSON.stringify(argv)}). Usage: narrowband [options] -- <command> [args...]`
    );
  }

  const parsed: ParsedProxyArgs = {
    dryRun: false,

    childCmd: childParts[0] ?? "",
    childArgs: childParts.slice(1),
  };

  const takeValue = (i: number, flag: string): string => {
    const v = opts[i + 1];
    if (v === undefined) {
      throw new Error(`option "${flag}" requires a value (received args: ${JSON.stringify(argv)}).`);
    }
    return v;
  };

  for (let i = 0; i < opts.length; i++) {
    const flag = opts[i];
    if (flag === "--name") {
      parsed.name = takeValue(i, flag);
      i++;
    } else if (flag === "--config") {
      parsed.configPath = takeValue(i, flag);
      i++;
    } else if (flag === "--max-response-tokens") {
      const raw = takeValue(i, flag);
      i++;
      const val = Number(raw);
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`invalid --max-response-tokens "${raw}": expected a non-negative integer.`);
      }
      parsed.maxResponseTokens = val;
    } else if (flag === "--desc-max-chars") {
      const raw = takeValue(i, flag);
      i++;
      const val = Number(raw);
      if (!Number.isInteger(val) || val < 1) {
        throw new Error(`invalid --desc-max-chars "${raw}": expected a positive integer.`);
      }
      parsed.descMaxChars = val;
    } else if (flag === "--no-slim") parsed.slim = false;
    else if (flag === "--no-bound") parsed.bound = false;
    else if (flag === "--quiet") parsed.quiet = true;
    else if (flag === "--log") {
      parsed.logPath = takeValue(i, flag);
      i++;
    } else if (flag === "--profile") {
      parsed.profile = takeValue(i, flag);
      i++;
    } else if (flag === "--url") {
      const raw = takeValue(i, flag);
      i++;
      if (!/^https?:\/\//i.test(raw)) throw new Error(`invalid --url "${raw}": expected http(s)://...`);
      parsed.url = raw;
    } else if (flag === "--header") {
      const raw = takeValue(i, flag);
      i++;
      const colon = raw.indexOf(":");
      if (colon < 1) throw new Error(`invalid --header: expected "Name: value".`);
      (parsed.headers ??= {})[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim();
    } else if (flag === "--header-env") {
      // keeps secrets out of the process list and the args array
      const raw = takeValue(i, flag);
      i++;
      const eq = raw.indexOf("=");
      if (eq < 1) throw new Error(`invalid --header-env "${raw}": expected Name=ENV_VAR.`);
      const value = process.env[raw.slice(eq + 1)];
      if (value === undefined) throw new Error(`--header-env: environment variable ${raw.slice(eq + 1)} is not set.`);
      (parsed.headers ??= {})[raw.slice(0, eq)] = value;
    } else if (flag === "--remote-type") {
      i++; // only used by "narrowband unwrap"
    } else if (flag === "--lazy") parsed.lazy = true;
    else if (flag === "--dry-run") parsed.dryRun = true;
    else {
      throw new Error(`unknown option "${flag}" (received args: ${JSON.stringify(argv)}). Run with --help for usage.`);
    }
  }

  return parsed;
}

export interface FlagSpec {
  value: string[];
  bool: string[];
}

export interface ParsedFlags {
  positionals: string[];
  values: Record<string, string>;
  flags: Set<string>;
}

/**
 * Small strict flag parser for the sub-commands (wrap, audit, report, ...).
 * Supports `--flag value` and `--flag=value`; rejects unknown options.
 */
export function parseFlags(argv: string[], spec: FlagSpec): ParsedFlags {
  const out: ParsedFlags = { positionals: [], values: {}, flags: new Set() };
  for (let i = 0; i < argv.length; i++) {
    let arg = argv[i];
    let inline: string | undefined;
    if (arg.startsWith("--") && arg.includes("=")) {
      const eq = arg.indexOf("=");
      inline = arg.slice(eq + 1);
      arg = arg.slice(0, eq);
    }
    if (spec.value.includes(arg)) {
      const v = inline ?? argv[++i];
      if (v === undefined) throw new Error(`option "${arg}" requires a value.`);
      out.values[arg] = v;
    } else if (spec.bool.includes(arg)) {
      out.flags.add(arg);
    } else if (arg.startsWith("-") && arg.length > 1) {
      throw new Error(`unknown option "${arg}". Run with --help for usage.`);
    } else {
      out.positionals.push(argv[i]);
    }
  }
  return out;
}
