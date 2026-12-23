// Maanden vooruit of achteruit, begrensd op de laatste dag van de doelmaand.
// Date.setMonth doet dat niet: 31 januari + 1 maand wordt dan 3 maart, en
// februari is overgeslagen.
export function addMonths(date: Date, months: number): Date {
  const d = new Date(date)
  const day = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + months)
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()))
  return d
}
