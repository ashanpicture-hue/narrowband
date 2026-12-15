import { checkLicense } from "./license.js";

export interface ProModule {
  /** Pro provides its own entry points; free CLI just delegates. */
  runProxy?(argv: string[]): Promise<number>;
  runAudit?(argv: string[]): Promise<number>;
  runReport?(argv: string[]): Promise<number>;
}

export async function loadPro(): Promise<ProModule | null> {
  const lic = await checkLicense();
  if (!lic.valid) return null;
  try {
    // Optional commercial add-on under the @narrowband scope; only loaded when
    // an offline Ed25519 license key validates, so free installs never need it.
    const spec = "@narrowband/pro";
    return (await import(spec)) as ProModule;
  } catch {
    return null;
  }
}
