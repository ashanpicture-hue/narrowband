import { createPublicKey, verify, type KeyObject } from "node:crypto";

export interface LicenseStatus {
  valid: boolean;
  plan: "free" | "pro";
  cached: boolean;
  seats?: number;
  version?: number;
  exp?: number;
}

// Embedded Ed25519 public key (SPKI PEM). Never read from env vars.
const EMBEDDED_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==
-----END PUBLIC KEY-----`;

/**
 * Verifies an Ed25519-signed license key (`<payloadB64>.<sigB64>`) offline.
 * Never makes network calls and never blocks free features.
 */
export async function checkLicense(
  key = process.env.NARROWBAND_LICENSE_KEY,
  publicKeyPem = EMBEDDED_PUBLIC_KEY_PEM
): Promise<LicenseStatus> {
  if (!key) {
    return { valid: false, plan: "free", cached: false };
  }

  try {
    const parts = key.split(".");
    if (parts.length !== 2) {
      return { valid: false, plan: "free", cached: false };
    }
    const [payloadB64, sigB64] = parts;
    const pubKey: KeyObject = createPublicKey(publicKeyPem);
    const ok = verify(
      null,
      Buffer.from(payloadB64, "base64url"),
      pubKey,
      Buffer.from(sigB64, "base64url")
    );
    if (!ok) {
      return { valid: false, plan: "free", cached: false };
    }

    const payload = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as {
      product?: string;
      plan?: string;
      seats?: number;
      version?: number;
      exp?: number;
    };

    if (
      payload.product !== "narrowband" ||
      payload.plan !== "pro" ||
      typeof payload.seats !== "number" ||
      payload.seats < 1 ||
      typeof payload.version !== "number" ||
      payload.version < 1
    ) {
      return { valid: false, plan: "free", cached: false };
    }

    if (typeof payload.exp === "number" && payload.exp < Date.now() / 1000) {
      return { valid: false, plan: "free", cached: false };
    }

    return {
      valid: true,
      plan: "pro",
      cached: false,
      seats: payload.seats,
      version: payload.version,
      exp: payload.exp,
    };
  } catch {
    return { valid: false, plan: "free", cached: false };
  }
}
