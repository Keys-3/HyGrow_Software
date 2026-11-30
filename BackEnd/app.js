import express from 'express';
import cors from 'cors';
import diseaseRoutes from './routes/disease.js';
import growthRoutes from './routes/growthPrediction.js';
import emailRoutes, { createContactRouter } from './routes/email.js';
import paymentRoutes from './routes/payment.js';
import ordersRoutes from './routes/orders.js';
import chatRoutes from './routes/chat.js';
import dailyLogsRoutes from './routes/dailyLogs.js';
import { createAccountsRouter } from './routes/accounts.js';
import { createDeviceSetupRouter } from './routes/deviceSetup.js';
import { requireAccount, requireAuth } from './middleware/auth.js';
import { createRateLimit } from './middleware/rateLimit.js';
import { errorHandler, HttpError } from './utils/errors.js';
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  const origins = (process.env.ALLOWED_ORIGINS || 'http://localhost:8081,http://localhost:19006').split(',').map(value => value.trim()).filter(Boolean);
  if (process.env.RENDER_EXTERNAL_URL === 'https://hygrow.onrender.com') {
    origins.push('https://hygrow-virid.vercel.app');
  }
  app.use(cors({ origin(origin, callback) {
    if (!origin || origins.includes(origin)) callback(null, true);
    else callback(new HttpError(403, 'Origin is not allowed.'));
  }, methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Authorization', 'Content-Type'] }));
  app.use('/api/device-setup', express.json({ limit: '64kb', strict: true }), createDeviceSetupRouter());
  app.use(express.json({ limit: '7mb', strict: true }));
  app.use('/api/contact', createRateLimit({ max: 5, windowMs: 3600000 }), createContactRouter());
  const limited = createRateLimit();
  app.use(['/api', '/growth', '/chat'], requireAuth, requireAccount, limited);
  app.use('/growth', growthRoutes);
  app.use('/chat', chatRoutes);
  app.use('/api/chat', chatRoutes);
  app.use('/api/email', createRateLimit({ max: 5, windowMs: 3600000 }), emailRoutes);
  app.use('/api/payment', paymentRoutes);
  app.use('/api/orders', ordersRoutes);
  app.use('/api/account', createAccountsRouter());
  app.use('/api/daily-sensor-logs', dailyLogsRoutes);
  app.use('/api', diseaseRoutes);
  app.get('/', (req, res) => res.json({ success: true, message: 'HyGrow Backend Running' }));
  app.use((req, res) => res.status(404).json({ success: false, message: 'Endpoint not found.' }));
  app.use(errorHandler);
  return app;
}
