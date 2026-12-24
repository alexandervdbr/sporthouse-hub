'use client'

import type { ReactNode } from 'react'
import { useLinkStatus } from 'next/link'
import { Loader2 } from 'lucide-react'

/**
 * Toont een draaiend icoon zolang de <Link> eromheen op de server wacht, en
 * anders `children` (meestal het gewone icoon van die link). Zo zie je meteen
 * dat je klik gelukt is.
 *
 * Moet binnen een <Link> staan; daarbuiten blijft het gewoon `children`. Geef
 * `size` dezelfde maat als het icoon, dan verspringt er niets. Dit doet zelf
 * geen verzoeken, in tegenstelling tot een loading.tsx, waarvoor Next links
 * vooraf gaat laden.
 */
export default function LinkPending({ size, className = '', children }: {
  size: number
  className?: string
  children?: ReactNode
}) {
  const { pending } = useLinkStatus()
  if (!pending) return <>{children}</>
  return <Loader2 size={size} role="img" aria-label="Laden" className={`animate-spin flex-shrink-0 text-zinc-300 ${className}`} />
}
