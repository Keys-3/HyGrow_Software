import express from 'express';
import path from 'node:path';
import { getTransport } from '../services/mailTransport.js';
import { contactMessageHtml } from '../services/transactionalEmails.js';
import { prepareImageUpload } from '../utils/imageUpload.js';
import { text } from '../utils/validation.js';
import { HttpError } from '../utils/errors.js';
export function createContactRouter(deps = {}) {
  const router = express.Router();
  router.post('/', async (req, res) => {
    const body = req.body || {};
    if (body.to) throw new HttpError(400, 'Recipients cannot be specified.');
    const attachments = body.attachments ?? [];
    if (!Array.isArray(attachments) || attachments.length > 1) throw new HttpError(400, 'At most one image attachment is allowed.');
    const safeAttachments = [];
    for (const attachment of attachments) {
      if (!attachment || Object.keys(attachment).some(key => !['filename', 'content', 'encoding'].includes(key)) || attachment.encoding !== 'base64') throw new HttpError(400, 'Only inline images are allowed.');
      const name = path.posix.basename(path.win32.basename(text(attachment.filename, 'filename', 200)));
      const photo = await prepareImageUpload(attachment.content);
      safeAttachments.push({ filename: (path.parse(name).name || 'image') + photo.extension, content: photo.bytes, contentType: photo.mimeType });
    }
    const subject = text(body.subject, 'subject', 200);
    const message = text(body.text, 'message', 10000);
    const replyTo = text(body.replyTo, 'email', 254);
    if (/[\r\n]/.test(subject) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(replyTo)) throw new HttpError(400, 'Enter a valid email and subject.');
    const info = await (deps.getTransport || getTransport)().sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: deps.supportEmail || process.env.SUPPORT_EMAIL || process.env.SMTP_USER,
      subject: '[HyGrow] ' + subject, text: message, html: contactMessageHtml(subject, message), replyTo, attachments: safeAttachments,
      disableFileAccess: true, disableUrlAccess: true,
    });
    res.json({ success: true, messageId: info.messageId });
  });
  return router;
}
