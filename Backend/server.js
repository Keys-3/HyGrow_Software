import { fileURLToPath } from 'node:url';
import { configDotenv } from 'dotenv';
import { coolifyAuthLimits, createCoolifyApp } from './coolifyApp.js';
import { createAdminWorkspaceAccess } from './middleware/adminWorkspace.js';
import { createAccountAccess } from './middleware/accountAccess.js';
import { createDeviceSetupRouter } from './routes/deviceSetup.js';
import { createAdminAccountsRouter } from './routes/adminAccounts.js';
import { createPostgresAccountsRouter } from './routes/postgresAccounts.js';
import { createPostgresAiRouter } from './routes/postgresAi.js';
import { createPostgresContactRouter } from './routes/postgresContact.js';
import { createPostgresGoogleAccountsRouter } from './routes/postgresGoogleAccounts.js';
import { createPostgresMarketplaceRouter } from './routes/postgresMarketplace.js';
import { createSensorNotificationsRouter } from './routes/sensorNotifications.js';
import { createWhatsAppWebhookRouter } from './routes/whatsappWebhook.js';
import { createWhatsAppVerification, whatsAppConfig } from './services/whatsappVerification.js';
import { createCoolifyRuntime } from './services/coolifyRuntime.js';
import { createDeviceCredentials } from './services/deviceCredentials.js';
import { createDeviceSetupService } from './services/deviceSetup.js';
import { configuredEmailSender } from './services/mailTransport.js';
import { createAccountRecovery } from './services/accountRecovery.js';
import { createRedisRateLimit } from './services/redisRateLimit.js';
import { createPostgresAccounts, postgresAccountsSchema } from './services/postgresAccounts.js';
import { createPostgresDeviceStore, postgresCropPhotoSchema } from './services/postgresDeviceStore.js';
import { createPostgresGoogleAccounts } from './services/postgresGoogleAccounts.js';
import { createPostgresMarketplace, postgresMarketplaceSchema } from './services/postgresMarketplace.js';
import { createRazorpayCheckout } from './services/razorpayCheckout.js';
import { createSensorNotifications, sensorNotificationSchema } from './services/sensorNotifications.js';
import { createSensorTelemetryArchive } from './services/sensorTelemetryArchive.js';
import { chatArchiveSchema, createChatArchive } from './services/chatArchive.js';
import { createChatGrounding } from './services/chatGrounding.js';
import { createCropSeasonAdvice } from './services/cropSeasonAdvice.js';
import { createChatActions } from './services/chatActions.js';
import { welcomeEmail } from './services/transactionalEmails.js';

const localEnvPath = process.env.DOTENV_CONFIG_PATH;
const { error: envError } = configDotenv({
  path: localEnvPath || fileURLToPath(new URL('.env.local', import.meta.url)),
  quiet: true,
});
if (envError && (localEnvPath || envError.code !== 'ENOENT')) {
  throw new Error('Could not load the backend environment file.');
}

