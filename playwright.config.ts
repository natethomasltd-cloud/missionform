import { defineConfig, devices } from '@playwright/test';

// End-to-end, accessibility and MF-DES-001 visual checks (OVERWATCH review 001), run in CI against the fictional
// development seed. Dev sign-in only exists outside production builds, so this drives `next dev`.
const port = 3170;
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/e2e',
  use: {
    baseURL: `http://localhost:${port}`,
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME, args: ['--no-proxy-server'] } : undefined,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'], viewport: { width: 390, height: 844 } } },
  ],
  webServer: {
    command: `npx next dev -p ${port}`,
    port,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { MF_DEV_AUTH: '1', DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgresql://studio:studio@localhost:5432/missionform_dev', SESSION_SECRET: process.env.SESSION_SECRET ?? 'e2e-only-not-a-secret-0123456789abcdef' },
  },
});
