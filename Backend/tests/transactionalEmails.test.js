import assert from 'node:assert/strict';
import test from 'node:test';
import nodemailer from 'nodemailer';
import { configuredEmailSender, getTransport } from '../services/mailTransport.js';
import { passwordResetEmail, sensorAlertEmail, verificationEmail, welcomeEmail } from '../services/transactionalEmails.js';

test('SMTP requires TLS on both implicit TLS and STARTTLS ports', () => {
  const env = { SMTP_HOST: 'mail.example.test', SMTP_USER: 'test', SMTP_PASS: 'fixture' };
  const startTls = getTransport(env).options;
  assert.equal(startTls.port, 587);
  assert.equal(startTls.secure, false);
  assert.equal(startTls.requireTLS, true);
  const implicitTls = getTransport({ ...env, SMTP_PORT: '465' }).options;
  assert.equal(implicitTls.secure, true);
  assert.equal(implicitTls.requireTLS, false);
});

test('verification shows the same six digits and expiration in HTML and plain text', async () => {
  const message = verificationEmail('012345');
  assert.match(message.subject, /HyGrow/);
  for (const format of [message.html, message.text]) {
    assert.match(format, /012345/);
    assert.match(format, /10 minutes/);
  }
  const sendEmail = configuredEmailSender({ SMTP_HOST: 'example.test', SMTP_USER: 'sender@example.test',
    SMTP_PASS: 'fixture', SMTP_FROM: 'HyGrow <sender@example.test>' },
  () => nodemailer.createTransport({ streamTransport: true, buffer: true }));
  const delivery = await sendEmail('grower@example.test', message.subject, message.text, message.html);
  assert.deepEqual(delivery.envelope.to, ['grower@example.test']);
  assert.match(delivery.message.toString(), /multipart\/alternative/);
  assert.match(delivery.message.toString(), /Content-Type: text\/plain/);
  assert.match(delivery.message.toString(), /Content-Type: text\/html/);
});

test('welcome escapes personalized content and gives each account role a relevant next step', () => {
  const farmer = welcomeEmail({ name: 'A & <b>B</b>', role: 'farmer' }, 'https://grow.example.test');
  assert.match(farmer.html, /A &amp; &lt;b&gt;B&lt;\/b&gt;/);
  assert.match(farmer.text, /pair your first device/i);
  assert.match(farmer.html, /href="https:\/\/grow\.example\.test\/login"/);
  assert.match(farmer.text, /https:\/\/grow\.example\.test\/login/);

  const customer = welcomeEmail({ name: 'Buyer', role: 'customer' }, 'https://grow.example.test@other.example.test');
  assert.match(customer.text, /browse the marketplace/i);
  assert.doesNotMatch(customer.html, /href=/);
});

test('reset emails keep the exact link actionable and reject unsafe links', () => {
  const resetUrl = 'https://grow.example.test/reset?mode=resetPassword&oobCode=A_1';
  const message = passwordResetEmail(resetUrl);
  assert.match(message.html, /href="https:\/\/grow\.example\.test\/reset\?mode=resetPassword&amp;oobCode=A_1"/);
  assert.ok(message.text.includes(resetUrl));
  assert.throws(() => passwordResetEmail('javascript:alert(1)'), /HTTPS/);
  assert.throws(() => passwordResetEmail('https://grow.example.test@other.example.test'), /HTTPS/);
  assert.match(passwordResetEmail().html, /href="%LINK%"/);
});

test('sensor alerts escape board names and preserve all threshold details', () => {
  const message = sensorAlertEmail('<script>name</script>', [
    { severity: 'critical', text: 'Air temperature above limit (30 °C)' },
    { severity: 'warning', text: 'Water level below limit (18 %)' },
  ]);
  assert.match(message.html, /&lt;script&gt;name&lt;\/script&gt;/);
  assert.doesNotMatch(message.html, /<script>/i);
  for (const format of [message.html, message.text]) {
    assert.match(format, /Air temperature above limit \(30 °C\)/);
    assert.match(format, /Water level below limit \(18 %\)/);
  }
});
