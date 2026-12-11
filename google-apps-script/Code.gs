/**
 * Erlenmeyerkolben Gang – Versand des digitalen Mitgliedsausweises
 *
 * Bereitstellung:
 * - Als Web-App ausführen: Ich
 * - Zugriff: Jeder
 * - Script Property GANG_MAIL_SECRET muss exakt APPS_SCRIPT_SECRET
 *   in Supabase entsprechen.
 *
 * Niemals den geheimen Wert in diese Datei oder in GitHub schreiben.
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

    if (payload.action !== "sendMemberCard") {
      return jsonResponse({ success: false, error: "Unbekannte Aktion." });
    }

    const fullName = clean(payload.fullName, 120);
    const alias = clean(payload.alias, 80);
    const email = clean(payload.email, 254);
    const memberNumber = clean(payload.memberNumber, 40);
    const approvedAt = clean(payload.approvedAt, 80);

    if (!fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        !/^EKG-2026-[A-F0-9]{8}$/.test(memberNumber)) {
      return jsonResponse({ success: false, error: "Ungültige Mitgliedsdaten." });
    }

    const dateText = approvedAt ? Utilities.formatDate(new Date(approvedAt), Session.getScriptTimeZone(), "dd.MM.yyyy") : Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd.MM.yyyy");
    const safeName = escapeHtml(fullName);
    const safeAlias = escapeHtml(alias || "Mitglied");
    const safeNumber = escapeHtml(memberNumber);

    const plainBody =
      "Willkommen in der Erlenmeyerkolben Gang, " + fullName + "!\n\n" +
      "Dein Beitritt wurde bestätigt. Dein digitaler Mitgliedsausweis:\n\n" +
      "ERLENMEYERKOLBEN GANG\n" +
      "MITGLIEDSAUSWEIS\n" +
      "Name: " + fullName + "\n" +
      "Gang-Alias: " + (alias || "—") + "\n" +
      "Mitgliedsnummer: " + memberNumber + "\n" +
      "Aufgenommen am: " + dateText + "\n\n" +
      "Eine Form. Eine Gang. Mehrere Kolben.";

    const htmlBody =
      '<div style="margin:0;padding:32px 12px;background:#080808;font-family:Arial,sans-serif;color:#f5f5f3">' +
        '<div style="max-width:560px;margin:0 auto">' +
          '<div style="font-size:11px;letter-spacing:3px;color:#999;margin:0 0 16px">ERLENMEYERKOLBEN GANG / EST. 2026</div>' +
          '<div style="border:1px solid #666;background:#111;padding:30px">' +
            '<div style="font-size:10px;letter-spacing:3px;color:#999">OFFIZIELLES MITGLIEDSDOKUMENT</div>' +
            '<div style="font-family:Georgia,serif;font-size:34px;line-height:1.1;margin:18px 0 8px">Mitgliedsausweis</div>' +
            '<div style="height:1px;background:#444;margin:22px 0"></div>' +
            '<div style="font-size:10px;letter-spacing:2px;color:#999">NAME</div>' +
            '<div style="font-family:Georgia,serif;font-size:25px;margin:5px 0 18px">' + safeName + '</div>' +
            '<div style="font-size:10px;letter-spacing:2px;color:#999">GANG-ALIAS</div>' +
            '<div style="font-size:16px;margin:5px 0 18px">' + safeAlias + '</div>' +
            '<div style="display:flex;gap:24px;flex-wrap:wrap;border-top:1px solid #444;padding-top:18px">' +
              '<div><div style="font-size:10px;letter-spacing:2px;color:#999">MITGLIEDSNUMMER</div><div style="font-family:monospace;font-size:16px;margin-top:6px">' + safeNumber + '</div></div>' +
              '<div><div style="font-size:10px;letter-spacing:2px;color:#999">AUFGENOMMEN AM</div><div style="font-size:16px;margin-top:6px">' + dateText + '</div></div>' +
            '</div>' +
            '<div style="height:1px;background:#444;margin:22px 0 16px"></div>' +
            '<div style="font-family:Georgia,serif;font-size:17px;color:#ddd">Eine Form. Eine Gang. Mehrere Kolben.</div>' +
          '</div>' +
          '<div style="font-size:11px;line-height:1.6;color:#777;margin-top:16px">Dieser digitale Ausweis bestätigt die Aufnahme in die Erlenmeyerkolben Gang.</div>' +
        '</div>' +
      '</div>';

    MailApp.sendEmail({
      to: email,
      subject: "Dein Mitgliedsausweis – Erlenmeyerkolben Gang",
      body: plainBody,
      htmlBody: htmlBody,
      name: "Erlenmeyerkolben Gang"
    });

    return jsonResponse({ success: true });
  } catch (error) {
    console.error("Member card email failed:", error && error.message ? error.message : "unknown error");
    return jsonResponse({ success: false, error: "Mitgliedsausweis konnte nicht versendet werden." });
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
  return ContentService.createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
