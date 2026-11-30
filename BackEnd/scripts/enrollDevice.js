import { getDatabase } from '../services/firebase.js';
import { identifier, requiredText } from '../services/deviceCycles.js';

async function main() {
  const [id, hardware, displayName] = process.argv.slice(2);
  if (process.stdin.isTTY || !id || !hardware || id.length > 31) {
    throw new Error('Usage: pipe the board key into node scripts/enrollDevice.js DEVICE_ID HARDWARE_ID [NAME].');
  }
  const deviceId = identifier(id);
  const hardwareId = identifier(hardware, 'Hardware ID');
  const defaultName = displayName ? requiredText(displayName, 'Device name', 60) : 'HyGrow-' + deviceId.slice(-4).toUpperCase();
  let key = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    key += chunk;
    if (key.length > 70) throw new Error('The board key must be 64 lowercase hexadecimal characters.');
  }
  const bootstrapKey = key.trim();
  if (!/^[a-f0-9]{64}$/.test(bootstrapKey)) throw new Error('The board key must be 64 lowercase hexadecimal characters.');

  const db = await getDatabase();
  try {
    await db.collection('deviceRegistry').doc(deviceId).create({
      deviceId, hardwareId, defaultName, bootstrapKey,
      ownerUid: null, ownershipEpoch: 0, resetCounter: -1, createdAt: new Date(),
    });
  } catch (error) {
    if (error.code === 6 || error.code === 'already-exists') throw new Error('This Device ID is already enrolled. Existing records are preserved.');
    throw new Error('Enrollment failed. Verify the backend service identity and Firebase project.');
  }
  console.log('Enrolled ' + deviceId + '.');
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
