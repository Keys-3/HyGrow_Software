import nodemailer from 'nodemailer';
import { HttpError } from '../utils/errors.js';

export function getTransport(env = process.env) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) throw new HttpError(503, 'Email is not configured.');
  const port = Number(env.SMTP_PORT || 587);
  return nodemailer.createTransport({ host: SMTP_HOST, port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS }, disableFileAccess: true, disableUrlAccess: true,
    connectionTimeout: 10000, socketTimeout: 15000 });
}

export function configuredEmailSender(env = process.env, transport = getTransport) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return null;
  return async (to, subject, text, html) => transport(env).sendMail({
    from: SMTP_FROM || SMTP_USER, to: { address: to }, subject, text, html,
  });
}
