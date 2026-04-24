const BASE = import.meta.env.VITE_API_URL || ''

export async function getDeals() {
  const r = await fetch(`${BASE}/deals`)
  return r.json()
}

export async function createDeal(name) {
  const r = await fetch(`${BASE}/deals`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
  return r.json()
}

export async function renameDeal(id, name) {
  await fetch(`${BASE}/deals/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
}

export async function deleteDeal(id) {
  await fetch(`${BASE}/deals/${id}`, { method: 'DELETE' })
}

export async function getAssumptions(dealId) {
  const r = await fetch(`${BASE}/deals/${dealId}/assumptions`)
  return r.json()
}

export async function patchAssumptions(dealId, changes, updatedBy) {
  await fetch(`${BASE}/deals/${dealId}/assumptions`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ changes, updated_by: updatedBy }),
  })
}

export async function getHistory(dealId) {
  const r = await fetch(`${BASE}/deals/${dealId}/history`)
  return r.json()
}
