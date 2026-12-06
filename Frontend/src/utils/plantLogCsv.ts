function cell(value: unknown) {
  const text = value == null ? '' : String(value);
  const safe = typeof value === 'string' && /^[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}
const SENSOR_COLUMNS = {
  temperature: 'AirTemp_C', humidity: 'Humidity_Pct', ph: 'pH', tds: 'TDS_ppm',
  waterTemp: 'WaterTemp_C', waterLevel: 'WaterLevel_Pct', lightIntensity: 'Light_Lux', vpd: 'VPD_kPa',
};
const SENSOR_KEYS = Object.keys(SENSOR_COLUMNS) as (keyof typeof SENSOR_COLUMNS)[];

export function buildPlantLogCsv(
  plant: any,
  records: any[],
  photoLinks: Record<string, string> = {},
  visibleSensorKeys: readonly string[] = SENSOR_KEYS,
  includePhotoGallery = true,
) {
  const sensorKeys = SENSOR_KEYS.filter(key => visibleSensorKeys.includes(key));
  const hasSensors = sensorKeys.length > 0;
  const showCompliance = sensorKeys.length === SENSOR_KEYS.length;
  const sensorJson = (values: Record<string, unknown> = {}) => JSON.stringify(
    Object.fromEntries(sensorKeys.filter(key => Object.hasOwn(values, key)).map(key => [key, values[key]])),
  );
  const headers = [
    'PlantId', 'PlantName', 'Category', 'DayNumber', 'Date', 'Timestamp', 'Stage', 'SensorSetId', 'DeviceId', 'Source',
    ...sensorKeys.map(key => SENSOR_COLUMNS[key]),
    ...(showCompliance ? ['OptimalStatus'] : []),
    ...(hasSensors ? ['SampleCount', 'TargetPeriod', 'TargetTimezone', 'AppliedTargets_JSON', 'DayAverages_JSON', 'NightAverages_JSON'] : []),
    ...(showCompliance ? ['CompliancePercent'] : []),
    'PhotosCount', 'PhotoNames', 'PhotoLinks', 'PhotoGallery', 'PhotoCapturedAt', 'PhotoNotes', 'Notes',
  ];
  const rows = records.map((record) => {
    const readings = record.readings || {};
    const photos: Array<{ name: string; timestamp: string; notes: string; link: string }> = (record.photos || [])
      .filter((photo: any) => photo.imageUrl).map((photo: any, index: number) => ({
        name: photoLinks[photo.imageUrl]?.split('/').pop() || photo.id || 'Photo ' + (index + 1),
        timestamp: photo.timestamp || '',
        notes: photo.notes || '',
        link: photoLinks[photo.imageUrl] || (/^https:\/\//i.test(photo.imageUrl) ? photo.imageUrl : ''),
      }));
    return [
      plant.id, plant.name, plant.category, record.dayNumber ?? record.stageDay, record.dateString, record.timestamp, record.stage,
      record.sensorSetId || plant.sensorSetId, record.deviceId, record.source,
      ...sensorKeys.map(key => readings[key]),
      ...(showCompliance ? [typeof record.isOptimal === 'boolean' ? record.isOptimal ? 'Optimal' : 'Sub-Optimal' : ''] : []),
      ...(hasSensors ? [
        record.sampleCount ?? 0, record.thresholdContext?.period, record.thresholdContext?.timeZone,
        sensorJson(record.thresholdContext?.thresholds || {}), sensorJson(record.periodAverages?.day?.readings || {}),
        sensorJson(record.periodAverages?.night?.readings || {}),
      ] : []),
      ...(showCompliance ? [record.compliancePercent] : []),
      photos.length, photos.map(photo => photo.name).join(' | '), photos.map(photo => photo.link).join(' | '),
      photos.length && includePhotoGallery ? 'photos.html' : '', photos.map(photo => photo.timestamp).join(' | '),
      photos.map(photo => photo.notes).join(' | '), record.notes,
    ];
  });
  return String.fromCharCode(0xfeff) + [headers, ...rows].map((row) => row.map(cell).join(',')).join(String.fromCharCode(13, 10));
}
