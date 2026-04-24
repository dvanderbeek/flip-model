import { useState, useEffect, useCallback, useRef } from 'react'
import { compute, fmt, pct, dealHealth } from './calc'
import RenoBudget from './RenoBudget'
import * as api from './api'
import { Bar } from 'react-chartjs-2'
import { Chart as ChartJS, CategoryScale, LinearScale, BarElement, Tooltip } from 'chart.js'
ChartJS.register(CategoryScale, LinearScale, BarElement, Tooltip)

const LABEL_MAP = {
  purchase: 'Purchase price', closing_buy: 'Closing costs (buying)',
  inspection: 'Inspection / due diligence', contingency: 'Contingency %',
  ltc: 'Loan-to-cost %', rate: 'Hard money rate (annual)',
  points: 'Origination points', hold: 'Hold period (months)',
  monthly: 'Monthly holding costs', arv: 'After-repair value (ARV)',
  commission: 'Agent commission %', closing_sell: 'Closing costs (selling)',
  staging: 'Staging / marketing',
}
const NOTES = {
  contingency: '% of base rehab', ltc: '% of total project cost',
  rate: 'Annual rate', points: '% of loan amount',
  hold: 'months', commission: 'Buyer + seller agents',
}
const PCT_KEYS = new Set(['contingency', 'ltc', 'rate', 'points', 'commission'])

function useDebounce(fn, delay) {
  const timer = useRef(null)
  return useCallback((...args) => {
    clearTimeout(timer.current)
    timer.current = setTimeout(() => fn(...args), delay)
  }, [fn, delay])
}

function SectionHeader({ children }) {
  return (
    <div style={{
      fontSize: 11, fontWeight: 500, letterSpacing: '0.06em',
      textTransform: 'uppercase', color: 'var(--text2)',
      marginTop: '1.25rem', marginBottom: '0.75rem',
      borderBottom: '0.5px solid var(--border)', paddingBottom: 6,
    }}>{children}</div>
  )
}

function InputRow({ label, fieldKey, value, isPct, onChange, note, savedBy }) {
  const [local, setLocal] = useState(isPct ? +(value * 100).toFixed(2) : value)
  useEffect(() => { setLocal(isPct ? +(value * 100).toFixed(2) : value) }, [value, isPct])

  function handleChange(e) {
    const raw = parseFloat(e.target.value)
    if (isNaN(raw)) return
    setLocal(raw)
    onChange(fieldKey, isPct ? raw / 100 : raw)
  }

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
      <label style={{ flex: 1, color: 'var(--text)', fontSize: 14 }}>
        {label}
        {savedBy && <span style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 8 }}>· {savedBy}</span>}
      </label>
      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        {!isPct && <span style={{ color: 'var(--text2)', fontSize: 13 }}>$</span>}
        <input type="number" value={local} onChange={handleChange}
          step={isPct ? 0.1 : 500}
          style={{ width: isPct ? 72 : 110, textAlign: 'right', color: '#0000CC' }} />
        {isPct && <span style={{ color: 'var(--text2)', fontSize: 13 }}>%</span>}
      </div>
      {note && <span style={{ fontSize: 11, color: 'var(--text3)', minWidth: 130 }}>{note}</span>}
    </div>
  )
}

function MetricCard({ label, value, good, bad }) {
  const color = good ? 'var(--green)' : bad ? 'var(--red)' : 'var(--text)'
  return (
    <div style={{ background: 'var(--surface2)', borderRadius: 8, padding: '0.85rem 1rem' }}>
      <div style={{ fontSize: 12, color: 'var(--text2)', marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 500, color }}>{value}</div>
    </div>
  )
}

