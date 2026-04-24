import { useState, useEffect, useRef } from 'react'

const API = import.meta.env.VITE_API_URL || ''

const ANTHROPIC_PROMPT = (roomName, dealContext) => `You are an experienced residential real estate contractor and house flipper helping estimate renovation costs.

The investor is renovating a property in the ${dealContext.region || 'San Francisco Bay Area'} region. The property was purchased for $${dealContext.purchase?.toLocaleString() || 'unknown'} with an ARV of $${dealContext.arv?.toLocaleString() || 'unknown'}.

Generate a detailed line-item renovation budget for the "${roomName}" of this property. Assume a mid-range flip targeting owner-occupant buyers — not luxury, not bargain. Think Home Depot / contractor-grade materials.

Return ONLY a JSON array (no markdown, no explanation) with this exact shape:
[
  {
    "description": "Demo & debris removal",
    "labor": 800,
    "materials": 200,
    "notes": "Full gut including cabinets and flooring"
  }
]

Rules:
- 6–14 line items depending on room complexity
- Split labor and materials realistically (e.g. tile work is ~60% labor, cabinets are ~30% labor)
- Use current ${new Date().getFullYear()} pricing for the ${dealContext.region || 'Bay Area'} market
- Be specific in descriptions (e.g. "Install LVP flooring 280 sqft" not just "Flooring")
- Include permit costs as a line item if typically required
- Notes field: include product tier, sqft/unit assumptions, or spec details`

function fmt(n) {
  if (!n && n !== 0) return '—'
  return '$' + Math.round(n).toLocaleString()
}

function EditableCell({ value, onChange, type = 'text', prefix, placeholder }) {
  const [editing, setEditing] = useState(false)
  const [local, setLocal] = useState(value)
  const inputRef = useRef(null)

  useEffect(() => { setLocal(value) }, [value])
  useEffect(() => { if (editing) inputRef.current?.focus() }, [editing])

  function commit() {
    setEditing(false)
    const parsed = type === 'number' ? parseFloat(local) || 0 : local
    if (parsed !== value) onChange(parsed)
  }

  if (editing) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        {prefix && <span style={{ fontSize: 12, color: 'var(--text3)' }}>{prefix}</span>}
        <input
          ref={inputRef}
          type={type}
          value={local}
          onChange={e => setLocal(e.target.value)}
          onBlur={commit}
          onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setEditing(false); setLocal(value) } }}
          style={{ width: type === 'number' ? 88 : '100%', fontSize: 13, padding: '3px 6px', color: '#0000CC' }}
        />
      </div>
    )
  }

  return (
    <span
      onClick={() => setEditing(true)}
      title="Click to edit"
      style={{
        cursor: 'text', display: 'block', minHeight: 22,
        padding: '2px 4px', borderRadius: 4,
        fontSize: 13, color: type === 'number' ? (value > 0 ? 'var(--text)' : 'var(--text3)') : 'var(--text)',
      }}
    >
      {type === 'number'
        ? (value > 0 ? (prefix || '') + Math.round(value).toLocaleString() : placeholder || '—')
        : (value || <span style={{ color: 'var(--text3)' }}>{placeholder}</span>)}
    </span>
  )
}

