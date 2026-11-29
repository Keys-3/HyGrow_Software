function firestoreFields(data: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined).map(([name, value]) => [name, firestoreValue(value)]));
}

function firestoreValue(value: unknown): Record<string, unknown> {
  if (value === null) return { nullValue: null };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(firestoreValue) } };
  if (value && typeof value === 'object') return { mapValue: { fields: firestoreFields(value as Record<string, unknown>) } };
  throw new Error('Invalid reading in daily telemetry.');
}

export type NewDailyDocument = { path: string; data: Record<string, unknown>; serverTimestampField: string };

/** SDK batches upsert. A create-only commit preserves newer logs created concurrently. */
export async function createDailyLogDocuments(projectId: string, token: string, documents: NewDailyDocument[]) {
  const root = `projects/${projectId}/databases/(default)/documents`;
  const writes = documents.map(({ path, data, serverTimestampField }) => ({
    update: { name: root + '/' + path, fields: firestoreFields(data) },
    currentDocument: { exists: false },
    updateTransforms: [{ fieldPath: serverTimestampField, setToServerValue: 'REQUEST_TIME' }],
  }));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  let response: Response;
  try {
    response = await fetch(`https://firestore.googleapis.com/v1/${root}:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  if (response.ok) return;
  // Another client may have created a row since the owner-scoped query.
  const result = await response.json().catch(() => null);
  const status = result?.error?.status;
  if (status === 'ALREADY_EXISTS' || status === 'FAILED_PRECONDITION' || status === 'ABORTED') {
    throw new Error('A newer daily log is available. Retrying sync.');
  }
  throw new Error('Could not create daily telemetry in Firestore.');
}
