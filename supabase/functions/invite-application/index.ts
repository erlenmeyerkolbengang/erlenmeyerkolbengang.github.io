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

async function sendMemberCard(member: {
  fullName: string; alias: string; email: string; memberNumber: string; approvedAt: string;
}): Promise<boolean> {
  const scriptUrl = Deno.env.get("APPS_SCRIPT_URL");
  const scriptSecret = Deno.env.get("APPS_SCRIPT_SECRET");
  let validScriptUrl = false;
  try {
    const parsed = new URL(scriptUrl || "");
    validScriptUrl = parsed.protocol === "https:" && parsed.hostname === "script.google.com" &&
      /^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(parsed.pathname);
  } catch { /* invalid URL */ }
  if (!scriptUrl || !scriptSecret || !validScriptUrl) {
    console.error("Member approved; Google Apps Script card delivery is not configured.");
    return false;
  }
  try {
    const response = await fetch(scriptUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "sendMemberCard", secret: scriptSecret, ...member }),
      redirect: "follow",
      signal: AbortSignal.timeout(12000),
    });
    const responseText = await response.text();
    let result: { success?: boolean } = {};
    try { result = JSON.parse(responseText); } catch { /* non-JSON response */ }
    if (!response.ok || result.success !== true) {
      console.error("Google Apps Script rejected member card:", response.status, responseText.slice(0, 300));
      return false;
    }
    return true;
  } catch (error) {
    console.error("Member card delivery failed:", error instanceof Error ? error.message : "unknown error");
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

  if (body.action === "approve") {
    const approvalToken = clean(body.approvalToken, 128);
    if (!/^[a-f0-9]{64}$/.test(approvalToken)) return json({ error: "Ungültiger Freigabelink." }, 400);
    const tokenHash = await sha256(approvalToken);
    const { data: member, error: previewError } = await supabase.rpc("preview_gang_application_approval", {
      p_token_hash: tokenHash,
    });
    if (previewError) {
      console.error("Application approval preview failed:", previewError.message);
      return json({ error: "Die Bewerbung konnte nicht geprüft werden." }, 500);
    }
    if (!member || member.success !== true) return json({ error: member?.error || "Der Freigabelink ist ungültig oder wurde bereits verwendet." }, 403);

    const emailSent = await sendMemberCard({
      fullName: member.fullName,
      alias: member.alias || "",
      email: member.email,
      memberNumber: member.memberNumber,
      approvedAt: member.approvedAt,
    });
    if (!emailSent) return json({ error: "Der Ausweis konnte nicht versendet werden. Die Bewerbung bleibt offen. Bitte prüfe die Mailkonfiguration und versuche es erneut." }, 502);

    const { data: approved, error: approvalError } = await supabase.rpc("approve_gang_application", {
      p_token_hash: tokenHash,
    });
    if (approvalError) {
      console.error("Application approval finalization failed:", approvalError.message);
      return json({ error: "Die Ausweis-E-Mail wurde versendet, aber die Freigabe konnte nicht abschließend gespeichert werden. Bitte prüfe den Mitgliederstatus." }, 500);
    }
    if (!approved || approved.success !== true) return json({ error: approved?.error || "Die Freigabe konnte nicht abgeschlossen werden." }, 409);
    return json({ success: true, emailSent: true, memberNumber: approved.memberNumber });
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

    const approvalBytes = crypto.getRandomValues(new Uint8Array(32));
    const approvalToken = [...approvalBytes].map((b) => b.toString(16).padStart(2, "0")).join("");
    const approvalTokenHash = await sha256(approvalToken);
    const { data: applicationId, error: submitError } = await supabase.rpc("submit_invited_application_v2", {
      p_token_hash: await sha256(token),
      p_full_name: fullName,
      p_alias: alias,
      p_email: email,
      p_reason: reason,
      p_favorite: favorite,
      p_approval_token_hash: approvalTokenHash,
    });
    if (submitError) {
      console.error("Application database insert failed:", submitError.message);
      return json({ error: "Dein Antrag konnte nicht gespeichert werden." }, 500);
    }
    if (typeof applicationId !== "string") return json({ error: "Deine Freischaltung ist abgelaufen oder wurde bereits verwendet. Bitte gib den Code erneut ein." }, 403);
    return json({ success: true, applicationId, approvalToken });
  }

  return json({ error: "Unbekannte Aktion." }, 400);
});
