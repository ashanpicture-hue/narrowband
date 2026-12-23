// Receives an audit request: verifies the human check, stores the lead and emails you.
//
// Environment variables (all optional, each switches one thing on):
//   TURNSTILE_SECRET_KEY       reject submissions without a valid Turnstile token
//   SUPABASE_URL (or PUBLIC_SUPABASE_URL) + SUPABASE_SERVICE_ROLE_KEY
//                              store leads from the server, so the anon insert policy can be dropped
//   BREVO_API_KEY + LEAD_NOTIFY_EMAIL + LEAD_FROM_EMAIL (a sender verified in Brevo)
//                              email you every new lead
import type { IncomingMessage, ServerResponse } from "node:http";

interface Req extends IncomingMessage {
  body?: Record<string, unknown>;
}

interface Res extends ServerResponse {
  status: (code: number) => Res;
  json: (data: unknown) => void;
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");

async function isHuman(secret: string, token: string): Promise<boolean> {
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ secret, response: token }).toString(),
  });
  return Boolean(((await res.json()) as { success?: boolean }).success);
}

export default async function handler(req: Req, res: Res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "Method not allowed" });

  const env = process.env;
  const body = req.body ?? {};
  const via = body.contact_via === "phone" ? "phone" : "email";
  const lead = {
    client: str(body.client, 60),
    other_client: str(body.other_client, 60) || null,
    servers: str(body.servers, 40),
    goals: Array.isArray(body.goals) ? body.goals.map((g) => str(g, 100)).filter(Boolean).slice(0, 10) : [],
    contact_via: via,
    email: str(body.email, 254) || null,
    phone: str(body.phone, 40) || null,
    website: str(body.website, 200) || null,
    marketing_opt_in: body.marketing_opt_in === true,
    plan: body.plan === "setup" ? "setup" : "audit",
    audit_output: str(body.audit_output, 20000) || null,
  };
  if (!lead.client || !lead.servers || !(via === "phone" ? lead.phone : lead.email)) {
    return res.status(400).json({ ok: false, error: "Missing fields" });
  }

  try {
    const token = str(body.turnstile_token, 2048);
    if (env.TURNSTILE_SECRET_KEY && !(token && (await isHuman(env.TURNSTILE_SECRET_KEY, token)))) {
      return res.status(403).json({ ok: false, error: "Human verification failed" });
    }

    let stored = false;
    const base = env.SUPABASE_URL ?? env.PUBLIC_SUPABASE_URL;
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    if (base && key) {
      const insert = (row: object) =>
        fetch(`${base}/rest/v1/audits`, {
          method: "POST",
          headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(row),
        });
      const { plan, audit_output, ...core } = lead;
      let saved = await insert({ ...core, plan, audit_output, turnstile_token: "verified" });
      // The table may predate the plan and audit_output columns; never lose a lead over that.
      if (saved.status === 400) saved = await insert({ ...core, turnstile_token: "verified" });
      stored = saved.ok;
      if (!stored) console.error("lead insert failed", saved.status, await saved.text());
    }

    let notified = false;
    if (env.BREVO_API_KEY && env.LEAD_NOTIFY_EMAIL && env.LEAD_FROM_EMAIL) {
      const mail = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: { "api-key": env.BREVO_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          sender: { name: "Narrowband leads", email: env.LEAD_FROM_EMAIL },
          to: [{ email: env.LEAD_NOTIFY_EMAIL }],
          ...(lead.email && /^[^\s@]+@[^\s@]+$/.test(lead.email) ? { replyTo: { email: lead.email } } : {}),
          subject: `New ${lead.plan} lead: ${lead.servers}, ${lead.client}`,
          textContent: Object.entries(lead)
            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : (v ?? "")}`)
            .join("\n"),
        }),
      });
      notified = mail.ok;
      if (!notified) console.error("lead email failed", mail.status, await mail.text());
    }

    // stored=false tells the page to save the lead itself.
    return res.status(200).json({ ok: true, stored, notified });
  } catch (err) {
    console.error("lead handler failed", err);
    return res.status(502).json({ ok: false, error: "Could not process the request" });
  }
}
