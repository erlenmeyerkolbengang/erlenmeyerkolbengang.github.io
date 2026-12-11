# Einladungssystem / Bewerbungen

Die öffentliche GitHub-Pages-Seite bleibt statisch. Einladungscode-Prüfung und Bewerbungsspeicherung laufen ausschließlich über die Supabase Edge Function `invite-application`.

## Einmalige Einrichtung

1. Ein Supabase-Projekt anlegen und den **Project Ref** sowie die Projekt-URL bereithalten. Die Edge Function verwendet den von Supabase bereitgestellten serverseitigen `SUPABASE_SERVICE_ROLE_KEY`-Umgebungswert; diesen niemals in GitHub oder im Browser hinterlegen.
2. Supabase CLI installieren und anmelden.
3. Im Repository-Ordner ausführen:

   ```sh
   supabase login
   supabase link --project-ref <PROJECT-REF>
   supabase db push
   ```

4. Einen neuen, zufälligen Einladungscode erzeugen. Den alten Code aus der öffentlichen Git-Historie **nicht** wiederverwenden. Beispiel für macOS/Linux:

   ```sh
   INVITE_CODE="$(openssl rand -hex 16)"
   printf 'Neuer Einladungscode: %s\\n' "$INVITE_CODE"
   printf 'SHA-256: '
   printf '%s' "$INVITE_CODE" | shasum -a 256 | awk '{print $1}'
   ```

   Den Code sicher aufbewahren und nur an eingeladene Personen weitergeben. Den SHA-256-Wert als `INVITE_CODE_SHA256` speichern.

5. Geheimnisse setzen. `RATE_LIMIT_SALT` muss ein eigener zufälliger Wert sein:

   ```sh
   supabase secrets set INVITE_CODE_SHA256=<SHA256-HASH>
   # Optional: eigener Salt für die IP-Hashbildung
   supabase secrets set RATE_LIMIT_SALT="$(openssl rand -hex 32)"
   ```

   Den Service-Role-Key niemals in `index.html`, GitHub Actions-Logs oder andere öffentliche Dateien schreiben.

6. Funktion bereitstellen:

   ```sh
   supabase functions deploy invite-application
   ```

7. Die Supabase Function URL in `index.html` in `CONFIG.inviteApiUrl` eintragen:

   `https://<PROJECT-REF>.supabase.co/functions/v1/invite-application`

8. GitHub Pages neu bereitstellen und alle Tests ausführen.

## Sicherheitsverhalten

- Der Einladungscode wird ausschließlich serverseitig geprüft. Der Browser sendet den öffentlichen Supabase-Publishable-Key im `apikey`-Header; er ist kein Geheimnis und gewährt wegen der RLS-/GRANT-Konfiguration keinen Zugriff auf private Tabellen.
- Der alte, im früheren Frontend veröffentlichte Einladungscode ist nicht mehr gültig.
- Pro Client-IP-Hash sind maximal 8 Prüfversuche je 15-Minuten-Fenster erlaubt. Die Funktion bevorzugt `cf-connecting-ip`, verwendet ersatzweise `x-real-ip` und lehnt Anfragen ohne zuordenbare IP ab. `RATE_LIMIT_SALT` ist optional; ohne eigenen Salt wird der serverseitige Service-Role-Key zur Hashbildung verwendet.
- Abgelaufene Einladungs-Tokens und alte Rate-Limit-Einträge werden automatisch bereinigt.
- Das Einladungsformular verwendet auch ohne JavaScript keine GET-Übermittlung, damit der Code nicht in der URL landet.
- Nach erfolgreicher Prüfung wird ein zufälliges Token mit 15 Minuten Gültigkeit ausgestellt.
- Das Token wird beim Absenden serverseitig einmalig verbraucht. Ein erneutes Absenden mit demselben Token wird abgewiesen.
- Bewerbungen liegen in `gang_applications`. Die Tabellen haben aktivierte Row Level Security und keine Policies für Browser-Nutzer. Nur die Edge Function mit Service-Role-Key kann schreiben.
- E-Mail-Benachrichtigungen sind noch nicht aktiviert. Bewerbungen können im Supabase-Dashboard unter **Table Editor → gang_applications** eingesehen werden.

## Vor dem Livebetrieb prüfen

- Function URL in `CONFIG.inviteApiUrl` gesetzt.
- Supabase-Migration erfolgreich angewendet.
- Secrets korrekt gesetzt.
- Falscher Code wird abgewiesen.
- Richtiger Code stellt Token aus.
- Bewerbung mit gültigem Token wird gespeichert.
- Token kann nicht ein zweites Mal verwendet werden.
- Token läuft nach 15 Minuten ab.
- Datenbanktabellen sind nicht öffentlich lesbar.


## Mitgliederbereich

Die Datei `mitglieder.html` ist öffentlich auslieferbar, enthält aber keine privaten Mitgliedsinhalte. Sie lädt interne Mitteilungen ausschließlich aus Supabase; Row Level Security lässt nur aktive Mitglieder lesen.

1. In Supabase Auth **öffentliche Registrierungen deaktivieren**. Mitgliederkonten erst nach Prüfung einer Bewerbung im Supabase-Dashboard einladen/anlegen.
2. Nach Anlage eines Auth-Benutzers dessen UUID in `member_access.user_id` mit `active = true` eintragen. Das kann im Table Editor erfolgen. Bei Austritt `active = false` setzen oder den Datensatz löschen.
3. In `mitglieder.html` `CONFIG.supabaseUrl` und `CONFIG.supabasePublishableKey` eintragen. Der Publishable Key darf im Browser stehen; der Service-Role-Key niemals.
4. Interne Inhalte ausschließlich in `member_announcements` speichern. Niemals vertrauliche Inhalte in HTML, JavaScript, GitHub-Dateien oder statische Assets legen: GitHub Pages liefert diese öffentlich aus.
5. Supabase Auth → URL Configuration: die GitHub-Pages-Adresse des Mitgliederbereichs als erlaubte Redirect-URL hinzufügen.

Der Einladungscode gibt nur die Möglichkeit, eine Bewerbung einzureichen. Er ist **kein** Login und schaltet nicht automatisch einen Mitgliederaccount frei. Die Freischaltung erfolgt nach Prüfung durch einen Administrator.

## Datenschutz und rechtlicher Betrieb

Die Tabelle enthält Name, E-Mail-Adresse und Bewerbungsangaben. Zugriff im Supabase-Dashboard muss auf die zuständigen Personen begrenzt werden. Vor dem Livebetrieb sind insbesondere Datenschutzhinweise, Rechtsgrundlage und Zweck der Verarbeitung, Löschfristen, Betroffenenrechte sowie Supabase-Auftragsverarbeitung zu klären. Die technische Umsetzung ersetzt keine rechtliche Prüfung.
