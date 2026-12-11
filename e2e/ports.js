// Ports for one e2e run. E2E_PORT_OFFSET shifts all three, so separate runs (e.g. one per project) can go side by side:
//   E2E_PORT_OFFSET=10 npx playwright test --project=vendor   → API 4310, admin 5390, vendor 5391
const offset = Number(process.env.E2E_PORT_OFFSET ?? 0);
export const PORTS = { api: 4300 + offset, admin: 5380 + offset, vendor: 5381 + offset };
export const API_ORIGIN = `http://localhost:${PORTS.api}`;
export const API_BASE = `${API_ORIGIN}/api/v1`;
export const PANEL_URLS = { admin: `http://localhost:${PORTS.admin}`, vendor: `http://localhost:${PORTS.vendor}` };
