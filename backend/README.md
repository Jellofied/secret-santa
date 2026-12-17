# Secret Santa — Google Apps Script backend

Container-bound Apps Script backend for the Secret Santa site. It stores the participant roster and phase in a Google Sheet, exposes a small JSON API through `ContentService`, and gives the organiser a custom **Secret Santa** menu for closing sign-ups, drawing matches, and revealing them.

## Files

- `Code.gs` — web API (`doGet`/`doPost`), sheet setup, organiser menu, pure logic, and Node test exports.
- `appsscript.json` — V8 manifest with web-app settings (`USER_DEPLOYING`, `ANYONE_ANONYMOUS`) and explicit scopes.
- `README.md` — this file.
- `test.js` — dependency-free Node tests with fake Sheets/lock/ContentService.

## 1. Create the Sheet and script

1. Create a new blank Google Sheet.
2. Open **Extensions → Apps Script**. Replace the placeholder `Code.gs` with `backend/Code.gs`.
3. In **Project Settings**, enable **Show `appsscript.json` manifest file in editor**, then replace `appsscript.json` with `backend/appsscript.json`.
4. Save the project and reload the Google Sheet.
5. Click **Secret Santa → Setup / repair sheet** and approve the authorization prompt. This creates the `Participants` and `Config` tabs, headers, defaults, and light formatting. A first API request also auto-creates anything missing.
6. If the **Secret Santa** menu is not visible yet, reload the Sheet once more.

`Setup / repair sheet` and first-request setup only add what is missing; they do not clear existing participant rows or edited Config values. Avoid renaming the `Participants`/`Config` tabs or the participant header row. Setup also removes an empty default `Sheet1` and keeps `Participants` as the first tab, so submitted names are visible as soon as the spreadsheet opens.

## 2. Deploy the web app

1. In Apps Script, choose **Deploy → New deployment → Web app**.
2. Set **Execute as** to **Me** (`USER_DEPLOYING`) and **Who has access** to **Anyone** (`ANYONE_ANONYMOUS`).
3. Click **Deploy**, approve access if prompted, and copy the Web app URL ending in `/exec`.
4. Use that `/exec` URL as the site’s API base.

After changing `Code.gs` or `appsscript.json`, use **Deploy → Manage deployments → Edit (pencil) → New version → Deploy** so the existing `/exec` URL picks up the changes. Re-authorize if scopes changed.

### Scopes

The manifest explicitly lists two scopes:

- `https://www.googleapis.com/auth/spreadsheets.currentonly` — read/write access to the bound spreadsheet only. For a **container-bound** web app executing as the deployer (`USER_DEPLOYING`), `SpreadsheetApp.getActiveSpreadsheet()` resolves to the bound spreadsheet, so this narrower scope is sufficient. Only switch to `https://www.googleapis.com/auth/spreadsheets` if you convert the project to a standalone script or need `openById`/other spreadsheets.
- `https://www.googleapis.com/auth/script.container.ui` — required by `SpreadsheetApp.getUi()` for the `onOpen` custom menu and organiser alerts. Explicit `oauthScopes` replace automatic detection, so this must be listed even though only the organiser (not web visitors) uses the UI.

No Drive, Gmail, or URL-fetch scopes are requested. `ContentService`, `LockService`, and `console` need no additional scope.

### Calling the API

Use `GET` for status and `POST` with a plain-text JSON body for everything else. The `text/plain` content type avoids a CORS preflight:

```http
GET <WEB_APP_URL>?action=status
```

```http
POST <WEB_APP_URL>
Content-Type: text/plain;charset=utf-8

{"action":"register","name":"Asha Rao","hobbies":"Books and tea"}
```

```http
POST <WEB_APP_URL>
Content-Type: text/plain;charset=utf-8

{"action":"reveal","name":"Asha Rao"}
```

Responses are always JSON (`application/json`, HTTP 200) from `ContentService`:

- `status`: `{ ok:true, phase, config:{ revealLabel, instructions, waitingCopy, closedCopy } }`
- `register`: `{ ok:true, firstName, updated }`, or `INVALID` with `fields`, or `CLOSED` with `phase`. `name` and `hobbies` are required; legacy `email` is optional and ignored if malformed. A repeat with the same name (case-insensitive) updates that row.
- `reveal`: `{ ok:true, recipientName, recipientInterests, revealLabel, instructions }` (looks up the giver by `name`, case-insensitive; `email` is still accepted for older clients), or `INVALID`/`NOT_REVEALED`/`NOT_FOUND`/`PENDING`. Duplicate names return an `INVALID` message asking the organiser to check the list.
- Unknown action or malformed JSON: `{ ok:false, code:"INVALID", message }`
- Unexpected server error: `{ ok:false, code:"ERROR", message:"Something went wrong. Please try again." }`; details go to `console.error`, never to the client.

