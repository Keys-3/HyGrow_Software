import { createHash, randomBytes, randomInt } from 'node:crypto';
import { configuredEmailSender } from './mailTransport.js';
import { sensorAlertEmail, verificationEmail } from './transactionalEmails.js';
import { HttpError } from '../utils/errors.js';
import { deviceTargetsAt, rangeSeverity } from '../utils/cropTargets.js';

const channels = ['app', 'email', 'sms'];
const severities = ['warning', 'critical'];
const contactChannels = ['email', 'sms'];
const codePattern = /^\d{6}$/;
const phonePattern = /^\+[1-9]\d{7,14}$/;
const sensors = {
  temperature: ['temp_c', 'dht', 'Air temperature', '°C'],
  humidity: ['humidity', 'dht', 'Humidity', '%'],
  vpd: ['vpd_kpa', 'dht', 'VPD', 'kPa'],
  ph: ['ph_val', 'ph', 'pH', ''],
  tds: ['tds_ppm', 'tds', 'TDS', 'ppm'],
  waterTemp: ['water_temp_c', 'water_temp', 'Water temperature', '°C'],
  waterLevel: ['wl_percent', 'water_level', 'Water level', '%'],
  lightIntensity: ['lux', 'light', 'Light intensity', 'lux'],
};

export const sensorNotificationSchema = `
  CREATE TABLE IF NOT EXISTS hygrow_notification_contacts (
    uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    channel text NOT NULL CHECK (channel IN ('email', 'sms')),
    address text NOT NULL,
    verified boolean NOT NULL DEFAULT false,
    salt text,
    code_hash text,
    expires_at timestamptz,
    attempts integer NOT NULL DEFAULT 0,
    PRIMARY KEY (uid, channel)
  );
  CREATE TABLE IF NOT EXISTS hygrow_notification_deliveries (
    uid uuid NOT NULL REFERENCES hygrow_accounts(uid) ON DELETE CASCADE,
    device_id text NOT NULL,
    channel text NOT NULL,
    fingerprint text NOT NULL,
    retry_at timestamptz NOT NULL,
    PRIMARY KEY (uid, device_id, channel)
  );
`;

const digest = value => createHash('sha256').update(value).digest('hex');
const contactAddress = (account, channel) => channel === 'email' ? account.email
  : (account.phone ?? '').replace(/[\s()-]/g, '');

function notificationPreferences(value) {
  return Object.fromEntries(severities.map(severity => [
    severity, Object.fromEntries(channels.map(channel => [
      channel, typeof value?.[severity]?.[channel] === 'boolean' ? value[severity][channel] : channel === 'app',
    ])),
  ]));
}

export function sensorAlertsForDelivery(device, latest, preferences, channel, now, visibility = {}) {
  const age = now - Date.parse(latest?.lastUpdated) + latest?.sampleAgeMs;
  const maxAge = Math.max(30_000, 3 * (latest?.uploadIntervalMs ?? 0), 3 * (latest?.readIntervalMs ?? 0));
  if (!device.activeCycleId || !Number.isFinite(age) || age > maxAge) return null;
  const targets = deviceTargetsAt(device, now - age);
  return Object.entries(sensors).flatMap(([key, [field, health, label, unit]]) => {
    const range = targets[key];
    const status = latest.sensorStatus?.[health];
    const reading = latest[field];
    if (visibility[key] === false || !range || !status?.enabled || status.state !== 'healthy' || status.simulated ||
        !Number.isFinite(reading) || (key === 'tds' && latest.tds_comp_using_fake_water_temp)) return [];
    const high = reading > range.max;
    const low = reading < range.min;
    if (!high && !low) return [];
    const severity = rangeSeverity(reading, range);
    if (!preferences[severity][channel]) return [];
    const direction = high ? 'above' : 'below';
    return [{ key: key + ':' + severity + ':' + direction, severity,
      text: `${label} ${direction} limit (${Number(reading.toFixed(2))}${unit ? ' ' + unit : ''})` }];
  });
}

