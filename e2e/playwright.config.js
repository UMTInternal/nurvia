import { defineConfig } from '@playwright/test';
import { API_BASE, API_ORIGIN, PANEL_URLS, PORTS } from './ports.js';

const panel = (dir, port) => ({
  command: `npx vite --port ${port} --strictPort`,
  cwd: `../${dir}`,
  // The panels' own .env files point VITE_API_URL elsewhere; a variable in the process environment wins over them.
  env: { VITE_API_PORT: String(PORTS.api), VITE_API_URL: API_BASE },
  url: `http://localhost:${port}`,
  reuseExistingServer: false,
  timeout: 120_000,
});

export default defineConfig({
  // One shared in-memory database, so tests run one at a time and in order.
  workers: 1,
  fullyParallel: false,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: `playwright-report${process.env.E2E_PORT_OFFSET ? `-${process.env.E2E_PORT_OFFSET}` : ''}` }]],
  outputDir: `test-results${process.env.E2E_PORT_OFFSET ? `-${process.env.E2E_PORT_OFFSET}` : ''}`,
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  webServer: [
    // The first start downloads MongoDB if it is not cached yet, hence the long timeout.
    { command: 'node server.mjs', url: `${API_ORIGIN}/health`, reuseExistingServer: false, timeout: 600_000 },
    panel('admin-panel', PORTS.admin),
    panel('vendor-panel', PORTS.vendor),
  ],
  projects: [
    { name: 'admin', testDir: 'tests/admin', use: { baseURL: PANEL_URLS.admin } },
    { name: 'vendor', testDir: 'tests/vendor', use: { baseURL: PANEL_URLS.vendor } },
    { name: 'flows', testDir: 'tests/flows' },
    { name: 'smoke', testDir: 'tests', testMatch: 'smoke.spec.js' },
  ],
});
