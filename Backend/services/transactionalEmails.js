const escapes = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = value => value.replace(/[&<>"']/g, character => escapes[character]);

function httpsUrl(value) {
  const url = URL.parse(value ?? '');
  return url?.protocol === 'https:' && !url.username && !url.password ? url : null;
}

function renderEmail({ subject, title, paragraphs, action, code, items = [], note }) {
  const text = [title, ...paragraphs, code, ...items.map(item => `• ${item}`),
    action && `${action.label}\n${action.url}`, note, 'HyGrow'].filter(Boolean).join('\n\n');
  const bodyCopy = paragraphs.map(paragraph =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:25px;color:#42534A;overflow-wrap:anywhere">${escapeHtml(paragraph).replace(/\r\n?|\n/g, '<br>')}</p>`).join('');
  const codeBlock = code ? `
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:6px 0 20px">
      <tr><td align="center" bgcolor="#E5EBE1" style="padding:20px 12px;border-radius:12px;color:#0E4F3B;
          font:700 32px/38px 'Courier New',monospace;letter-spacing:5px">${escapeHtml(code)}</td></tr>
    </table>` : '';
  const itemBlock = items.length ? `
    <ul style="margin:0 0 20px;padding:14px 22px 14px 38px;background:#F1F5EE;border-radius:12px;color:#233E34;
        font-size:15px;line-height:24px">
      ${items.map(item => `<li style="margin:0 0 4px">${escapeHtml(item)}</li>`).join('')}
    </ul>` : '';
  const actionBlock = action ? `
    <table role="presentation" cellspacing="0" cellpadding="0" style="margin:6px 0 18px">
      <tr><td bgcolor="#0E4F3B" style="border-radius:10px">
        <a href="${escapeHtml(action.url)}" style="display:inline-block;border:1px solid #0E4F3B;border-radius:10px;
            padding:13px 20px;color:#FFFFFF;font-size:16px;font-weight:700;text-decoration:none">${escapeHtml(action.label)}</a>
      </td></tr>
    </table>` : '';
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;background:#E5EBE1;font-family:Arial,sans-serif;-webkit-text-size-adjust:100%">
  <span style="display:none;max-height:0;opacity:0;overflow:hidden;mso-hide:all">${escapeHtml(title)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#E5EBE1">
    <tr><td align="center" style="padding:24px 12px">
      <!--[if mso]><table role="presentation" width="560" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#FFFFFF"
          style="max-width:560px;border:1px solid #CDDACF;border-radius:16px;overflow:hidden">
        <tr><td bgcolor="#0E4F3B" style="padding:18px 24px;border-bottom:4px solid #A9BD9B;color:#FFFFFF;
            font-size:17px;font-weight:700;letter-spacing:2px">HYGROW</td></tr>
        <tr><td bgcolor="#FFFFFF" style="padding:26px 24px 24px;color:#14281F">
          <h1 style="margin:0 0 14px;font-family:Georgia,serif;font-size:32px;line-height:37px;color:#14281F;
              overflow-wrap:anywhere">${escapeHtml(title)}</h1>
          ${bodyCopy}${codeBlock}${itemBlock}${actionBlock}
          ${note ? `<p style="margin:0;font-size:14px;line-height:21px;color:#54675B">${escapeHtml(note)}</p>` : ''}
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, text, html };
}

export function welcomeEmail({ name, role }, publicOrigin) {
  const origin = httpsUrl(publicOrigin);
  const action = origin && { label: 'Open HyGrow', url: new URL('/login', origin).href };
  return renderEmail({
    subject: 'Welcome to HyGrow',
    title: 'Welcome to HyGrow',
    paragraphs: [`Hi ${name}, your HyGrow account is ready.`, role === 'farmer'
      ? 'Open Manage Devices in the mobile app to pair your first device. Then choose a crop in Plant Logs and follow its readings on the dashboard.'
      : 'Open HyGrow to browse the marketplace and find produce from growers.'],
    action,
  });
}

export function verificationEmail(code) {
  return renderEmail({
    subject: 'Your HyGrow verification code',
    title: 'Verify your email',
    paragraphs: ['Enter this code in HyGrow’s notification settings to verify your email address. It expires in 10 minutes.'],
    code,
    note: 'If you did not request a code, you can ignore this email.',
  });
}

export function sensorAlertEmail(deviceName, alerts) {
  return renderEmail({
    subject: 'HyGrow sensor alert',
    title: 'Check your sensor readings',
    paragraphs: [`Readings for ${deviceName} are outside your crop’s target range.`],
    items: alerts.map(({ severity, text }) => `${severity === 'critical' ? 'Critical' : 'Warning'} · ${text}`),
    note: 'Open the HyGrow dashboard to see the latest readings.',
  });
}

export function contactMessageHtml(subject, message) {
  return renderEmail({ subject, title: subject, paragraphs: [message] }).html;
}

export function passwordResetEmail(resetUrl) {
  const url = resetUrl === undefined ? '%LINK%' : httpsUrl(resetUrl)?.href;
  if (!url) throw new TypeError('Password reset links must use HTTPS.');
  return renderEmail({
    subject: 'Reset your HyGrow password',
    title: 'Reset your password',
    paragraphs: ['Use the link below to choose a new password for your HyGrow account. It expires in 20 minutes.'],
    action: { label: 'Reset password', url },
    note: 'If you did not request a password reset, you can ignore this email.',
  });
}

export function passwordResetCodeEmail(code) {
  return renderEmail({
    subject: 'Your HyGrow password reset code',
    title: 'Reset your password',
    paragraphs: ['Enter this code in HyGrow to reset your password. It expires in 10 minutes.'],
    code,
    note: 'If you did not request a password reset, you can ignore this email.',
  });
}

export function accountEmailVerification(url) {
  return renderEmail({
    subject: 'Verify your HyGrow sign-in email',
    title: 'Verify your email',
    paragraphs: ['Confirm that you can receive email at this address so you can use it to recover your HyGrow account. This link expires in 20 minutes.'],
    action: { label: 'Verify email', url },
    note: 'If you did not request this link, you can ignore it.',
  });
}

export function accountEmailChange(url, currentAddress, newEmail) {
  return renderEmail({
    subject: 'Confirm your HyGrow email change',
    title: 'Confirm your email change',
    paragraphs: [currentAddress
      ? `HyGrow received a request to change your sign-in email to ${newEmail}. Approve it here if you requested the change.`
      : 'HyGrow received a request to use this address as the new sign-in email for an account.',
    'Both inboxes must approve within 20 minutes.'],
    action: { label: 'Review email change', url },
    note: 'If you did not request this change, leave the link unopened. Your sign-in email stays the same until both addresses approve.',
  });
}

export function passwordResetNotice() {
  return renderEmail({
    subject: 'Your HyGrow password changed',
    title: 'Your password was reset',
    paragraphs: ['HyGrow signed your account out on all devices. Sign in again using your new password.'],
    note: 'If you did not reset your password, contact HyGrow support.',
  });
}