const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be an integer between 1 and 65535.');
const mongoUri = process.env.MONGODB_URI?.trim();
if (process.env.NODE_ENV === 'production' && !mongoUri) {
  throw new Error('MONGODB_URI is required for production sensor telemetry.');
}
const runtime = createCoolifyRuntime();
let pruneSamples, notificationTimer, telemetryArchive, telemetryFlushTimer;
async function startCoolify() {
  try {
    const credentials = createDeviceCredentials(process.env.HYGROW_DEVICE_TOKEN_SIGNING_KEY);
    telemetryArchive = createSensorTelemetryArchive(runtime.pool, mongoUri);
    const database = createPostgresDeviceStore(runtime.pool, { archiveTelemetry: Boolean(telemetryArchive) });
    await runtime.pool.query(postgresAccountsSchema);
    await runtime.pool.query(chatArchiveSchema);
    await runtime.pool.query(postgresMarketplaceSchema);
    await runtime.pool.query(sensorNotificationSchema);
    await runtime.pool.query(postgresCropPhotoSchema);
    await database.initialize();
    if (telemetryArchive) {
      await telemetryArchive.seedLatest();
      let reportedFailure = false;
      function flushTelemetry() {
        void telemetryArchive.flush().then(() => { reportedFailure = false; }).catch(() => {
          if (!reportedFailure) console.warn('MongoDB telemetry delivery paused. Pending samples will be retried.');
          reportedFailure = true;
        });
      }
      telemetryFlushTimer = setInterval(flushTelemetry, 2000).unref();
      flushTelemetry();
    }
    const sendEmail = configuredEmailSender();
    const onRegistered = sendEmail ? account => {
      // A delivery failure must never undo registration or delay the sign-in response.
      void Promise.resolve().then(() => {
        const { subject, text, html } = welcomeEmail(account, process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN);
        return sendEmail(account.email, subject, text, html);
      }).catch(() => console.warn('Could not deliver the HyGrow welcome email.'));
    } : undefined;
    const accounts = createPostgresAccounts(runtime.pool, { onRegistered, adminSignupPasskey: process.env.HYGROW_ADMIN_SIGNUP_PASSKEY });
    const recoveryLimit = (scope, max, key) => createRedisRateLimit(runtime.getRedis, {
      scope, max, key, windowMs: 20 * 60_000,
    });
    const resetEmailKey = req => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : 'invalid';
    const recoveryLimits = {
      reset: [recoveryLimit('reset-ip', 25), recoveryLimit('reset-email', 4, resetEmailKey)],
      confirm: recoveryLimit('account-link-confirm', 30),
      verify: recoveryLimit('sign-in-email-verification', 12),
      contact: recoveryLimit('account-contact-change', 18),
      code: recoveryLimit('password-reset-code', 12),
      phoneVerification: recoveryLimit('account-phone-verification', 20),
    };
    const { HYGROW_GOOGLE_CLIENT_ID: googleClientId } = process.env;
    const google = googleClientId ? createPostgresGoogleAccounts({
      pool: runtime.pool, getRedis: runtime.getRedis, accounts, clientId: googleClientId, onRegistered,
    }) : null;
    const authLimits = coolifyAuthLimits(runtime);
    const devices = createDeviceSetupService(database, {
      deviceCredentials: credentials,
      readRecentTelemetry: telemetryArchive?.recent,
      async lookupAccountNames(uids) {
        const { rows } = await runtime.pool.query('SELECT uid, name FROM hygrow_accounts WHERE uid = ANY($1::uuid[])', [uids]);
        return new Map(rows.map(({ uid, name }) => [uid, name]));
      },
    });
    const senders = { email: sendEmail };
    const notifications = createSensorNotifications({ pool: runtime.pool, getRedis: runtime.getRedis, devices, senders });
    const whatsapp = whatsAppConfig(process.env);
    const phoneVerification = createWhatsAppVerification({ pool: runtime.pool, businessPhone: whatsapp?.businessPhone });
    const access = createAccountAccess({
      accounts, phoneVerification,
      requirePhone: Boolean(whatsapp) && process.env.HYGROW_REQUIRE_VERIFIED_PHONE === 'true',
    });
    const authenticateAccount = access.authenticate;
    const authenticate = access.withDevices(credentials);
    const recovery = createAccountRecovery({
      pool: runtime.pool, sendEmail, publicOrigin: process.env.HYGROW_ACCOUNT_EMAIL_WEB_ORIGIN,
      phoneVerification: {
        ...phoneVerification,
        async forget(uid, client) {
          await phoneVerification.forget(uid, client);
          await client.query("DELETE FROM hygrow_notification_contacts WHERE uid = $1 AND channel = 'sms'", [uid]);
        },
      },
    });
    let delivering = false;
    notificationTimer = setInterval(async () => {
      if (delivering) return;
      delivering = true;
      try { await notifications.deliver(); }
      catch { console.warn('Could not check sensor notification delivery.'); }
      finally { delivering = false; }
    }, 30_000).unref();
    const marketplace = createPostgresMarketplace(runtime.pool, createRazorpayCheckout({
      key: process.env.RAZORPAY_KEY_ID, secret: process.env.RAZORPAY_KEY_SECRET,
      webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
      routeEnabled: process.env.HYGROW_RAZORPAY_ROUTE_ENABLED === 'true',
    }));
    function pruneExpiredData() {
      void database.pruneExpiredSamples().catch(() => console.warn('Could not prune expired sensor samples.'));
      void database.pruneExpiredCropPhotos().catch(() => console.warn('Could not prune expired crop photos.'));
      void runtime.pool.query('DELETE FROM hygrow_account_email_links WHERE expires_at <= now()')
        .catch(() => console.warn('Could not prune expired HyGrow account links.'));
      void runtime.pool.query('DELETE FROM hygrow_password_reset_codes WHERE expires_at <= now()')
        .catch(() => console.warn('Could not prune expired password reset codes.'));
      void runtime.pool.query('DELETE FROM hygrow_whatsapp_verifications WHERE expires_at <= now()')
        .catch(() => console.warn('Could not prune expired WhatsApp challenges.'));
      void marketplace.reconcileExpiredPayments().catch(() => console.warn('Could not reconcile expired Marketplace payments.'));
    }
    pruneSamples = setInterval(pruneExpiredData, 15 * 60_000).unref();
    pruneExpiredData();
    const chatArchive = createChatArchive(runtime.pool);
    return createCoolifyApp(runtime, {
      behindCoolifyProxy: process.env.HYGROW_BEHIND_COOLIFY_PROXY === 'true',
      telemetryArchive,
      adminRouter: createAdminAccountsRouter({ pool: runtime.pool, authenticate: authenticateAccount, devices, marketplace, chatArchive }),
      accountRouter: createPostgresAccountsRouter({ accounts, authLimits, recovery, recoveryLimits, access }),
      googleRouter: google ? createPostgresGoogleAccountsRouter({ google, authLimits: authLimits.slice(0, 1), access }) : undefined,
      aiRouter: createPostgresAiRouter({
        authenticate: authenticateAccount, getRedis: runtime.getRedis,
        workspaceAccess: createAdminWorkspaceAccess(runtime.pool, 'chat'),
        providers: { chat: { archive: chatArchive, retrieve: createChatGrounding(devices, Date.now, marketplace),
          actions: createChatActions({ getRedis: runtime.getRedis, devices, marketplace, accounts }),
          seasonAdvice: createCropSeasonAdvice(), fallbackModel: 'gemini-flash-lite-latest' } },
      }),
      marketplaceRouter: createPostgresMarketplaceRouter({ marketplace, authenticate: authenticateAccount, workspaceAccess: createAdminWorkspaceAccess(runtime.pool, 'market') }),
      contactRouter: createPostgresContactRouter({ getRedis: runtime.getRedis }),
      notificationRouter: createSensorNotificationsRouter({ authenticate: authenticateAccount, notifications, getRedis: runtime.getRedis }),
      whatsappWebhookRouter: whatsapp && createWhatsAppWebhookRouter({ ...whatsapp, receive: phoneVerification.receive }),
      deviceRouter: createDeviceSetupRouter({
        database: async () => database,
        authenticate,
        service: () => devices,
        workspaceAccess: createAdminWorkspaceAccess(runtime.pool, 'devices'),
      }),
    });
  } catch {
    clearInterval(telemetryFlushTimer);
    await telemetryArchive?.close().catch(() => {});
    await runtime.close().catch(() => {});
    throw new Error('Could not initialize Coolify storage or device credentials.');
  }
}
const app = await startCoolify();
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
    clearInterval(notificationTimer);
    clearInterval(telemetryFlushTimer);
    server.close(() => {
      void Promise.resolve(telemetryArchive?.close()).finally(() => runtime.close()).catch(() => { process.exitCode = 1; });
    });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}
