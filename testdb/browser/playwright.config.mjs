import { defineConfig } from '@playwright/test'

// Start dit via npm run testdb:browser: dat zet de app en de nepdata klaar.
const baseURL = process.env.TESTDB_APP_URL
if (!baseURL || new URL(baseURL).hostname !== '127.0.0.1') {
  throw new Error('Gebruik npm run testdb:browser: de tests draaien alleen tegen de app op deze computer.')
}

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.mjs',
  outputDir: './resultaat/tests',
  fullyParallel: true,
  workers: 4,
  forbidOnly: true,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL,
    locale: 'nl-BE',
    timezoneId: 'Europe/Brussels',
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    // Niets buiten deze computer is bereikbaar voor de testbrowser.
    launchOptions: { args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] },
  },
})
