export const SENSOR_CHANNELS = {
  temperature: 'Air temperature', humidity: 'Humidity', ph: 'pH', tds: 'TDS',
  waterLevel: 'Water level', lightIntensity: 'Light intensity', vpd: 'VPD', waterTemp: 'Water temperature',
} as const;

export type SensorChannel = keyof typeof SENSOR_CHANNELS;
export type SensorPreferences = Record<SensorChannel | 'enabled', boolean>;

const aliases: Record<string, SensorChannel> = {
  light: 'lightIntensity', lux: 'lightIntensity', water_temperature: 'waterTemp', waterTemperature: 'waterTemp',
  water_level: 'waterLevel', temperatureC: 'temperature', humidityPercent: 'humidity',
};

export function canonicalSensorChannel(key: string): SensorChannel | undefined {
  if (Object.hasOwn(SENSOR_CHANNELS, key)) return key as SensorChannel;
  return Object.hasOwn(aliases, key) ? aliases[key] : undefined;
}

export function normalizeSensorPreferences(preferences?: Record<string, unknown>): SensorPreferences {
  // The old combined toggle controlled TDS when no separate TDS preference was saved.
  const tds = preferences?.tds ?? preferences?.ec;
  return {
    enabled: preferences?.enabled !== false,
    temperature: preferences?.temperature !== false,
    humidity: preferences?.humidity !== false,
    ph: preferences?.ph !== false,
    tds: tds !== false,
    waterLevel: preferences?.waterLevel !== false,
    lightIntensity: preferences?.lightIntensity !== false,
    vpd: preferences?.vpd !== false,
    waterTemp: preferences?.waterTemp !== false,
  };
}

export function isSensorEnabled(key: string, preferences?: Record<string, unknown>): boolean {
  const channel = canonicalSensorChannel(key);
  if (!channel || preferences?.enabled === false) return false;
  const preference = channel === 'tds' ? preferences?.tds ?? preferences?.ec : preferences?.[channel];
  return preference !== false;
}
