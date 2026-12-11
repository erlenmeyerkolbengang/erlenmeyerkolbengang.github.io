# Einladungssystem / Bewerbungen

Die öffentliche GitHub-Pages-Seite bleibt statisch. Die Einladung und das Speichern von Bewerbungen laufen ausschließlich über die Supabase Edge Function `invite-application`.

## Vor dem Aktivieren

1. Ein Supabase-Projekt anlegen.
2. Die Migration `supabase/migrations/202612110001_invite_applications.sql` im Supabase SQL Editor ausführen.
3. In Supabase unter Edge Functions die Funktion `invite-application` deployen.
4. Folgende Edge-Function-Secrets setzen:
   - `INVITE_CODE_SHA256`: SHA-256-Hash des NEUEN Einladungscodes (64 Hex-Zeichen). Den alten Code aus der Git-Historie nicht wiederverwenden.
   - `RATE_LIMIT_SALT`: zufälliger geheimer Wert, mindestens 32 zufällige Bytes.
   - `SUPABASE_URL` und `SUPABASE_SERVICE_ROLE_KEY`: die Supabase-Projektwerte. Den Service-Role-Key niemals in die Website oder ins Repository schreiben.
5. Die Projekt-URL in `index.html` in `CONFIG.inviteApiUrl` als vollständige Function-URL eintragen:
   `https://<PROJECT-REF>.supabase.co/functions/v1/invite-application`
6. GitHub Pages neu bereitstellen und beide Abläufe testen: falscher Code, richtiger Code, gültige Bewerbung, wiederverwendeter Token und abgelaufener Token.

## Verhalten

- Der Einladungscode wird nur serverseitig geprüft.
- Pro IP-Hash sind maximal 8 Prüfversuche je 15-Minuten-Fenster erlaubt.
- Erfolgreiche Prüfung stellt ein zufälliges 15-Minuten-Token aus.
- Das Token wird beim Absenden serverseitig einmalig verbraucht.
- Bewerbungen liegen in einer Tabelle ohne öffentliche RLS-Policies. Nur die Edge Function mit Service-Role-Key kann schreiben/lesen.
- E-Mail-Benachrichtigungen sind noch nicht aktiviert. Bewerbungen können im Supabase-Dashboard unter Table Editor → `gang_applications` eingesehen werden.

## Datenschutz / Betrieb

Die Tabelle enthält Name, E-Mail und Bewerbungsangaben. Zugriff im Supabase-Dashboard sollte auf die tatsächlich zuständigen Betreiber begrenzt werden. Löschfristen, Auskunfts-/Löschanfragen, Datenschutzhinweise und die Rolle von Supabase als Auftragsverarbeiter müssen vor dem Livebetrieb geklärt werden. Die technische Umsetzung ersetzt keine rechtliche Prüfung.
