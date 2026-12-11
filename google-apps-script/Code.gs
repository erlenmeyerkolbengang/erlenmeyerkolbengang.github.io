/**
 * Erlenmeyerkolben Gang – sichere Mail-Benachrichtigung
 *
 * Einrichtung:
 * 1. Apps Script als Web-App bereitstellen (Ausführen als: Ich; Zugriff: Jeder).
 * 2. In Projekteinstellungen > Script Properties die Eigenschaft
 *    GANG_MAIL_SECRET mit einem eigenen langen Zufallswert (mind. 32 Zeichen) anlegen.
 * 3. Dieselbe Zeichenfolge in Supabase als Edge-Function-Secret
 *    APPS_SCRIPT_SECRET hinterlegen.
 *
 * Der geheime Wert darf niemals in Website-Code oder GitHub eingetragen werden.
 */

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "";
    if (!raw || raw.length > 12000) {
      return jsonResponse({ success: false, error: "Ungültige Anfrage." });
    }

    const payload = JSON.parse(raw);
    const expectedSecret = PropertiesService.getScriptProperties().getProperty("GANG_MAIL_SECRET");
    const suppliedSecret = typeof payload.secret === "string" ? payload.secret : "";

    if (!expectedSecret || expectedSecret.length < 32 || !constantTimeEquals(suppliedSecret, expectedSecret)) {
      return jsonResponse({ success: false, error: "Nicht autorisiert." });
    }

    const fullName = clean(payload.fullName, 120);
    const alias = clean(payload.alias, 80);
    const email = clean(payload.email, 254);
    const reason = clean(payload.reason, 3000);
    const favorite = clean(payload.favorite, 200);

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || reason.length < 10) {
      return jsonResponse({ success: false, error: "Ungültige Bewerbungsdaten." });
    }

    const plainBody =
      "Neue Mitgliedschaftsbewerbung – Erlenmeyerkolben Gang\n\n" +
      "Name: " + fullName + "\n" +
      "Gang-Alias: " + (alias || "—") + "\n" +
      "E-Mail: " + email + "\n" +
      "Lieblings-Erlenmeyerkolben: " + (favorite || "—") + "\n\n" +
      "Begründung:\n" + reason;

    const htmlBody =
      "<h2>Neue Mitgliedschaftsbewerbung</h2>" +
      "<p><strong>Name:</strong> " + escapeHtml(fullName) + "</p>" +
      "<p><strong>Gang-Alias:</strong> " + escapeHtml(alias || "—") + "</p>" +
      "<p><strong>E-Mail:</strong> " + escapeHtml(email) + "</p>" +
      "<p><strong>Lieblings-Erlenmeyerkolben:</strong> " + escapeHtml(favorite || "—") + "</p>" +
      "<p><strong>Begründung:</strong><br>" + escapeHtml(reason).replace(/\n/g, "<br>") + "</p>";

    MailApp.sendEmail({
      to: "kiel_malte@gmx.de",
      subject: "Neue Bewerbung – Erlenmeyerkolben Gang",
      body: plainBody,
      htmlBody: htmlBody,
      replyTo: email,
      name: "Erlenmeyerkolben Gang"
    });

    return jsonResponse({ success: true });
  } catch (error) {
    console.error("Mail notification failed:", error && error.message ? error.message : "unknown error");
    return jsonResponse({ success: false, error: "E-Mail konnte nicht versendet werden." });
  }
}

function clean(value, maxLength) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, function (char) {
    return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char];
  });
}

function constantTimeEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return difference === 0;
}

function jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