`POST {"action":"status"}` is also accepted. `GET` only serves `status`. The API never returns the roster or any participant email; the recipient’s interests come back only to the giver who drew them.

## 3. Sheet layout and Config

`Participants` columns:

`Timestamp` | `Name` | `Email` (legacy, optional) | `Hobbies & Gift Preferences` | `Assigned To` | `Assigned Email` (legacy, optional) | `Updated At` | `Revealed At`

- New sign-ups only ask for `Name` and `Hobbies & Gift Preferences`; the `Email` column is kept for older rows/API clients and is blank for new participants.
- Registering again with the same name (case-insensitive, whitespace-normalised) updates `Name`, `Hobbies & Gift Preferences`, and `Updated At` on the existing row and does not touch assignments or `Revealed At`. If a legacy email is supplied, it is matched first and stored only on new rows.
- `Assigned To` is the recipient’s name; `Assigned Email` is filled when the recipient has a legacy email. `Revealed At` is stamped when that participant successfully looks up their match.

`Config` is key/value in columns A:B:

| Key | Default |
| --- | --- |
| `PHASE` | `signup` (`signup` / `closed` / `reveal`) |
| `REVEAL_LABEL` | `You are buying for` |
| `INSTRUCTION_1` | `₹500 max — don't go over` |
| `INSTRUCTION_2` | `Keep your Santa secret` |
| `INSTRUCTION_3` | `Wrap it for exchange day` |
| `WAITING_COPY` | `Your details are saved. Check back soon to see who you're buying for.` |
| `CLOSED_COPY` | `Matches are being wrapped — check back shortly.` |

Edits to values (including copy and instructions) are preserved. If a key row is missing or blank, response defaults are used, and setup/first request appends any missing key rows. The old default label `You're buying for` is migrated once to `You are buying for`. Invalid `PHASE` values fall back to `signup`. The API exposes only the public copy/label/instructions, never `PHASE` editing.

## 4. Organiser workflow

All organiser actions live in **Secret Santa** in the Sheet menu and are **not** reachable through `doGet`/`doPost`.

1. **Sign-ups open** — default `PHASE=signup`. Participants register via the site.
2. **Close sign-ups & draw matches** - asks for confirmation, requires at least 2 complete participants (each with a name; email is not required), and draws a random derangement so nobody gets themselves. It writes `Assigned To` / `Assigned Email` (blank when the recipient has no email), clears every `Revealed At`, sets `PHASE=reveal`, and shows a confirmation alert. Re-running it replaces existing matches and clears reveal timestamps.
3. **Close sign-ups only** — sets `PHASE=closed`; existing matches, if any, are kept.
4. **Show reveal page** — sets `PHASE=reveal` only if at least one assignment exists; otherwise it alerts that you need to draw first. Useful after “Close sign-ups only”.
5. **Reopen sign-ups (reset draw)** — asks for confirmation, clears all assignments and `Revealed At`, and sets `PHASE=signup`. Participant rows and their details stay.
6. **Setup / repair sheet** — recreates missing tabs/headers/defaults and re-applies header freeze, bold headers, and column widths without wiping data.

Incomplete participant rows (missing name) are skipped by the draw; a missing email does not exclude anyone. The draw takes the script lock, and registration/reveal writes are serialized with `LockService.getScriptLock()`.

## 5. Export to Excel

In the Google Sheet, use **File → Download → Microsoft Excel (.xlsx)**. This downloads the whole spreadsheet (both `Participants` and `Config`) as an `.xlsx` snapshot for offline backup or sharing. Re-download after new sign-ups or a draw; the exported file is not linked to the live Sheet.

## 6. Local tests

From the repository root:

```bash
node backend/test.js
```

No dependencies are required. The suite covers derangement sizes 2–40 (30 trials each, plus seeded RNG and forced rejection), email/registration validation and boundaries, Config parsing and legacy-label migration, routing with fake handlers (including malformed JSON and blocked organiser actions), sheet-backed status/register/name-reveal/draw/reset/publish flows with in-memory fakes, sheet tidy-up, lock release on errors, and `doGet`/`doPost` JSON/error behaviour with fake Apps Script globals.

## Notes and limits

- Reveal is name-entry based, not authenticated: anyone who knows a participant’s signup name can look up that participant’s match while `PHASE=reveal`. This matches the API contract; don’t publish the participant list. Duplicate names are rejected at lookup, so ask participants to use the same full name they signed up with.
- The web app runs as the deploying account and is publicly reachable, so anyone with the `/exec` URL can call `register`/`reveal`/`status` (subject to phase and validation). Keep the URL with the site and archive the deployment when the exchange is done.
- Automated tests run in Node against fakes; they do not exercise a live Google deployment. If you change sheet names/columns, update both the code and tests.
