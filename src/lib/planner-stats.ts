// Van en tot voor de statistieken van de Content Planner, als 'JJJJ-MM-DD'.
// Tot het einde van de periode: een planning loopt vooruit, dus posts later
// deze maand horen bij "Deze maand".
export function statsRange(period: string, now: Date): { from: string; to: string } {
  const y = now.getFullYear(), m = now.getMonth()
  if (period === '1m')   return { from: iso(new Date(y, m, 1)),     to: iso(new Date(y, m + 1, 0)) }
  if (period === 'prev') return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) }
  if (period === '1y')   return { from: `${y}-01-01`,               to: `${y}-12-31` }
  return { from: iso(new Date(y, m - 2, 1)), to: iso(new Date(y, m + 1, 0)) }
}

function iso(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
