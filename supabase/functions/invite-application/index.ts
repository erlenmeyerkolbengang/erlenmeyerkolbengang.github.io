import { createSupabaseContext } from "npm:@supabase/server@1";

const SITE_ORIGIN = "https://erlenmeyerkolbengang.github.io";
const corsHeaders = {
  "Access-Control-Allow-Origin": SITE_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function getClientIp(req: Request): string | null {
  const cloudflareIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cloudflareIp && cloudflareIp.length <= 64) return cloudflareIp;
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length <= 64) return realIp;
  return null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] ?? char);
}

async function sendApplicationNotification(application: {
  fullName: string; alias: string; email: string; reason: string; favorite: string;
}): Promise<boolean> {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("RESEND_FROM_EMAIL");
  if (!apiKey || !from) {
    console.error("Application stored; email notification is not configured (missing RESEND_API_KEY or RESEND_FROM_EMAIL).");
    return false;
  }

  const fullName = escapeHtml(application.fullName);
  const alias = escapeHtml(application.alias || "—");
  const email = escapeHtml(application.email);
  const reason = escapeHtml(application.reason).replace(/\n/g, "<br>");
  const favorite = escapeHtml(application.favorite || "—");

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: ["kiel_malte@gmx.de"],
        reply_to: application.email,
        subject: "Neue Bewerbung – Erlenmeyerkolben Gang",
        html: `<h2>Neue Mitgliedschaftsbewerbung</h2><p><strong>Name:</strong> ${fullName}</p><p><strong>Gang-Alias:</strong> ${alias}</p><p><strong>E-Mail:</strong> ${email}</p><p><strong>Lieblings-Erlenmeyerkolben:</strong> ${favorite}</p><p><strong>Begründung:</strong><br>${reason}</p>`,
        text: `Neue Mitgliedschaftsbewerbung\nName: ${application.fullName}\nGang-Alias: ${application.alias || "—"}\nE-Mail: ${application.email}\nLieblings-Erlenmeyerkolben: ${application.favorite || "—"}\nBegründung:\n${application.reason}`,
      }),
    });
    if (!response.ok) {
      const errorText = await response.text();
      console.error("Resend rejected application notification:", response.status, errorText.slice(0, 500));
      return false;
    }
    return true;
  } catch (error) {
    console.error("Application notification request failed:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    if (req.headers.get("origin") !== SITE_ORIGIN) return new Response("Forbidden", { status: 403 });
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") return json({ error: "Methode nicht erlaubt." }, 405);
  if (req.headers.get("origin") !== SITE_ORIGIN) return json({ error: "Ungueltige Herkunft." }, 403);

  let body: Record<string, unknown>;
  try {
    const rawBody = await req.text();
    if (rawBody.length > 12_000) return json({ error: "Die Anfrage ist zu gross." }, 413);
    body = JSON.parse(rawBody);
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Ungueltige Anfrage." }, 400);
  } catch {
    return json({ error: "Ungueltige Anfrage." }, 400);
  }

  const { data: context, error: authError } = await createSupabaseContext(req, { auth: "publishable" });
  if (authError || !context) return json({ error: "Ungueltiger API-Schluessel." }, authError?.status ?? 401);
  const supabase = context.supabaseAdmin;

  if (body.action === "verify") {
    const code = clean(body.code, 100);
    if (!code) return json({ error: "Bitte gib einen Einladungscode ein." }, 400);

    const inviteCodeHash = (Deno.env.get("INVITE_CODE_SHA256") ?? "").toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(inviteCodeHash)) return json({ error: "Der Einladungsdienst ist noch nicht eingerichtet." }, 503);

    const clientIp = getClientIp(req);
    if (!clientIp) return json({ error: "Die Anfrage konnte nicht sicher zugeordnet werden. Bitte versuche es spaeter erneut." }, 503);
    const rateLimitSalt = Deno.env.get("RATE_LIMIT_SALT") ?? inviteCodeHash;
    const ipHash = await sha256(clientIp + ":" + rateLimitSalt);
    const { data: allowed, error: rateError } = await supabase.rpc("consume_invite_attempt", { p_ip_hash: ipHash });
    if (rateError || allowed !== true) return json({ error: "Zu viele Versuche. Bitte warte 15 Minuten." }, 429);

    const suppliedHash = await sha256(code);
    if (!safeEqual(suppliedHash, inviteCodeHash)) {
      return json({ error: "Der Code stimmt leider nicht. Frag ein Mitglied nach dem aktuellen Einladungscode." }, 403);
    }

    await supabase.from("invite_tokens").delete()
      .lt("expires_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString());

    const tokenBytes = crypto.getRandomValues(new Uint8Array(32));
    const token = [...tokenBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    const tokenHash = await sha256(token);
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
    const { error: insertError } = await supabase.from("invite_tokens").insert({ token_hash: tokenHash, expires_at: expiresAt });
    if (insertError) return json({ error: "Freischaltung momentan nicht moeglich." }, 500);
    return json({ token, expiresAt });
  }

  if (body.action === "submit") {
    const token = clean(body.token, 128);
    const fullName = clean(body.fullName, 120);
    const alias = clean(body.alias, 80);
    const email = clean(body.email, 254);
    const reason = clean(body.reason, 3000);
    const favorite = clean(body.favorite, 200);

    if (!/^[a-f0-9]{64}$/.test(token) || !fullName ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || reason.length < 10) {
      return json({ error: "Bitte pruefe deine Angaben." }, 400);
    }

    const { data: accepted, error: submitError } = await supabase.rpc("submit_invited_application", {
      p_token_hash: await sha256(token),
      p_full_name: fullName,
      p_alias: alias,
      p_email: email,
      p_reason: reason,
      p_favorite: favorite,
    });
    if (submitError) {
      console.error("Application database insert failed:", submitError.message);
      return json({ error: "Dein Antrag konnte nicht gespeichert werden." }, 500);
    }
    if (accepted !== true) return json({ error: "Deine Freischaltung ist abgelaufen oder wurde bereits verwendet. Bitte gib den Code erneut ein." }, 403);

    const emailSent = await sendApplicationNotification({ fullName, alias, email, reason, favorite });
    return json({ success: true, emailSent });
  }

  return json({ error: "Unbekannte Aktion." }, 400);
});
