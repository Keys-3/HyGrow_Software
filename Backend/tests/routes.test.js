import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as email from '../routes/email.js';
import { errorHandler } from '../utils/errors.js';
import { request } from './helpers.js';

function appFor(router) { const app = express(); app.use(router); app.use(errorHandler); return app; }

test('public contact sends to configured mailbox without signing in', async () => {
 let sent;
 const app = appFor(email.createContactRouter({ supportEmail: 'support@example.com', getTransport: () => ({ sendMail: async mail => { sent = mail; return { messageId: 'contact-test' }; } }) }));
 const response = await request(app, '/', { subject: 'Crop inquiry', text: 'Hello team', replyTo: 'visitor@example.com' });
 assert.equal(response.status, 200);
 assert.equal(sent.to, 'support@example.com');
 assert.equal(sent.replyTo, 'visitor@example.com');
 assert.match(sent.html, /Hello team/);
 assert.equal(sent.disableFileAccess, true);
 assert.equal((await request(app, '/', { subject: 'Hi', text: 'Hello', replyTo: 'invalid' })).status, 400);
 assert.equal((await request(app, '/', { subject: 'Hi', text: 'Hello', replyTo: 'visitor@example.com', to: 'attacker@example.com' })).status, 400);
 assert.equal((await request(app, '/', { subject: 'Hi', text: 'Hello', replyTo: 'visitor@example.com', attachments: [{ path: '/private' }] })).status, 400);
});
