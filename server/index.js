const express = require('express')
const cors = require('cors')
const Database = require('better-sqlite3')
const path = require('path')

const app = express()
const PORT = process.env.PORT || 3001

app.use(cors())
app.use(express.json())

// ── DATABASE ──────────────────────────────────────────────────────────────────
const db = new Database(path.join(__dirname, 'deals.db'))

db.exec(`
  CREATE TABLE IF NOT EXISTS deals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT 'New Deal',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS assumptions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value REAL NOT NULL,
    updated_by TEXT DEFAULT 'anonymous',
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(deal_id, key)
  );
  CREATE TABLE IF NOT EXISTS change_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id INTEGER NOT NULL,
    key TEXT NOT NULL,
    old_value REAL,
    new_value REAL NOT NULL,
    changed_by TEXT DEFAULT 'anonymous',
    changed_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS reno_rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    deal_id INTEGER NOT NULL REFERENCES deals(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS reno_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES reno_rooms(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    labor REAL NOT NULL DEFAULT 0,
    materials REAL NOT NULL DEFAULT 0,
    notes TEXT DEFAULT '',
    position INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
`)

// ── DEFAULTS ──────────────────────────────────────────────────────────────────
const DEFAULTS = {
  purchase: 325000, closing_buy: 4500, inspection: 600,
  contingency: 0.10, ltc: 0.70, rate: 0.11, points: 0.02,
  hold: 5, monthly: 900,
  arv: 485000, commission: 0.05, closing_sell: 2500, staging: 2000,
}

function seedDeal(dealId) {
  const insert = db.prepare(`INSERT OR IGNORE INTO assumptions (deal_id, key, value) VALUES (?, ?, ?)`)
  db.transaction(() => {
    for (const [key, value] of Object.entries(DEFAULTS)) insert.run(dealId, key, value)
  })()
  const rooms = ['Kitchen', 'Primary bathroom', 'Secondary bathroom', 'Living room', 'Bedrooms', 'Exterior / landscaping', 'Mechanical / systems']
  const insertRoom = db.prepare(`INSERT INTO reno_rooms (deal_id, name, position) VALUES (?, ?, ?)`)
  rooms.forEach((name, i) => insertRoom.run(dealId, name, i))
}

const dealCount = db.prepare('SELECT COUNT(*) as c FROM deals').get()
if (dealCount.c === 0) {
  const r = db.prepare(`INSERT INTO deals (name) VALUES (?)`).run('123 Main St')
  seedDeal(r.lastInsertRowid)
}

