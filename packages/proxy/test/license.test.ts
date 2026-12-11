import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { checkLicense } from "../src/license.js";

describe("checkLicense (Ed25519 offline)", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

  function signPayload(payload: Record<string, unknown>): string {
    const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
    const sigB64 = sign(null, Buffer.from(payloadB64, "base64url"), privateKey).toString("base64url");
    return `${payloadB64}.${sigB64}`;
  }

  it("returns free when key is missing", async () => {
    expect(await checkLicense(undefined, publicPem)).toEqual({
      valid: false,
      plan: "free",
      cached: false,
    });
  });

  it("verifies a valid non-expired Ed25519 license key", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const key = signPayload({ product: "narrowband", plan: "pro", seats: 5, version: 1, exp });
    expect(await checkLicense(key, publicPem)).toEqual({
      valid: true,
      plan: "pro",
      cached: false,
      seats: 5,
      version: 1,
      exp,
    });
  });

  it("rejects an expired license key", async () => {
    const exp = Math.floor(Date.now() / 1000) - 60;
    const key = signPayload({ product: "narrowband", plan: "pro", seats: 5, version: 1, exp });
    expect(await checkLicense(key, publicPem)).toEqual({
      valid: false,
      plan: "free",
      cached: false,
    });
  });

  it("rejects a key with wrong product or missing seats", async () => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const key = signPayload({ product: "other", plan: "pro", seats: 5, version: 1, exp });
    expect(await checkLicense(key, publicPem)).toEqual({
      valid: false,
      plan: "free",
      cached: false,
    });
  });

  it("rejects a tampered payload", async () => {
    const key = signPayload({ plan: "pro", exp: Math.floor(Date.now() / 1000) + 3600 });
    const [, sig] = key.split(".");
    const tampered = Buffer.from(JSON.stringify({ plan: "pro", exp: 9999999999 })).toString("base64url");
    expect(await checkLicense(`${tampered}.${sig}`, publicPem)).toEqual({
      valid: false,
      plan: "free",
      cached: false,
    });
  });
});
