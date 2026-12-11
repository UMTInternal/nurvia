// The API for the e2e suite: a throwaway in-memory MongoDB (never the real one) filled with the demo data and the
// realistic seed, on port 4300 with a fixed OTP code and the rate limiters relaxed. Playwright starts this.
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const backend = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../backend');
const fromBackend = (file) => pathToFileURL(path.join(backend, file)).href;
const { MongoMemoryServer } = createRequire(path.join(backend, 'package.json'))('mongodb-memory-server');

const { PORTS, API_ORIGIN, PANEL_URLS } = await import('./ports.js');
const mongo = await MongoMemoryServer.create();
Object.assign(process.env, {
  MONGODB_URI: mongo.getUri('nurvia_e2e'),
  PORT: String(PORTS.api),
  NODE_ENV: 'development',
  JWT_ACCESS_SECRET: 'e2e-access-secret',
  OTP_HASH_SECRET: 'e2e-otp-secret',
  OTP_PROVIDER: 'console',
  OTP_FIXED_CODE: '123456',
  // Tests sign in as the same people again and again: no resend cooldown or hourly cap, and no rate limiting.
  OTP_RESEND_COOLDOWN_SECONDS: '0',
  OTP_MAX_SENDS_PER_HOUR: '100000',
  RATE_LIMIT_DISABLED: 'true',
  JOBS_ENABLED: 'false',
  CORS_ORIGINS: `${PANEL_URLS.admin},${PANEL_URLS.vendor}`,
  PUBLIC_BASE_URL: API_ORIGIN,
  UPLOAD_DIR: path.join(os.tmpdir(), 'nurvia-e2e-uploads'),
});

const { env } = await import(fromBackend('src/config/env.js'));
const { connectDb } = await import(fromBackend('src/config/db.js'));
const { createApp } = await import(fromBackend('src/app.js'));
const { seedDemoData } = await import(fromBackend('scripts/demo-data.js'));
const { printCounts, seedRealisticData } = await import(fromBackend('scripts/seed-realistic.js'));

await connectDb();
await seedDemoData();
printCounts(await seedRealisticData());

createApp().listen(env.port, () => console.info(`Nurvia e2e API on http://localhost:${env.port}/api/v1`));

const stop = async () => { await mongo.stop(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