// ── DEALS ─────────────────────────────────────────────────────────────────────
app.get('/deals', (req, res) => {
  res.json(db.prepare('SELECT * FROM deals ORDER BY created_at DESC').all())
})
app.post('/deals', (req, res) => {
  const { name = 'New Deal' } = req.body
  const r = db.prepare(`INSERT INTO deals (name) VALUES (?)`).run(name)
  seedDeal(r.lastInsertRowid)
  res.json(db.prepare('SELECT * FROM deals WHERE id = ?').get(r.lastInsertRowid))
})
app.patch('/deals/:id', (req, res) => {
  db.prepare(`UPDATE deals SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(req.body.name, req.params.id)
  res.json({ ok: true })
})
app.delete('/deals/:id', (req, res) => {
  db.prepare('DELETE FROM deals WHERE id = ?').run(req.params.id)
  res.json({ ok: true })
})

// ── ASSUMPTIONS ───────────────────────────────────────────────────────────────
app.get('/deals/:id/assumptions', (req, res) => {
  const rows = db.prepare('SELECT key, value, updated_by, updated_at FROM assumptions WHERE deal_id = ?').all(req.params.id)
  const obj = {}
  rows.forEach(r => { obj[r.key] = { value: r.value, updated_by: r.updated_by, updated_at: r.updated_at } })
  res.json(obj)
})
app.patch('/deals/:id/assumptions', (req, res) => {
  const { changes, updated_by = 'anonymous' } = req.body
  const getOld = db.prepare('SELECT value FROM assumptions WHERE deal_id = ? AND key = ?')
  const upsert = db.prepare(`
    INSERT INTO assumptions (deal_id, key, value, updated_by, updated_at)
    VALUES (?, ?, ?, ?, datetime('now'))
    ON CONFLICT(deal_id, key) DO UPDATE SET
      value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `)
  const log = db.prepare(`INSERT INTO change_log (deal_id, key, old_value, new_value, changed_by) VALUES (?, ?, ?, ?, ?)`)
  db.transaction(() => {
    for (const [key, val] of Object.entries(changes)) {
      const old = getOld.get(req.params.id, key)
      upsert.run(req.params.id, key, val, updated_by)
      log.run(req.params.id, key, old?.value ?? null, val, updated_by)
    }
    db.prepare(`UPDATE deals SET updated_at = datetime('now') WHERE id = ?`).run(req.params.id)
  })()
  res.json({ ok: true })
})
app.get('/deals/:id/history', (req, res) => {
  res.json(db.prepare(`
    SELECT key, old_value, new_value, changed_by, changed_at
    FROM change_log WHERE deal_id = ? ORDER BY changed_at DESC LIMIT 50
  `).all(req.params.id))
})

// ── RENO ROOMS ────────────────────────────────────────────────────────────────
app.get('/deals/:id/reno', (req, res) => {
  const rooms = db.prepare('SELECT * FROM reno_rooms WHERE deal_id = ? ORDER BY position, id').all(req.params.id)
  const getItems = db.prepare('SELECT * FROM reno_items WHERE room_id = ? ORDER BY position, id')
  res.json(rooms.map(room => ({ ...room, items: getItems.all(room.id) })))
})
app.post('/deals/:id/reno/rooms', (req, res) => {
  const maxPos = db.prepare('SELECT MAX(position) as m FROM reno_rooms WHERE deal_id = ?').get(req.params.id)
  const r = db.prepare('INSERT INTO reno_rooms (deal_id, name, position) VALUES (?, ?, ?)').run(req.params.id, req.body.name, (maxPos.m ?? -1) + 1)
  res.json(db.prepare('SELECT * FROM reno_rooms WHERE id = ?').get(r.lastInsertRowid))
})
app.patch('/deals/:id/reno/rooms/:roomId', (req, res) => {
  db.prepare('UPDATE reno_rooms SET name = ? WHERE id = ? AND deal_id = ?').run(req.body.name, req.params.roomId, req.params.id)
  res.json({ ok: true })
})
app.delete('/deals/:id/reno/rooms/:roomId', (req, res) => {
  db.prepare('DELETE FROM reno_rooms WHERE id = ? AND deal_id = ?').run(req.params.roomId, req.params.id)
  res.json({ ok: true })
})

// ── RENO ITEMS ────────────────────────────────────────────────────────────────
app.post('/deals/:id/reno/rooms/:roomId/items', (req, res) => {
  const { description, labor = 0, materials = 0, notes = '' } = req.body
  const maxPos = db.prepare('SELECT MAX(position) as m FROM reno_items WHERE room_id = ?').get(req.params.roomId)
  const r = db.prepare(`INSERT INTO reno_items (room_id, description, labor, materials, notes, position) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(req.params.roomId, description, labor, materials, notes, (maxPos.m ?? -1) + 1)
  res.json(db.prepare('SELECT * FROM reno_items WHERE id = ?').get(r.lastInsertRowid))
})
app.patch('/deals/:id/reno/items/:itemId', (req, res) => {
  const { description, labor, materials, notes } = req.body
  db.prepare(`
    UPDATE reno_items SET
      description = COALESCE(?, description),
      labor = COALESCE(?, labor),
      materials = COALESCE(?, materials),
      notes = COALESCE(?, notes),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(description ?? null, labor ?? null, materials ?? null, notes ?? null, req.params.itemId)
  res.json({ ok: true })
})
app.delete('/deals/:id/reno/items/:itemId', (req, res) => {
  db.prepare('DELETE FROM reno_items WHERE id = ?').run(req.params.itemId)
  res.json({ ok: true })
})

// Bulk replace all items in a room (used after Claude suggestion)
app.post('/deals/:id/reno/rooms/:roomId/items/bulk', (req, res) => {
  const { items } = req.body
  db.transaction(() => {
    db.prepare('DELETE FROM reno_items WHERE room_id = ?').run(req.params.roomId)
    const ins = db.prepare(`INSERT INTO reno_items (room_id, description, labor, materials, notes, position) VALUES (?, ?, ?, ?, ?, ?)`)
    items.forEach((item, i) => ins.run(req.params.roomId, item.description, item.labor || 0, item.materials || 0, item.notes || '', i))
  })()
  res.json({ ok: true })
})

// Reno totals rollup
app.get('/deals/:id/reno/totals', (req, res) => {
  const rooms = db.prepare('SELECT * FROM reno_rooms WHERE deal_id = ?').all(req.params.id)
  const getItems = db.prepare('SELECT labor, materials FROM reno_items WHERE room_id = ?')
  let totalLabor = 0, totalMaterials = 0
  const byRoom = rooms.map(room => {
    const items = getItems.all(room.id)
    const labor = items.reduce((s, i) => s + (i.labor || 0), 0)
    const materials = items.reduce((s, i) => s + (i.materials || 0), 0)
    totalLabor += labor; totalMaterials += materials
    return { room_id: room.id, name: room.name, labor, materials, total: labor + materials }
  })
  res.json({ byRoom, totalLabor, totalMaterials, total: totalLabor + totalMaterials })
})

app.get('/health', (req, res) => res.json({ ok: true }))
app.listen(PORT, () => console.log(`Flip model API → http://localhost:${PORT}`))
