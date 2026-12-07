import { defineConfig } from '@playwright/test';

const port = process.env.ARCHIVE_TEST_PORT || '4332';

export default defineConfig({
  testDir: './tests',
  workers: 1,
  timeout: 40_000,
  reporter: 'list',
  use: {
    browserName: 'chromium',
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build -- --outDir .generated/playwright-site && node tests/serve-dist.mjs .generated/playwright-site',
    url: 'http://127.0.0.1:' + port + '/visual-archive/',
    timeout: 90_000,
    env: { ARCHIVE_TEST_PORT: port, SITE_BASE: '/visual-archive', SITE_ORIGIN: 'https://example.github.io', ASTRO_TELEMETRY_DISABLED: '1' },
  },
});