function LineItem({ item, dealId, onUpdate, onDelete }) {
  async function patch(fields) {
    onUpdate(item.id, fields)
    await fetch(`${API}/deals/${dealId}/reno/items/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    })
  }

  const total = (item.labor || 0) + (item.materials || 0)

  return (
    <tr style={{ borderBottom: '0.5px solid var(--border)' }}>
      <td style={{ padding: '6px 8px', width: '35%' }}>
        <EditableCell
          value={item.description}
          placeholder="Description"
          onChange={v => patch({ description: v })}
        />
      </td>
      <td style={{ padding: '6px 8px', width: '13%' }}>
        <EditableCell
          value={item.labor}
          type="number"
          prefix="$"
          placeholder="0"
          onChange={v => patch({ labor: v })}
        />
      </td>
      <td style={{ padding: '6px 8px', width: '13%' }}>
        <EditableCell
          value={item.materials}
          type="number"
          prefix="$"
          placeholder="0"
          onChange={v => patch({ materials: v })}
        />
      </td>
      <td style={{ padding: '6px 8px', width: '12%', textAlign: 'right', fontSize: 13, fontWeight: 500, color: total > 0 ? 'var(--text)' : 'var(--text3)' }}>
        {total > 0 ? fmt(total) : '—'}
      </td>
      <td style={{ padding: '6px 8px', width: '22%' }}>
        <EditableCell
          value={item.notes}
          placeholder="Notes"
          onChange={v => patch({ notes: v })}
        />
      </td>
      <td style={{ padding: '6px 4px', width: '5%', textAlign: 'center' }}>
        <button
          onClick={() => onDelete(item.id)}
          style={{ border: 'none', background: 'none', color: 'var(--text3)', fontSize: 16, padding: '0 4px', lineHeight: 1 }}
          title="Delete row"
        >×</button>
      </td>
    </tr>
  )
}

function RoomPanel({ room, dealId, assumptions, onRenoChange, onDeleteRoom }) {
  const [items, setItems] = useState(room.items || [])
  const [loading, setLoading] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [editingName, setEditingName] = useState(false)
  const [roomName, setRoomName] = useState(room.name)
  const [error, setError] = useState(null)

  const labor = items.reduce((s, i) => s + (i.labor || 0), 0)
  const materials = items.reduce((s, i) => s + (i.materials || 0), 0)
  const total = labor + materials

  useEffect(() => { onRenoChange(room.id, { labor, materials, total }) }, [items])

  async function addItem() {
    const res = await fetch(`${API}/deals/${dealId}/reno/rooms/${room.id}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: '', labor: 0, materials: 0, notes: '' }),
    })
    const newItem = await res.json()
    setItems(prev => [...prev, newItem])
  }

  function updateItem(id, fields) {
    setItems(prev => prev.map(i => i.id === id ? { ...i, ...fields } : i))
  }

  async function deleteItem(id) {
    setItems(prev => prev.filter(i => i.id !== id))
    await fetch(`${API}/deals/${dealId}/reno/items/${id}`, { method: 'DELETE' })
  }

  async function askClaude() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'claude-sonnet-4-20250514',
          max_tokens: 1000,
          messages: [{
            role: 'user',
            content: ANTHROPIC_PROMPT(roomName, {
              purchase: assumptions.purchase,
              arv: assumptions.arv,
              region: 'San Francisco Bay Area',
            })
          }]
        })
      })
      const data = await res.json()
      const text = data.content?.map(c => c.text || '').join('') || ''
      const clean = text.replace(/```json|```/g, '').trim()
      const suggested = JSON.parse(clean)

      // Bulk replace on server
      await fetch(`${API}/deals/${dealId}/reno/rooms/${room.id}/items/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: suggested }),
      })
      // Reload from server to get real IDs
      const reloaded = await fetch(`${API}/deals/${dealId}/reno`).then(r => r.json())
      const reloadedRoom = reloaded.find(r => r.id === room.id)
      if (reloadedRoom) setItems(reloadedRoom.items)
    } catch (e) {
      console.error(e)
      setError('Could not get suggestions. Check your API connection.')
    }
    setLoading(false)
  }

  async function saveRoomName(name) {
    setEditingName(false)
    setRoomName(name)
    await fetch(`${API}/deals/${dealId}/reno/rooms/${room.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    })
  }

  return (
    <div style={{
      background: 'var(--surface)',
      border: '0.5px solid var(--border)',
      borderRadius: 12,
      marginBottom: '0.75rem',
      overflow: 'hidden',
    }}>
      {/* Room header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        padding: '10px 14px',
        background: 'var(--surface2)',
        borderBottom: collapsed ? 'none' : '0.5px solid var(--border)',
        cursor: 'pointer',
      }}>
        <button
          onClick={() => setCollapsed(c => !c)}
          style={{ border: 'none', background: 'none', fontSize: 13, color: 'var(--text2)', padding: '0 2px' }}
        >
          {collapsed ? '▶' : '▼'}
        </button>

        {editingName ? (
          <input
            autoFocus
            value={roomName}
            onChange={e => setRoomName(e.target.value)}
            onBlur={() => saveRoomName(roomName)}
            onKeyDown={e => { if (e.key === 'Enter') saveRoomName(roomName) }}
            style={{ fontSize: 14, fontWeight: 500, flex: 1, padding: '2px 6px' }}
            onClick={e => e.stopPropagation()}
          />
        ) : (
          <span
            onDoubleClick={e => { e.stopPropagation(); setEditingName(true) }}
            style={{ fontSize: 14, fontWeight: 500, flex: 1 }}
            title="Double-click to rename"
          >
            {roomName}
          </span>
        )}

        <span style={{ fontSize: 12, color: 'var(--text3)', marginRight: 4 }}>
          {items.length} item{items.length !== 1 ? 's' : ''}
        </span>

        {total > 0 && (
          <div style={{ textAlign: 'right', marginRight: 8 }}>
            <div style={{ fontSize: 13, fontWeight: 500 }}>{fmt(total)}</div>
            <div style={{ fontSize: 11, color: 'var(--text3)' }}>
              L: {fmt(labor)} · M: {fmt(materials)}
            </div>
          </div>
        )}

        <button
          onClick={e => { e.stopPropagation(); askClaude() }}
          disabled={loading}
          className="primary"
          style={{ fontSize: 12, padding: '4px 12px', opacity: loading ? 0.6 : 1 }}
          title="Ask Claude to suggest line items for this room"
        >
          {loading ? 'Thinking…' : '✦ Ask Claude'}
        </button>

        <button
          onClick={e => { e.stopPropagation(); onDeleteRoom(room.id) }}
          style={{ border: 'none', background: 'none', color: 'var(--text3)', fontSize: 16, padding: '0 4px' }}
          title="Delete room"
        >×</button>
      </div>

      {!collapsed && (
        <div>
          {error && (
            <div style={{ padding: '8px 14px', fontSize: 12, color: 'var(--red)', background: 'var(--red-light)' }}>
              {error}
            </div>
          )}

          {items.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr style={{ borderBottom: '0.5px solid var(--border)' }}>
                    {['Description', 'Labor', 'Materials', 'Total', 'Notes', ''].map((h, i) => (
                      <th key={i} style={{
                        padding: '6px 8px', textAlign: i === 3 ? 'right' : 'left',
                        fontSize: 11, fontWeight: 500, color: 'var(--text3)',
                        textTransform: 'uppercase', letterSpacing: '0.04em',
                      }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map(item => (
                    <LineItem
                      key={item.id}
                      item={item}
                      dealId={dealId}
                      onUpdate={updateItem}
                      onDelete={deleteItem}
                    />
                  ))}
                </tbody>
                <tfoot>
                  <tr style={{ borderTop: '0.5px solid var(--border)', background: 'var(--surface2)' }}>
                    <td style={{ padding: '6px 8px', fontSize: 12, fontWeight: 500, color: 'var(--text2)' }}>Room total</td>
                    <td style={{ padding: '6px 8px', fontSize: 13, fontWeight: 500 }}>{fmt(labor)}</td>
                    <td style={{ padding: '6px 8px', fontSize: 13, fontWeight: 500 }}>{fmt(materials)}</td>
                    <td style={{ padding: '6px 8px', fontSize: 13, fontWeight: 600, textAlign: 'right' }}>{fmt(total)}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              </table>
            </div>
          ) : (
            <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>
              No line items yet.{' '}
              <button onClick={askClaude} style={{ color: 'var(--blue)', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13 }}>
                Ask Claude to suggest items
              </button>{' '}
              or{' '}
              <button onClick={addItem} style={{ color: 'var(--blue)', border: 'none', background: 'none', cursor: 'pointer', fontSize: 13 }}>
                add one manually.
              </button>
            </div>
          )}

          {items.length > 0 && (
            <div style={{ padding: '8px 14px', borderTop: '0.5px solid var(--border)' }}>
              <button onClick={addItem} style={{ fontSize: 12, color: 'var(--text2)', border: 'none', background: 'none', cursor: 'pointer' }}>
                + Add line item
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default function RenoBudget({ dealId, assumptions, onTotalChange }) {
  const [rooms, setRooms] = useState([])
  const [roomTotals, setRoomTotals] = useState({})
  const [newRoomName, setNewRoomName] = useState('')
  const [contingency, setContingency] = useState((assumptions.contingency || 0.10) * 100)

  useEffect(() => {
    if (!dealId) return
    fetch(`${API}/deals/${dealId}/reno`).then(r => r.json()).then(setRooms)
  }, [dealId])

  useEffect(() => {
    const base = Object.values(roomTotals).reduce((s, r) => s + (r.total || 0), 0)
    const cont = base * (contingency / 100)
    onTotalChange({ base, contingency: cont, total: base + cont })
  }, [roomTotals, contingency])

  function handleRenoChange(roomId, totals) {
    setRoomTotals(prev => ({ ...prev, [roomId]: totals }))
  }

  async function addRoom() {
    if (!newRoomName.trim()) return
    const res = await fetch(`${API}/deals/${dealId}/reno/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newRoomName.trim() }),
    })
    const room = await res.json()
    setRooms(prev => [...prev, { ...room, items: [] }])
    setNewRoomName('')
  }

  async function deleteRoom(roomId) {
    if (!confirm('Delete this room and all its line items?')) return
    setRooms(prev => prev.filter(r => r.id !== roomId))
    setRoomTotals(prev => { const n = { ...prev }; delete n[roomId]; return n })
    await fetch(`${API}/deals/${dealId}/reno/rooms/${roomId}`, { method: 'DELETE' })
  }

  const base = Object.values(roomTotals).reduce((s, r) => s + (r.total || 0), 0)
  const contingencyAmt = base * (contingency / 100)
  const grandTotal = base + contingencyAmt
  const totalLabor = Object.values(roomTotals).reduce((s, r) => s + (r.labor || 0), 0)
  const totalMaterials = Object.values(roomTotals).reduce((s, r) => s + (r.materials || 0), 0)

  return (
    <div>
      {/* Summary bar */}
      {base > 0 && (
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
          gap: 10, marginBottom: '1.25rem',
        }}>
          {[
            { label: 'Base rehab', value: fmt(base) },
            { label: 'Labor', value: fmt(totalLabor), sub: base > 0 ? ((totalLabor / base) * 100).toFixed(0) + '%' : null },
            { label: 'Materials', value: fmt(totalMaterials), sub: base > 0 ? ((totalMaterials / base) * 100).toFixed(0) + '%' : null },
            { label: `Contingency (${contingency.toFixed(0)}%)`, value: fmt(contingencyAmt) },
            { label: 'Total reno budget', value: fmt(grandTotal), highlight: true },
          ].map((m, i) => (
            <div key={i} style={{
              background: m.highlight ? 'var(--navy)' : 'var(--surface2)',
              borderRadius: 8, padding: '0.85rem 1rem',
            }}>
              <div style={{ fontSize: 12, color: m.highlight ? 'rgba(255,255,255,0.6)' : 'var(--text2)', marginBottom: 4 }}>{m.label}</div>
              <div style={{ fontSize: 20, fontWeight: 500, color: m.highlight ? '#fff' : 'var(--text)' }}>{m.value}</div>
              {m.sub && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 2 }}>of total</div>}
            </div>
          ))}
        </div>
      )}

      {/* Contingency control */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 10,
        marginBottom: '1rem', padding: '10px 14px',
        background: 'var(--surface)', border: '0.5px solid var(--border)', borderRadius: 8,
      }}>
        <label style={{ fontSize: 13, color: 'var(--text2)', minWidth: 120 }}>Contingency buffer</label>
        <input
          type="range" min={0} max={25} step={1} value={contingency}
          onChange={e => setContingency(parseFloat(e.target.value))}
          style={{ flex: 1 }}
        />
        <span style={{ fontSize: 14, fontWeight: 500, minWidth: 36 }}>{contingency.toFixed(0)}%</span>
        <span style={{ fontSize: 12, color: 'var(--text3)' }}>= {fmt(contingencyAmt)} added to base</span>
      </div>

      {/* Room panels */}
      {rooms.map(room => (
        <RoomPanel
          key={room.id}
          room={room}
          dealId={dealId}
          assumptions={assumptions}
          onRenoChange={handleRenoChange}
          onDeleteRoom={deleteRoom}
        />
      ))}

      {/* Add room */}
      <div style={{ display: 'flex', gap: 8, marginTop: '0.5rem' }}>
        <input
          type="text"
          value={newRoomName}
          onChange={e => setNewRoomName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && addRoom()}
          placeholder="Add a room (e.g. Garage, Basement…)"
          style={{ flex: 1, fontSize: 13 }}
        />
        <button onClick={addRoom} style={{ padding: '6px 16px' }}>+ Add room</button>
      </div>
    </div>
  )
}