export function createSensorNotifications({ pool, getRedis, devices, senders = { email: configuredEmailSender() }, now = Date.now }) {
  const available = contactChannels.filter(channel => senders[channel]);

  async function settings(account, queryable = pool) {
    const { rows } = await queryable.query('SELECT channel, address, verified FROM hygrow_notification_contacts WHERE uid = $1', [account.uid]);
    return {
      preferences: notificationPreferences(account.preferences?.notifications),
      contacts: Object.fromEntries(contactChannels.map(channel => {
        const address = contactAddress(account, channel);
        const valid = channel === 'email' ? Boolean(address) : phonePattern.test(address);
        const verified = rows.some(row => row.channel === channel && row.address === address && row.verified);
        return [channel, { configured: Boolean(senders[channel]), address: valid ? address : null, verified }];
      })),
    };
  }

  return {
    settings,
    async save(account, value) {
      if (!value || Object.keys(value).length !== severities.length || severities.some(severity =>
        !value[severity] || Object.keys(value[severity]).length !== channels.length ||
        channels.some(channel => typeof value[severity][channel] !== 'boolean'))) {
        throw new HttpError(400, 'Invalid notification preferences.');
      }
      const current = await settings(account);
      for (const channel of contactChannels) {
        const newlyEnabled = severities.some(severity => value[severity][channel] && !current.preferences[severity][channel]);
        if (newlyEnabled && (!current.contacts[channel].verified || !current.contacts[channel].configured)) {
          throw new HttpError(409, 'Verify your ' + (channel === 'email' ? 'email address' : 'phone number') + ' before enabling alerts.');
        }
      }
      await pool.query(`UPDATE hygrow_accounts SET preferences = preferences || jsonb_build_object('notifications', $2::jsonb)
        WHERE uid = $1`, [account.uid, JSON.stringify(value)]);
      return { ...current, preferences: value };
    },
    async verify(account, channel, code) {
      if (!contactChannels.includes(channel)) throw new HttpError(404, 'Unknown notification channel.');
      if (!senders[channel]) throw new HttpError(503, 'This delivery channel is unavailable.');
      const address = contactAddress(account, channel);
      if (!address || (channel === 'sms' && !phonePattern.test(address))) {
        throw new HttpError(400, 'Add your phone number with its country code in Account.');
      }
      if (code !== undefined) {
        if (typeof code !== 'string' || !codePattern.test(code)) throw new HttpError(400, 'Enter a six-digit code.');
        const { rows } = await pool.query(`SELECT salt FROM hygrow_notification_contacts WHERE uid=$1 AND channel=$2 AND address=$3
          AND NOT verified AND attempts < 5 AND expires_at > now()`, [account.uid, channel, address]);
        const salt = rows[0]?.salt;
        if (!salt) throw new HttpError(400, 'That code expired. Request a new code.');
        const result = await pool.query(`UPDATE hygrow_notification_contacts SET attempts=attempts+1, verified=(code_hash=$5),
          code_hash=CASE WHEN code_hash=$5 THEN NULL ELSE code_hash END
          WHERE uid=$1 AND channel=$2 AND address=$3 AND salt=$4 AND NOT verified AND attempts<5 AND expires_at>now()
          RETURNING verified`, [account.uid, channel, address, salt, digest(salt + code)]);
        if (!result.rows[0]?.verified) throw new HttpError(400, 'The code is incorrect or expired.');
        return settings(account);
      }

      const existing = await settings(account);
      if (existing.contacts[channel].verified) return existing;
      const redis = await getRedis();
      const allowed = await redis.withAbortSignal(AbortSignal.timeout(2500)).set(
        'hygrow:notify-verify:' + digest(channel + ':' + address), '1', { NX: true, EX: 300 },
      );
      if (!allowed) throw new HttpError(429, 'Wait five minutes before requesting another code.');
      const challenge = String(randomInt(0, 1_000_000)).padStart(6, '0');
      const salt = randomBytes(24).toString('hex');
      await pool.query(`INSERT INTO hygrow_notification_contacts (uid,channel,address,salt,code_hash,expires_at)
        VALUES ($1,$2,$3,$4,$5,now()+interval '10 minutes') ON CONFLICT (uid,channel) DO UPDATE
        SET address=excluded.address, salt=excluded.salt, code_hash=excluded.code_hash, expires_at=excluded.expires_at,
          verified=false, attempts=0`, [account.uid, channel, address, salt, digest(salt + challenge)]);
      if (channel === 'email') {
        const { subject, text, html } = verificationEmail(challenge);
        await senders.email(address, subject, text, html);
      } else {
        await senders[channel](address, 'HyGrow verification', 'Your code is ' + challenge + '. It expires in 10 minutes.');
      }
      return existing;
    },
    async deliver() {
      if (!available.length) return;
      const { rows } = await pool.query(`SELECT a.uid, a.email, a.phone, a.preferences, c.channel, c.address
        FROM hygrow_notification_contacts c JOIN hygrow_accounts a ON a.uid=c.uid
        WHERE c.verified AND c.channel=ANY($1::text[]) AND (
          a.preferences #> ARRAY['notifications','warning',c.channel]='true'::jsonb
          OR a.preferences #> ARRAY['notifications','critical',c.channel]='true'::jsonb
        )`, [available]);
      for (const account of rows) {
        const { uid, channel, address } = account;
        if (address !== contactAddress(account, channel)) continue;
        try {
          const paired = await devices.devices(uid);
          for (const device of paired) {
            if (!device.activeCycleId) continue;
            const latest = await devices.latest(uid, device.deviceId);
            const alerts = sensorAlertsForDelivery(device, latest, notificationPreferences(account.preferences.notifications), channel, now(),
              account.preferences.farmerFeatures?.sensors);
            if (!alerts) continue;
            const key = [uid, device.deviceId, channel];
            if (!alerts.length) {
              await pool.query(`UPDATE hygrow_notification_deliveries SET fingerprint='' WHERE uid=$1 AND device_id=$2 AND channel=$3 AND fingerprint<>''`, key);
              continue;
            }
            const fingerprint = [device.ownershipEpoch, device.activeCycleId, ...alerts.map(alert => alert.key)].join('|');
            const claim = await pool.query(`INSERT INTO hygrow_notification_deliveries AS delivery (uid,device_id,channel,fingerprint,retry_at)
              SELECT $1,$2,$3,$4,now()+interval '5 minutes'
              FROM hygrow_accounts account JOIN hygrow_notification_contacts contact ON contact.uid=account.uid
              WHERE account.uid=$1 AND contact.channel=$3 AND contact.address=$5 AND contact.verified
                AND NOT EXISTS (SELECT FROM unnest($6::text[]) AS kind(severity)
                  WHERE account.preferences #> ARRAY['notifications',kind.severity,$3] IS DISTINCT FROM 'true'::jsonb)
              ON CONFLICT (uid,device_id,channel) DO UPDATE
              SET fingerprint=excluded.fingerprint,retry_at=excluded.retry_at
              WHERE delivery.fingerprint<>excluded.fingerprint AND delivery.retry_at<=now() RETURNING uid`,
            [...key, fingerprint, address, [...new Set(alerts.map(alert => alert.severity))]]);
            if (!claim.rowCount) continue;
            try {
              if (channel === 'email') {
                const { subject, text, html } = sensorAlertEmail(device.name, alerts);
                await senders.email(address, subject, text, html);
              } else {
                await senders[channel](address, 'HyGrow sensor alert', device.name + '\n' + alerts.map(alert => alert.text).join('\n'));
              }
            } catch {
              await pool.query(`UPDATE hygrow_notification_deliveries SET fingerprint='', retry_at=now()+interval '1 minute'
                WHERE uid=$1 AND device_id=$2 AND channel=$3 AND fingerprint=$4`, [...key, fingerprint]);
            }
          }
        } catch {
          console.warn('Could not check sensor notification delivery.');
        }
      }
    },
  };
}
