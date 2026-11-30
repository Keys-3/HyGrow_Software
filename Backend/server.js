import 'dotenv/config';
import { createApp } from './app.js';
import { coolifyAuthLimits, createCoolifyApp } from './coolifyApp.js';
import { createRequireAuth } from './middleware/auth.js';
import { createDeviceSetupRouter } from './routes/deviceSetup.js';
import { createPostgresAccountsRouter } from './routes/postgresAccounts.js';
import { createPostgresGoogleAccountsRouter } from './routes/postgresGoogleAccounts.js';
import { createCoolifyRuntime } from './services/coolifyRuntime.js';
import { createDeviceCredentials } from './services/deviceCredentials.js';
import { createDeviceSetupService } from './services/deviceSetup.js';
import { createPostgresAccounts, postgresAccountsSchema } from './services/postgresAccounts.js';
import { createPostgresDeviceStore } from './services/postgresDeviceStore.js';
import { createPostgresGoogleAccounts } from './services/postgresGoogleAccounts.js';
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
const runtime = createCoolifyRuntime();
let pruneSamples;
async function startCoolify() {
  try {
    const credentials = createDeviceCredentials(process.env.HYGROW_DEVICE_TOKEN_KEY);
    const database = createPostgresDeviceStore(runtime.pool);
    await runtime.pool.query(postgresAccountsSchema);
    await database.initialize();
    const accounts = createPostgresAccounts(runtime.pool);
    const { HYGROW_GOOGLE_CLIENT_ID: googleClientId } = process.env;
    const google = googleClientId ? createPostgresGoogleAccounts({
      pool: runtime.pool, getRedis: runtime.getRedis, accounts, clientId: googleClientId,
    }) : null;
    const authLimits = coolifyAuthLimits(runtime);
    const authenticate = createRequireAuth(token => token.startsWith('hgd1.')
      ? credentials.verify(token)
      : accounts.verifyToken(token));
    pruneSamples = setInterval(() => {
      void database.pruneExpiredSamples().catch(() => console.warn('Could not prune expired sensor samples.'));
    }, 15 * 60_000).unref();
    return createCoolifyApp(runtime, {
      accountRouter: createPostgresAccountsRouter({ accounts, authLimits }),
      googleRouter: google ? createPostgresGoogleAccountsRouter({ google, authLimits: authLimits.slice(0, 1) }) : undefined,
      deviceRouter: createDeviceSetupRouter({
        database: async () => database,
        authenticate,
        service: db => createDeviceSetupService(db, { deviceCredentials: credentials }),
        directCredentials: true,
      }),
    });
  } catch {
    await runtime.close().catch(() => {});
    throw new Error('Could not initialize Coolify storage or device credentials.');
  }
}
const app = runtime ? await startCoolify() : createApp();
const server = app.listen(port, error => {
  if (error) {
    console.error(`HyGrow backend could not listen on port ${port}: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(`HyGrow backend listening on port ${port}`);
});
server.requestTimeout = 60000;
server.headersTimeout = 15000;
if (runtime) {
  const shutdown = () => {
    clearInterval(pruneSamples);
    server.close(() => {
      void runtime.close().catch(() => { process.exitCode = 1; });
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
