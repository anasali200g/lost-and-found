# University Lost & Found — Web Frontend

Static frontend for the University Lost & Found system built with plain HTML, CSS, and vanilla ES-module JavaScript (no frameworks, no build step, no npm).

## Folder Structure

```text
web/
├── index.html        # Home feed, search, filters, and live stats
├── report.html       # Report lost/found form + live match results
├── item.html         # Item detail view, "This is mine" claim modal, possible matches
├── admin.html        # Admin FIFO claims queue, linked list & load factor visuals
├── css/
│   └── style.css     # "v2 dark" aurora theme, glassmorphism, score rings, responsive layout
├── js/
│   ├── api.js        # API_BASE, fetch wrapper, defensive normalizers, ?mock=1 dataset
│   ├── i18n.js       # English / Arabic translations and RTL/LTR switcher
│   ├── ui.js         # Shared navbar, safe DOM helpers, SVG category fallbacks, score rings
│   ├── home.js       # Home page controller
│   ├── report.js     # Report page validation & submission controller
│   ├── item.js       # Item detail & claim submission controller
│   └── admin.js      # Admin authentication & FIFO queue controller
└── README.md
```

## How to Run

1. Serve the `web/` directory with any static HTTP server (ES modules require HTTP rather than `file://`):
   - **Python:**
     ```bash
     cd web
     python -m http.server 3000
     ```
   - **Node (`npx serve`):**
     ```bash
     npx serve web -l 3000
     ```
   - **Or** let the C++ backend serve the `web/` folder directly on the same origin.
2. Open `http://localhost:3000/index.html` (or `http://localhost:3000/index.html?mock=1` for mock mode).

## Configuring `API_BASE`

Open `web/js/api.js` and edit the single constant at the top of the file:

```js
export const API_BASE = "http://localhost:8080";
```

- When opening the frontend from a different origin (e.g. `http://localhost:3000`), keep `API_BASE` pointing at your C++ server (`http://localhost:8080`).
- When served directly by the C++ server on the same host and port, you can either keep `"http://localhost:8080"` or set `API_BASE = ""` for relative `/api/...` URLs.

## Using Mock Mode

You can run and test every page without the C++ backend running:

1. **URL query flag (recommended):** append `?mock=1` to any page URL, e.g.:
   - `index.html?mock=1`
   - `report.html?mock=1`
   - `item.html?id=42&mock=1`
   - `admin.html?mock=1`
   Navigation links automatically preserve `?mock=1`, and changes (new items, new claims, approved/rejected claims) persist across pages in `sessionStorage` during the browser session.
2. **Code flag:** set `export const USE_MOCK = true;` in `web/js/api.js`.
3. **Admin key in mock mode:** enter any non-empty key (e.g. `admin123`) to unlock `admin.html?mock=1`, or enter `wrong` to test `401` rejection and re-prompting.

## API Endpoints by Page

| Page | Endpoint | Method | Purpose |
| --- | --- | --- | --- |
| `index.html` | `/api/stats` | `GET` | Fill Lost, Found, Matched, and Returned stat chips |
| `index.html` | `/api/items?type=&category=&status=` | `GET` | Load and filter item cards |
| `index.html` | `/api/search?q=...` | `GET` | Keyword search from the hero search bar |
| `report.html` | `/api/items` | `POST` | Submit a new LOST or FOUND report and get suggested matches |
| `report.html` | `/api/items/{id}` | `GET` | Fetch title, category, and metadata for each suggested match |
| `item.html` | `/api/items/{id}` | `GET` | Load item details (handles `404` if missing) |
| `item.html` | `/api/items/{id}/matches` | `GET` | Load possible matches sorted by score |
| `item.html` | `/api/items/{id}` | `GET` | Fetch title and category for each matched item card |
| `item.html` | `/api/claims` | `POST` | Submit an ownership claim (`{ itemId, claimerName, claimerContact, proof }`) |
| `admin.html` | `/api/stats` | `GET` | Populate stat tiles and optional HashTable `loadFactor` gauge |
| `admin.html` | `/api/claims/pending` | `GET` | Load pending claims in FIFO order (`X-Admin-Key` header) |
| `admin.html` | `/api/claims/process` | `POST` | Approve or reject the head claim (`X-Admin-Key` header) |
| `admin.html` | `/api/items` | `GET` | List items in the Admin inventory manager |
| `admin.html` | `/api/items/{id}` | `PUT` | Update item status from the Admin inventory manager |
| `admin.html` | `/api/items/{id}` | `DELETE` | Delete an item from the Admin inventory manager |
