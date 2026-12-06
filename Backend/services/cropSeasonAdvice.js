import catalog from '../utils/cropProfiles.json' with { type: 'json' };
import { rangeSeverity, targetPeriod } from '../utils/cropTargets.js';

const crops = Object.values(catalog.crops).map(crop => ({
  name: crop.label, pattern: new RegExp('\\b(?:' + crop.aliases + ')\\b', 'i'), temperature: crop.sensorTargets.temperature,
}));

function monthlyRange({ day, night }) {
  const keys = ['min', 'max', 'warningMin', 'warningMax'];
  return Object.fromEntries(keys.map(key => [key, (day[key] + night[key]) / 2]));
}

const localityPart = /^[\p{L}\p{M} .'-]{2,65}$/u;
const cacheLimit = 100;
const missingPlace = 'Set your city and state, or enter City, State in Farm location under Settings. I can then check the planting season for your area.';
const unknownClimate = 'I couldn’t load a dependable seasonal estimate for that location. Verify the city and state, or try again shortly.';

export const seasonalQuestion = message =>
  /\b(?:plant|grow|start|sow|planting|growing)\b.*\b(?:now|this month|this season|current season|good time|right time)\b|\b(?:in season|planting season|planting window|what can i plant)\b/i.test(message);

export function growingLocality(profile = {}) {
  profile ??= {};
  const farm = String(profile.farm_location ?? '').trim().split(',').map(part => part.trim());
  const city = String(profile.city ?? '').trim();
  const region = String(profile.state ?? '').trim();
  if (farm.length === 2 && farm.every(part => localityPart.test(part))) return farm.join(', ');
  if (localityPart.test(city)) return localityPart.test(region) ? city + ', ' + region : city;
  return farm.length === 1 && localityPart.test(farm[0]) ? farm[0] : null;
}

function remember(cache, key, value) {
  if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
  cache.set(key, value);
}

export function createCropSeasonAdvice(fetchImpl = fetch, now = Date.now) {
  const places = new Map();
  const normals = new Map();
  async function json(url) {
    const response = await fetchImpl(url, { signal: AbortSignal.timeout(4500) });
    if (!response.ok) throw new Error('Climate source unavailable.');
    return response.json();
  }
  return async (profile, message, currentCrop, measuredDevices = [], savedLogs = []) => {
    const locality = growingLocality(profile);
    if (!locality) return missingPlace;
    const selected = crops.filter(crop => crop.pattern.test(message));
    const isGeneral = /\b(?:which|what|recommend|suggest|best)\b/i.test(message) &&
      !/\b(?:when|my crop|this crop)\b/i.test(message);
    if (!selected.length && !isGeneral && /\b(?:my crop|this crop|it|current crop)\b/i.test(message)) {
      selected.push(...crops.filter(crop => crop.pattern.test(currentCrop ?? '')));
    }
    if (!selected.length && !isGeneral) return 'Which crop would you like to check? I have planting guidance for ' + crops.map(crop => crop.name).join(', ') + '.';
    try {
      const key = locality.toLocaleLowerCase('en');
      let place = places.get(key);
      if (!place) {
        const geoUrl = new URL('https://geocoding-api.open-meteo.com/v1/search');
        geoUrl.search = new URLSearchParams({ name: locality, count: '8', language: 'en' });
        const { results = [] } = await json(geoUrl);
        const city = key.split(',')[0];
        const exact = result => result.name?.toLocaleLowerCase('en') === city;
        const matches = results.filter(exact);
        if (!results.length || (!key.includes(',') && new Set(matches.map(item => item.country_code + '/' + item.admin1)).size > 1)) {
          return missingPlace;
        }
        place = matches[0] ?? results[0];
        if (![place.latitude, place.longitude].every(Number.isFinite) || !place.timezone) return unknownClimate;
        remember(places, key, place);
      }
      const coordinate = [place.latitude.toFixed(2), place.longitude.toFixed(2)].join(':');
      let means = normals.get(coordinate);
      if (!means) {
        const weatherUrl = new URL('https://power.larc.nasa.gov/api/temporal/climatology/point');
        weatherUrl.search = new URLSearchParams({ latitude: String(place.latitude), longitude: String(place.longitude),
          parameters: 'T2M', community: 'AG', format: 'JSON' });
        means = (await json(weatherUrl)).properties?.parameter?.T2M;
        if (!means) return unknownClimate;
        remember(normals, coordinate, means);
      }
      const month = new Intl.DateTimeFormat('en', { month: 'long', timeZone: place.timezone }).format(now());
      const mean = means[month.slice(0, 3).toUpperCase()];
      if (!Number.isFinite(mean) || mean < -70 || mean > 65) return unknownClimate;
      const suitable = ({ temperature }) => rangeSeverity(mean, monthlyRange(temperature)) === 'normal';
      const examples = selected.length ? selected : crops.filter(suitable).slice(0, 4);
      const equipment = measuredDevices.flatMap(device => {
        const reading = device.readings.find(item => item.label === 'Air temperature');
        if (device.stale || !device.capturedAt || !reading) return [];
        const period = targetPeriod(Date.parse(device.capturedAt), device.timeZone ?? place.timezone);
        if (!period) return [];
        const matches = (selected.length ? selected : crops).filter(crop => {
          const assigned = crop.pattern.test(device.crop?.name ?? '');
          return assigned && reading.severity ? reading.severity === 'normal'
            : rangeSeverity(reading.value, crop.temperature[period]) === 'normal';
        });
        return ['- **' + device.name + '** · ' + reading.value + ' °C at ' + device.capturedAt.slice(0, 16).replace('T', ' ') +
          ' UTC (' + period + '). ' + (matches.length ? 'Temperature is compatible with ' + matches.map(item => item.name).join(', ') + '.'
            : 'This reading is outside the planning range for the requested crop options.')];
      });
      const saved = savedLogs.filter(item => Number.isFinite(item.averages?.temperature) && item.date >=
        new Date(now() - 7 * 86400_000).toISOString().slice(0, 10)).slice(0, 4);
      const placeName = [place.name, place.admin1].filter(part => typeof part === 'string' && localityPart.test(part)).join(', ') || locality;
      return [
        '**' + placeName + ' · ' + month + '**',
        'Typical monthly outdoor air temperature is about **' + Math.round(mean) + ' °C**.',
        examples.length ? examples.map(crop => {
          if (suitable(crop)) return '- **' + crop.name + '** looks seasonally suitable. Check the local forecast before starting.';
          const range = monthlyRange(crop.temperature);
          if (rangeSeverity(mean, range) === 'warning') return '- **' + crop.name + '** is near the edge of its temperature range. Compare forecast day and night temperatures before planting.';
          const colder = mean < range.min;
          return '- **' + crop.name + '** is a weaker outdoor choice now. ' +
            (colder ? 'Start under cover with enough warmth or wait for warmer conditions.' : 'Use a cooler protected setup or wait for cooler conditions.');
        }).join('\n') : 'None of the supported crops is a strong outdoor choice at this monthly average. A temperature-controlled setup can extend the season.',
        equipment.length ? '**What your devices measured**\n\n' + equipment.join('\n') : '',
        saved.length ? '**Recent saved daily averages**\n\n' + saved.map(item =>
          '- ' + item.crop + ' · ' + item.date + ' · ' + item.averages.temperature + ' °C' +
          (Number.isInteger(item.samples) ? ' from ' + item.samples + ' samples' : '')).join('\n') : '',
        'Monthly averages can hide frost and heat spikes. Check day and night readings over several days before starting a crop indoors.',
        '[NASA POWER climate normals](https://power.larc.nasa.gov/) · [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api)',
      ].filter(Boolean).join('\n\n');
    } catch {
      return unknownClimate;
    }
  };
}
