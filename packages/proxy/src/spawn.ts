import crossSpawn from "cross-spawn";
import type { ChildProcess, SpawnOptions } from "node:child_process";

/** Spawns without ever invoking a shell; cross-spawn handles .cmd shims and quoting on Windows. */
export function spawnChild(command: string, args: string[], options: SpawnOptions = {}): ChildProcess {
  return crossSpawn(command, args, { windowsHide: true, ...options, shell: false });
}
