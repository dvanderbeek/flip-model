// compute(assumptions, renoTotal?, arvOverride?, holdOverride?)
// renoTotal: if provided, overrides the old per-room rehab fields
export function compute(a, renoTotal, arvOverride, holdOverride) {
  const arv  = arvOverride  ?? (a.arv  || 0)
  const hold = holdOverride ?? (a.hold || 0)

  // Reno: use line-item total if available, else zero (old fields removed)
  const totalRehab = renoTotal ?? 0

  const acqCosts = (a.closing_buy || 0) + (a.inspection || 0)
  const purchase  = a.purchase || 0
  const totalProjectCost = purchase + acqCosts + totalRehab
  const loanAmt   = totalProjectCost * (a.ltc || 0)
  const origination = loanAmt * (a.points || 0)
  const interest  = loanAmt * (a.rate || 0) * (hold / 12)
  const financeCosts = origination + interest
  const holdingCosts = (a.monthly || 0) * hold
  const saleCosts = arv * (a.commission || 0) + (a.closing_sell || 0) + (a.staging || 0)
  const totalCosts = purchase + acqCosts + totalRehab + financeCosts + holdingCosts + saleCosts
  const netProfit = arv - totalCosts
  const cashIn = totalProjectCost - loanAmt + financeCosts + holdingCosts + saleCosts
  const coc    = cashIn   > 0 ? netProfit / cashIn   : 0
  const roi    = totalCosts > 0 ? netProfit / totalCosts : 0
  const annRoi = hold > 0 ? roi / (hold / 12) : 0
  const margin = arv > 0 ? netProfit / arv : 0
  const mao    = arv * 0.70 - totalRehab

  return {
    totalRehab, acqCosts, totalProjectCost, loanAmt,
    origination, interest, financeCosts, holdingCosts,
    saleCosts, totalCosts, netProfit, cashIn,
    coc, roi, annRoi, margin, mao,
  }
}

export function fmt(n) {
  if (n === null || n === undefined || isNaN(n)) return '—'
  const abs = Math.abs(Math.round(n))
  return n < 0 ? `($${abs.toLocaleString()})` : `$${abs.toLocaleString()}`
}

export function pct(n, digits = 1) {
  if (n === null || n === undefined || isNaN(n)) return '—'
  return (n * 100).toFixed(digits) + '%'
}

export function dealHealth(netProfit, margin) {
  if (netProfit >= 20000 && margin >= 0.15) return 'strong'
  if (netProfit >= 0) return 'marginal'
  return 'loss'
}
