# Flip Model — Collaborative Real Estate Deal Analyzer

A self-hosted web app for analyzing house flip deals. Assumptions are stored in a SQLite database so any collaborator can edit them from a browser, and every change is logged with who made it.

## Architecture

```
flip-model/
├── server/          # Node.js + Express API + SQLite database
│   ├── index.js     # API routes
│   └── deals.db     # Auto-created on first run
└── client/          # React + Vite frontend
    └── src/
        ├── App.jsx  # Main UI
        ├── calc.js  # Pure financial calculation functions
        └── api.js   # API client
```

## Quick start (local)

**Requirements:** Node.js 18+

```bash
# 1. Start the API server
cd server
npm install
npm start
# → API running at http://localhost:3001

# 2. In a separate terminal, start the frontend
cd client
npm install
npm run dev
# → App running at http://localhost:5173
```

Open http://localhost:5173 in your browser. Enter your name when prompted — this is used to attribute changes in the history log.

## Sharing with collaborators (same network)

Find your local IP address (`ipconfig` on Windows, `ifconfig` on Mac), then:

1. Tell your collaborators to open `http://YOUR_IP:5173`
2. Make sure your firewall allows port 5173 and 3001

## Deploying to the internet (recommended for Box.com workflow)

### Option A — Railway (easiest, free tier available)

1. Push this folder to a GitHub repo
2. Go to [railway.app](https://railway.app) and create a new project from your repo
3. Add two services: one for `server/`, one for `client/`
4. Set `VITE_API_URL` in the client environment to your server's public URL
5. Railway gives you a public URL to share

### Option B — Fly.io

```bash
# Server
cd server
fly launch --name flip-model-api

# Client — build first, then serve static files
cd client
npm run build
# Deploy dist/ to Vercel, Netlify, or Cloudflare Pages
# Set VITE_API_URL env var to your Fly.io server URL
```

### Option C — Single-server deploy (VPS / EC2)

Build the client and serve it as static files from the Express server:

```bash
cd client && npm run build
# Move dist/ into server/public/
```

Then add to `server/index.js`:
```js
app.use(express.static(path.join(__dirname, 'public')))
```

## API reference

| Method | Route | Description |
|--------|-------|-------------|
| GET | /deals | List all deals |
| POST | /deals | Create a deal `{ name }` |
| PATCH | /deals/:id | Rename a deal `{ name }` |
| DELETE | /deals/:id | Delete a deal |
| GET | /deals/:id/assumptions | Get all assumptions |
| PATCH | /deals/:id/assumptions | Update assumptions `{ changes: {key: value}, updated_by }` |
| GET | /deals/:id/history | Change log (last 50) |

## Collaborating with Claude on the code

The clean separation of concerns makes iterating with Claude easy:

- **`calc.js`** — pure functions, no framework. Ask Claude to add new metrics, change formulas, or add a new calculation (e.g. IRR, equity multiple).
- **`server/index.js`** — the API. Ask Claude to add new endpoints, add authentication, or switch to PostgreSQL.
- **`App.jsx`** — the UI. Ask Claude to redesign sections, add new tabs, or build new visualizations.

Example prompts for future Claude sessions:
- *"Add an IRR calculation to calc.js given a hold period and net profit"*
- *"Add basic password protection to the server so only users with a shared password can edit assumptions"*
- *"Add a PDF export button that generates a one-page deal summary"*

## Customizing assumptions

To add a new input field:
1. Add a default value to `DEFAULTS` in `server/index.js`
2. Add a label to `LABEL_MAP` in `App.jsx`
3. Add the field key to the appropriate section in `App.jsx`
4. Use it in `calc.js`