function SensitivityChart({ assumptions, renoTotal }) {
  const baseArv = assumptions.arv || 485000
  const steps = [-40000, -30000, -20000, -10000, 0, 10000, 20000, 30000, 40000]
  const labels = steps.map(d => `$${((baseArv + d) / 1000).toFixed(0)}k`)
  const profits = steps.map(d => {
    const r = compute(assumptions, renoTotal, baseArv + d)
    return Math.round(r.netProfit)
  })
  return (
    <Bar
      data={{ labels, datasets: [{ data: profits, backgroundColor: profits.map(p => p >= 0 ? '#1D9E75' : '#D85A30'), borderRadius: 4 }] }}
      options={{
        responsive: true,
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => fmt(c.raw) } } },
        scales: {
          x: { grid: { display: false }, ticks: { font: { size: 11 } } },
          y: { ticks: { callback: v => `$${(v / 1000).toFixed(0)}k`, font: { size: 11 } }, grid: { color: 'rgba(128,128,128,0.1)' } }
        }
      }}
    />
  )
}

function HistoryPanel({ dealId }) {
  const [log, setLog] = useState([])
  useEffect(() => {
    if (!dealId) return
    api.getHistory(dealId).then(setLog)
    const t = setInterval(() => api.getHistory(dealId).then(setLog), 10000)
    return () => clearInterval(t)
  }, [dealId])
  if (!log.length) return <p style={{ color: 'var(--text3)', fontSize: 13 }}>No changes yet.</p>
  return (
    <div style={{ fontSize: 13 }}>
      {log.map((row, i) => (
        <div key={i} style={{ display: 'flex', gap: 10, padding: '6px 0', borderBottom: '0.5px solid var(--border)' }}>
          <span style={{ color: 'var(--text3)', minWidth: 120, fontSize: 11 }}>{new Date(row.changed_at).toLocaleString()}</span>
          <span style={{ color: 'var(--blue)', minWidth: 180, fontWeight: 500 }}>{LABEL_MAP[row.key] || row.key}</span>
          <span style={{ color: 'var(--text2)' }}>{row.old_value !== null ? fmt(row.old_value) : '—'} → {fmt(row.new_value)}</span>
          <span style={{ color: 'var(--text3)', marginLeft: 'auto' }}>{row.changed_by}</span>
        </div>
      ))}
    </div>
  )
}

