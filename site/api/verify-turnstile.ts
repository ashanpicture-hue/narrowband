import type { IncomingMessage, ServerResponse } from "node:http";

interface VerifyRequest extends IncomingMessage {
  body?: { token?: string };
}

interface VerifyResponse extends ServerResponse {
  status: (code: number) => VerifyResponse;
  json: (data: unknown) => void;
}

export default async function handler(req: VerifyRequest, res: VerifyResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    return res.status(500).json({ ok: false, error: "TURNSTILE_SECRET_KEY not configured" });
  }

  const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
  if (!token) {
    return res.status(400).json({ ok: false, error: "Missing Turnstile token" });
  }

  try {
    const formData = new URLSearchParams();
    formData.append("secret", secret);
    formData.append("response", token);

    const cfRes = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formData.toString(),
    });

    const data = (await cfRes.json()) as { success?: boolean };
    if (!data.success) {
      return res.status(403).json({ ok: false, error: "Turnstile verification failed" });
    }

    return res.status(200).json({ ok: true });
  } catch {
    return res.status(502).json({ ok: false, error: "Failed to reach Cloudflare siteverify" });
  }
}
