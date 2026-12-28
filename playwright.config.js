import { defineConfig } from '@playwright/test';

// TEST_PORT lar flere testkjøringer gå samtidig, hver med sin egen Vite. NO_HMR hindrer at sidene lastes på nytt når en fil lagres midt i en test.
const port = Number(process.env.TEST_PORT || 5199);

export default defineConfig({
  testDir: 'tests',
  timeout: 120_000,
  fullyParallel: true,
  outputDir: process.env.TEST_PORT ? `test-results/${port}` : 'test-results',
  use: { channel: 'chrome', launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns', '--allow-loopback-in-peer-connection'] }, baseURL: `http://localhost:${port}`, viewport: { width: 1440, height: 900 } },
  webServer: { command: `npx vite --port ${port} --strictPort`, url: `http://localhost:${port}`, reuseExistingServer: true, env: { NO_HMR: '1', TEST_CACHE: String(port) } },
});
