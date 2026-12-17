# Secret Santa

A mobile-first festive site built on a 390 x 845 (9:19.5) stage.

- Live card reveal: https://jellofied.github.io/secret-santa/
- Live Secret Santa (shared link): https://jellofied.github.io/secret-santa/secret-santa.html
- Green sign-up preview: https://jellofied.github.io/secret-santa/secret-santa.html?theme=green

- **Card reveal** (`index.html`) - an oxblood tiled wall, a red post box and a cream sheet that slides out when tapped to reveal **Joel**.
- **Secret Santa** (`secret-santa.html`) - one shared link for the whole exchange:
  - **Sign-up phase:** participants submit their name, email and gift preferences/hobbies. Two colour variants are available for the sign-up page: red (default) and green (`secret-santa.html?theme=green`). Submit shows a short waiting confirmation; submitting again with the same email updates the existing entry.
  - **Closed phase:** displays a waiting message while the organiser prepares the draw.
  - **Reveal phase:** the same link switches to the reveal screen (always oxblood red). It recognises a saved email or asks for the email used at sign-up, then the sheet slides out with "You're buying for", the recipient's name and the short gift instructions - all printed on the sheet. A small Back button returns to the email prompt.

## Live setup

- Front end: GitHub Pages (static files in this repo).
- Backend: Google Apps Script Web App bound to a Google Sheet, called directly from `js/config.js`.
- Organiser workflow (Google Sheet menu **Secret Santa**):
  - **Close sign-ups & draw matches** closes sign-ups, creates one random derangement and switches the site to reveal mode.
  - **Close sign-ups only**, **Reopen sign-ups (reset draw)**, **Show reveal page**, **Setup / repair sheet**.
- Preview/export the responses in the `Participants` tab, or use **File -> Download -> Microsoft Excel (.xlsx)**.
- The `Config` tab controls `PHASE`, the sheet label, the three instruction lines, the waiting copy and the closed copy.
- Backend source, tests and API notes are in `backend/` (`node backend/test.js`).

## Local preview

```powershell
python -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/` for the card reveal, or `http://127.0.0.1:8080/secret-santa.html` for Secret Santa (add `?theme=green` for the green sign-up variant).

## Files

```
index.html              card reveal page
secret-santa.html       phase-aware Secret Santa app shell
css/styles.css          card reveal styles
css/santa-base.css      shared fonts, tokens, phone stage, loading/error states
css/signup.css          sign-up, confirmation and closed views (red/green)
css/reveal.css          email gate, match reveal and sheet animation (red)
js/main.js              card reveal interaction
js/config.js            Apps Script /exec URL
js/app.js               API client, phase router, profile memory, stage fit
js/signup-view.js       sign-up module
js/reveal-view.js       reveal module
assets/                 fonts and image layers
backend/                Apps Script backend, manifest, tests and README
```