// ── MAIN ──────────────────────────────────────────────────────────────────────
export default function App() {
  const [deals, setDeals] = useState([])
  const [activeDealId, setActiveDealId] = useState(null)
  const [rawAssumptions, setRawAssumptions] = useState({})
  const [renoSummary, setRenoSummary] = useState({ base: 0, contingency: 0, total: 0 })
  const [tab, setTab] = useState('inputs')
  const [username, setUsername] = useState(() => localStorage.getItem('flip_user') || '')
  const [usernameInput, setUsernameInput] = useState('')
  const [newDealName, setNewDealName] = useState('')
  const [saving, setSaving] = useState(false)
  const pendingChanges = useRef({})

  const assumptions = Object.fromEntries(
    Object.entries(rawAssumptions).map(([k, v]) => [k, typeof v === 'object' ? v.value : v])
  )

  // Pass renoTotal into compute so it overrides the old per-room fields
  const results = Object.keys(assumptions).length > 0
    ? compute(assumptions, renoSummary.total)
    : null
  const health = results ? dealHealth(results.netProfit, results.margin) : null

  useEffect(() => {
    api.getDeals().then(d => { setDeals(d); if (d.length > 0) setActiveDealId(d[0].id) })
  }, [])
  useEffect(() => {
    if (!activeDealId) return
    api.getAssumptions(activeDealId).then(setRawAssumptions)
  }, [activeDealId])

  const saveToServer = useCallback(async () => {
    if (!activeDealId || Object.keys(pendingChanges.current).length === 0) return
    setSaving(true)
    const toSave = { ...pendingChanges.current }
    pendingChanges.current = {}
    await api.patchAssumptions(activeDealId, toSave, username || 'anonymous')
    setSaving(false)
  }, [activeDealId, username])
  const debouncedSave = useDebounce(saveToServer, 800)

  function handleChange(key, value) {
    setRawAssumptions(prev => ({ ...prev, [key]: { ...(prev[key] || {}), value } }))
    pendingChanges.current[key] = value
    debouncedSave()
  }

  async function handleNewDeal() {
    if (!newDealName.trim()) return
    const deal = await api.createDeal(newDealName.trim())
    const updated = await api.getDeals()
    setDeals(updated); setActiveDealId(deal.id); setNewDealName('')
  }
  async function handleDeleteDeal(id) {
    if (!confirm('Delete this deal?')) return
    await api.deleteDeal(id)
    const updated = await api.getDeals()
    setDeals(updated); setActiveDealId(updated[0]?.id || null)
  }
  function handleSetUsername() {
    const val = usernameInput.trim(); if (!val) return
    setUsername(val); localStorage.setItem('flip_user', val); setUsernameInput('')
  }

  if (!username) {
    return (
      <div style={{ maxWidth: 400, margin: '20vh auto', padding: '0 1rem' }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <h2 style={{ marginBottom: 8, fontWeight: 500, fontSize: 18 }}>Welcome to Flip Model</h2>
          <p style={{ color: 'var(--text2)', marginBottom: 20, fontSize: 14 }}>Enter your name so collaborators can see who made changes.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <input type="text" placeholder="Your name" value={usernameInput}
              onChange={e => setUsernameInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSetUsername()} style={{ flex: 1 }} />
            <button className="primary" onClick={handleSetUsername}>Enter</button>
          </div>
        </div>
      </div>
    )
  }

  const healthColor = health === 'strong' ? 'var(--green)' : health === 'loss' ? 'var(--red)' : 'var(--amber)'
  const healthBg = health === 'strong' ? 'var(--green-light)' : health === 'loss' ? 'var(--red-light)' : 'var(--amber-light)'
  const healthLabel = health === 'strong' ? 'Strong deal' : health === 'loss' ? 'Deal loses money' : 'Marginal deal'

  const TABS = ['inputs', 'renovation', 'summary', 'sensitivity', 'history']

  return (
    <div style={{ minHeight: '100vh' }}>
      <header style={{ background: 'var(--navy)', color: '#fff', padding: '0 1.5rem', height: 52, display: 'flex', alignItems: 'center', gap: 16 }}>
        <span style={{ fontWeight: 500, fontSize: 15 }}>Flip Model</span>
        <span style={{ flex: 1 }} />
        <span style={{ fontSize: 12, background: 'rgba(255,255,255,0.12)', padding: '3px 10px', borderRadius: 100 }}>{username}</span>
        <button onClick={() => { setUsername(''); localStorage.removeItem('flip_user') }}
          style={{ color: 'rgba(255,255,255,0.6)', border: 'none', background: 'none', fontSize: 12 }}>
          Switch user
        </button>
      </header>

      <div style={{ display: 'flex', height: 'calc(100vh - 52px)' }}>
        {/* Sidebar */}
        <aside style={{ width: 220, background: 'var(--surface)', borderRight: '0.5px solid var(--border)', display: 'flex', flexDirection: 'column', padding: '1rem 0', flexShrink: 0, overflowY: 'auto' }}>
          <div style={{ padding: '0 1rem', marginBottom: 12 }}>
            <p style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text3)', marginBottom: 8 }}>Deals</p>
            {deals.map(d => (
              <div key={d.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px 8px', borderRadius: 6, marginBottom: 2, cursor: 'pointer', background: d.id === activeDealId ? 'var(--blue-light)' : 'transparent', color: d.id === activeDealId ? 'var(--blue)' : 'var(--text)' }}>
                <span style={{ flex: 1, fontSize: 13, fontWeight: d.id === activeDealId ? 500 : 400 }} onClick={() => setActiveDealId(d.id)}>{d.name}</span>
                {deals.length > 1 && <button onClick={() => handleDeleteDeal(d.id)} style={{ border: 'none', background: 'none', color: 'var(--text3)', padding: '0 2px', fontSize: 14 }}>×</button>}
              </div>
            ))}
          </div>
          <div style={{ padding: '0 1rem', marginTop: 8 }}>
            <p style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.05em', color: 'var(--text3)', marginBottom: 6 }}>New deal</p>
            <div style={{ display: 'flex', gap: 4 }}>
              <input type="text" value={newDealName} onChange={e => setNewDealName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleNewDeal()}
                placeholder="Address or name" style={{ flex: 1, fontSize: 12, padding: '5px 8px' }} />
              <button onClick={handleNewDeal} style={{ padding: '5px 10px', fontSize: 13 }}>+</button>
            </div>
          </div>
        </aside>

        {/* Main */}
        <main style={{ flex: 1, overflowY: 'auto', padding: '1.5rem' }}>
          {!activeDealId ? (
            <p style={{ color: 'var(--text2)' }}>Select or create a deal.</p>
          ) : !results ? (
            <p style={{ color: 'var(--text2)' }}>Loading…</p>
          ) : (
            <>
              {/* Banner */}
              <div style={{ background: healthBg, borderRadius: 12, padding: '1rem 1.25rem', marginBottom: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: `0.5px solid ${healthColor}` }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: healthColor }}>{healthLabel}</div>
                  <div style={{ fontSize: 12, color: 'var(--text2)', marginTop: 2 }}>
                    {saving ? 'Saving…' : 'Changes saved automatically'}
                    {renoSummary.total > 0 && <span style={{ marginLeft: 12 }}>Reno budget: <strong>{fmt(renoSummary.total)}</strong></span>}
                  </div>
                </div>
                <div style={{ fontSize: 28, fontWeight: 500, color: healthColor }}>{fmt(results.netProfit)}</div>
              </div>

              {/* Tabs */}
              <div style={{ display: 'flex', gap: 4, marginBottom: '1.25rem' }}>
                {TABS.map(t => (
                  <button key={t} onClick={() => setTab(t)} style={{ padding: '6px 16px', fontSize: 13, background: tab === t ? 'var(--surface)' : 'transparent', fontWeight: tab === t ? 500 : 400, color: tab === t ? 'var(--text)' : 'var(--text2)' }}>
                    {t === 'renovation' ? 'Renovation' : t.charAt(0).toUpperCase() + t.slice(1)}
                    {t === 'renovation' && renoSummary.total > 0 && (
                      <span style={{ marginLeft: 6, fontSize: 11, background: 'var(--blue-light)', color: 'var(--blue)', padding: '1px 7px', borderRadius: 100 }}>
                        {fmt(renoSummary.total)}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* INPUTS TAB */}
              {tab === 'inputs' && (
                <div style={{ maxWidth: 600 }}>
                  {[
                    { title: 'Purchase & acquisition', keys: ['purchase', 'closing_buy', 'inspection'] },
                    { title: 'Financing & holding', keys: ['ltc', 'rate', 'points', 'hold', 'monthly'] },
                    { title: 'Sale proceeds', keys: ['arv', 'commission', 'closing_sell', 'staging'] },
                  ].map(section => (
                    <div key={section.title} className="card" style={{ marginBottom: '1rem' }}>
                      <SectionHeader>{section.title}</SectionHeader>
                      {section.keys.map(key => (
                        <InputRow key={key} fieldKey={key} label={LABEL_MAP[key]}
                          value={assumptions[key] ?? 0} isPct={PCT_KEYS.has(key)}
                          note={NOTES[key]}
                          savedBy={rawAssumptions[key]?.updated_by && rawAssumptions[key].updated_by !== 'anonymous' ? rawAssumptions[key].updated_by : null}
                          onChange={handleChange} />
                      ))}
                    </div>
                  ))}
                  <div className="card" style={{ background: 'var(--amber-light)', border: '0.5px solid var(--amber)' }}>
                    <p style={{ fontSize: 13, color: 'var(--amber)' }}>
                      ⚡ Renovation costs are now managed in the <strong>Renovation tab</strong> with full line-item detail. The total rolls up automatically into the model.
                    </p>
                  </div>
                </div>
              )}

              {/* RENOVATION TAB */}
              {tab === 'renovation' && (
                <RenoBudget
                  dealId={activeDealId}
                  assumptions={assumptions}
                  onTotalChange={setRenoSummary}
                />
              )}

              {/* SUMMARY TAB */}
              {tab === 'summary' && (
                <div style={{ maxWidth: 640 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, marginBottom: '1.25rem' }}>
                    <MetricCard label="Cash invested" value={fmt(results.cashIn)} />
                    <MetricCard label="Cash-on-cash" value={pct(results.coc)} good={results.coc > 0.15} bad={results.coc < 0} />
                    <MetricCard label="ROI" value={pct(results.roi)} good={results.roi > 0.15} bad={results.roi < 0} />
                    <MetricCard label="Annualized ROI" value={pct(results.annRoi)} good={results.annRoi > 0.20} bad={results.annRoi < 0} />
                    <MetricCard label="Profit margin" value={pct(results.margin)} good={results.margin > 0.15} bad={results.margin < 0} />
                    <MetricCard label="Max offer (70%)" value={fmt(results.mao)} />
                  </div>
                  <div className="card">
                    <SectionHeader>Full P&L</SectionHeader>
                    {[
                      { label: 'After-repair value (ARV)', val: assumptions.arv },
                      { label: '− Purchase price', val: -assumptions.purchase },
                      { label: '− Acquisition costs', val: -results.acqCosts },
                      { label: '− Renovation budget (incl. contingency)', val: -renoSummary.total, highlight: renoSummary.total > 0 },
                      { label: '− Financing costs', val: -results.financeCosts },
                      { label: '− Holding costs', val: -results.holdingCosts },
                      { label: '− Sale costs', val: -results.saleCosts },
                      { label: 'Net profit', val: results.netProfit, bold: true, divider: true },
                    ].map((row, i) => (
                      <div key={i}>
                        {row.divider && <div style={{ borderTop: '0.5px solid var(--border)', margin: '6px 0' }} />}
                        <div style={{ display: 'flex', justifyContent: 'space-between', padding: '5px 0', fontSize: row.bold ? 15 : 14, fontWeight: row.bold ? 500 : 400 }}>
                          <span style={{ color: row.bold ? 'var(--text)' : 'var(--text2)' }}>{row.label}</span>
                          <span style={{ color: row.bold ? healthColor : row.highlight ? 'var(--blue)' : 'var(--text)' }}>{fmt(row.val)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* SENSITIVITY TAB */}
              {tab === 'sensitivity' && (
                <div key={`sens-${assumptions.arv}-${assumptions.hold}-${renoSummary.total}`} className="card" style={{ maxWidth: 640 }}>
                  <SectionHeader>Net profit at different ARV values</SectionHeader>
                  <div style={{ height: 280 }}>
                    <SensitivityChart assumptions={assumptions} renoTotal={renoSummary.total} />
                  </div>
                  <SectionHeader>ARV × Hold period matrix</SectionHeader>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr>
                          <th style={{ textAlign: 'left', padding: '4px 8px', color: 'var(--text2)', fontWeight: 500 }}>ARV ↓ Hold →</th>
                          {[3, 4, 5, 6, 7, 8].map(h => (
                            <th key={h} style={{ padding: '4px 8px', color: 'var(--text2)', fontWeight: 500 }}>{h} mo</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {[-20000, -10000, 0, 10000, 20000].map(delta => (
                          <tr key={delta}>
                            <td style={{ padding: '4px 8px', color: 'var(--text2)', fontWeight: delta === 0 ? 500 : 400 }}>
                              ARV {delta >= 0 ? `+$${delta / 1000}k` : `-$${Math.abs(delta) / 1000}k`}
                            </td>
                            {[3, 4, 5, 6, 7, 8].map(h => {
                              const r = compute({ ...assumptions }, renoSummary.total, assumptions.arv + delta, h)
                              const profit = Math.round(r.netProfit)
                              return (
                                <td key={h} style={{
                                  padding: '4px 8px', textAlign: 'right',
                                  fontWeight: delta === 0 && h === (assumptions.hold || 5) ? 600 : 400,
                                  color: profit >= 0 ? 'var(--green)' : 'var(--red)',
                                  background: delta === 0 && h === (assumptions.hold || 5) ? 'var(--surface2)' : 'transparent',
                                }}>
                                  {fmt(profit)}
                                </td>
                              )
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* HISTORY TAB */}
              {tab === 'history' && (
                <div className="card" style={{ maxWidth: 700 }}>
                  <SectionHeader>Change history</SectionHeader>
                  <HistoryPanel dealId={activeDealId} />
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
