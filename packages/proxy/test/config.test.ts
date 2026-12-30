import { describe, expect, it } from "vitest";
import { NarrowbandConfigSchema, resolveServerConfig } from "../src/config.js";

const config = NarrowbandConfigSchema.parse({
  servers: { fs: { deny: ["delete_file"] } },
  profiles: {
    readonly: { fs: { deny: ["write_file", "delete_file"] } },
    other: { unrelated: { slim: false } },
  },
});

describe("resolveServerConfig profiles", () => {
  it("rejects unknown profile names and lists the available profiles", () => {
    for (const profile of ["readonyl", "constructor", ""]) {
      expect(() => resolveServerConfig(config, "fs", { profile })).toThrow(
        /unknown --profile .*available profiles: "other", "readonly"/i
      );
    }
  });

  it("rejects an explicitly selected profile when none are configured", () => {
    const defaults = NarrowbandConfigSchema.parse({});
    expect(() => resolveServerConfig(defaults, "fs", { profile: "readonly" })).toThrow(
      /unknown --profile .*no profiles (are )?configured/i
    );
  });

  it("preserves base settings without a matching server override and applies known profiles", () => {
    expect(resolveServerConfig(config, "fs").deny).toEqual(["delete_file"]);
    expect(resolveServerConfig(config, "fs", { profile: "other" }).deny).toEqual(["delete_file"]);
    expect(resolveServerConfig(config, "fs", { profile: "readonly" }).deny).toEqual([
      "write_file", "delete_file",
    ]);
  });
});
