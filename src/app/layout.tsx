import type { Metadata, Viewport } from 'next'
import { SITE_URL } from '@/lib/site-url'
import './globals.css'
import { RecordingProvider } from '@/contexts/RecordingContext'
import { PreviewProvider } from '@/lib/preview-context'
import { TourProvider } from '@/contexts/TourContext'
import TourOverlay from '@/components/tour/TourOverlay'

export const metadata: Metadata = {
  // Makes canonical and Open Graph URLs absolute, on the production domain.
  metadataBase: new URL(SITE_URL),
  title: 'Sporthouse Hub',
  description: 'Intern platform voor SporthouseGroup',
  // iPhones get no manifest (see src/middleware.ts), so this is what makes a
  // home-screen shortcut open full screen on iOS.
  other: { 'apple-mobile-web-app-capable': 'yes' },
}

// Without this, mobile browsers render the page at a fake ~980px desktop
// viewport and shrink it to fit the screen — every responsive Tailwind
// breakpoint (sm:/md:/lg:) then evaluates against that fake width instead
// of the phone's real one, so mobile always renders the desktop layout,
// tiny and requiring pinch-zoom. Was missing entirely; app-wide fix, not
// specific to any one page.
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="nl">
      <body>
        <PreviewProvider>
          <RecordingProvider>
            <TourProvider>
              {children}
              <TourOverlay />
            </TourProvider>
          </RecordingProvider>
        </PreviewProvider>
      </body>
    </html>
  )
}
