import type { SetAlert } from './sensorSets';

export type AlertEpisodes = Record<string, { condition: string; sent?: SetAlert['type'] }>;

export function observeSensorAlerts(previous: AlertEpisodes, crop: string, alerts: readonly SetAlert[], measuredKeys: readonly string[]) {
  const episodes = { ...previous };
  const pending: SetAlert[] = [];
  for (const key of measuredKeys) {
    const alert = alerts.find(item => item.sensorKey === key);
    if (!alert) {
      delete episodes[key];
      continue;
    }
    const condition = JSON.stringify([crop, alert.value > alert.threshold]);
    const episode = episodes[key]?.condition === condition ? episodes[key] : { condition };
    episodes[key] = episode;
    if (!episode.sent || (episode.sent === 'warning' && alert.type === 'critical')) pending.push(alert);
  }
  return { episodes, pending };
}

export function sensorNotificationMessage(alert: SetAlert) {
  const high = alert.value > alert.threshold;
  const labels: Record<string, string> = {
    humidity: 'humidity', ph: 'nutrient pH', tds: 'TDS', waterTemp: 'water temperature',
    waterLevel: 'water level', vpd: 'VPD',
  };
  const label = labels[alert.sensorKey] ?? alert.sensorLabel.toLowerCase();
  const unit = alert.sensorKey === 'ph' ? '' : alert.unit;
  const format = (value: number) => Number(value.toFixed(2)) + (unit ? (unit === '%' ? '' : ' ') + unit : '');
  return {
    title: (alert.type === 'critical' ? 'Critical · ' : '') + (high ? 'High ' : 'Low ') + label,
    body: format(alert.value) + ' · ' + (high ? 'Max ' : 'Min ') + format(alert.threshold) + '\n' + alert.setName,
  };
}
