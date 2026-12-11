import { describe, expect, it } from "vitest";
import { spawnChild } from "../src/spawn.js";

describe("spawnChild", () => {
  it("never uses a shell, so metacharacters stay literal args", async () => {
    const child = spawnChild("node", ["-e", "process.stdout.write(process.argv[1])", "a&b|c>d"], {
      stdio: ["ignore", "pipe", "ignore"],
    });
    let out = "";
    child.stdout!.on("data", (d) => (out += d));
    await new Promise((r) => child.on("exit", r));
    expect(out).toBe("a&b|c>d");
  });
});
