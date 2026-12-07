import { fetchWithAuth } from './authHeaders.js';

export const GROWTH_SENSOR_FIELDS = [
  { key: 'temperature', label: 'Temperature (°C)', requiredRange: [-20, 80] },
  { key: 'humidity', label: 'Humidity (%)', requiredRange: [0, 100] },
  { key: 'ph', label: 'pH', requiredRange: [0, 14] },
  { key: 'tds', label: 'TDS (ppm)', requiredRange: [0, 10000] },
  { key: 'waterLevel', label: 'Water level (%)' },
  { key: 'lightIntensity', label: 'Light (lux)' },
  { key: 'vpd', label: 'VPD (kPa)' },
  { key: 'waterTemp', label: 'Water temperature (°C)' },
];

export function buildGrowthInput(crop, values, enabledKeys = GROWTH_SENSOR_FIELDS.map(({ key }) => key)) {
  const input = { crop };
  for (const { key, requiredRange } of GROWTH_SENSOR_FIELDS) {
    const raw = enabledKeys.includes(key) ? values?.[key] : undefined;
    const value = typeof raw === 'number' || (typeof raw === 'string' && raw.trim()) ? Number(raw) : NaN;
    const finite = Number.isFinite(value);
    if (requiredRange && (!finite || value < requiredRange[0] || value > requiredRange[1])) return null;
    if (finite) input[key] = value;
  }
  return input;
}

/** Estimate growth offline using only the supplied measurements. */
export function computeAgronomicGrowthFallback(data = {}) {
  const input = buildGrowthInput(data.crop, data);
  if (!input) return { success: false };
  const crop = typeof input.crop === 'string' ? input.crop.toLowerCase() : '';
  const { temperature: temp, humidity, ph, tds, waterTemp, lightIntensity: light, vpd } = input;

  // Baseline harvest cycle in days by crop family
  let baseDays = 35;
  if (crop.includes('lettuce') || crop.includes('spinach') || crop.includes('kale') || crop.includes('microgreen')) {
    baseDays = 28;
  } else if (crop.includes('basil') || crop.includes('mint') || crop.includes('cilantro') || crop.includes('herb')) {
    baseDays = 30;
  } else if (crop.includes('tomato') || crop.includes('pepper') || crop.includes('cucumber') || crop.includes('chili')) {
    baseDays = 60;
  } else if (crop.includes('strawberry')) {
    baseDays = 42;
  }

  let stressScore = 0;
  const recommendations = [];

  // 1. Vapor Pressure Deficit (VPD) evaluation (ideal: 0.8 - 1.2 kPa)
  if (vpd !== undefined) {
    if (vpd < 0.6) {
      stressScore += 15;
      recommendations.push(`VPD is low (${vpd} kPa, target 0.8–1.2 kPa). Check airflow and humidity.`);
    } else if (vpd > 1.4) {
      stressScore += 18;
      recommendations.push(`VPD is high (${vpd} kPa, target 0.8–1.2 kPa). Check canopy conditions and humidity.`);
    } else {
      recommendations.push(`Measured VPD is ${vpd} kPa. Compare it with the target for your crop and growth stage.`);
    }
  }
  recommendations.push(`Relative humidity is ${humidity}%. Compare it with the target for your crop and growth stage.`);

  // 2. pH evaluation (ideal: 5.6 - 6.4)
  if (ph < 5.5) {
    stressScore += 20;
    recommendations.push(`pH level (${ph}) is too acidic. Calcium and magnesium lockout risk; buffer with potassium hydroxide (pH Up).`);
  } else if (ph > 6.5) {
    stressScore += 20;
    recommendations.push(`pH level (${ph}) is alkaline. Iron, phosphorus, and boron uptake reduced; dose with phosphoric acid (pH Down).`);
  } else {
    recommendations.push(`pH (${ph}) is in the optimal bio-availability range (5.6–6.4) for hydroponic ion exchange.`);
  }

  // 3. Dissolved solids
  if (tds < 450) {
    stressScore += 15;
    recommendations.push(`TDS (${tds} ppm) is depleted. Replenish macronutrients (N-P-K) to support vigorous vegetative canopy growth.`);
  } else if (tds > 1400) {
    stressScore += 15;
    recommendations.push(`TDS (${tds} ppm) is elevated. Risk of osmotic root shock and salt buildup; dilute reservoir with RO water.`);
  } else {
    recommendations.push(`TDS is ${tds} ppm. Compare it with the target for your crop and growth stage.`);
  }

  // 4. Canopy & Reservoir Temperature
  if (temp > 28) {
    stressScore += 15;
    recommendations.push(`Canopy temperature (${temp}°C) exceeds optimum. Increase ventilation cycles to avoid leaf edge burn.`);
  } else if (temp < 18) {
    stressScore += 12;
    recommendations.push(`Ambient temperature (${temp}°C) is below thermal optimum; metabolic assimilation is slowed.`);
  }

  if (waterTemp > 23) {
    stressScore += 12;
    recommendations.push(`Water temperature (${waterTemp}°C) lowers dissolved oxygen (DO). Increase aeration or activate chiller.`);
  }

  // 5. Light & Photoperiod
  if (light < 8000) {
    stressScore += 10;
    recommendations.push(`Light intensity (${light} lux) is low for vegetative stage. Increase PPFD to boost photosynthetic rate.`);
  }

  // Calculate adjusted harvest days
  const adjustmentFactor = 1 + (stressScore / 100) * 0.35;
  const minDays = Math.max(7, Math.round(baseDays * (adjustmentFactor - 0.08)));
  const maxDays = Math.max(minDays + 2, Math.round(baseDays * adjustmentFactor));

  // Determine Growth Status
  let growthStatus = 'Optimal Vegetative Phase';
  if (stressScore <= 12) {
    growthStatus = 'Optimal range for checked readings';
  } else if (stressScore <= 28) {
    growthStatus = 'Active Growth — Sub-Optimal Microclimate';
  } else {
    growthStatus = 'Environmental Stress Detected — Action Advised';
  }

  return {
    success: true,
    prediction: {
      harvestTime: `${minDays} - ${maxDays} Days`,
      growthStatus,
      recommendations,
    },
    localSimulation: true,
  };
}

export async function predictGrowth(data) {
  const input = buildGrowthInput(data?.crop, data);
  if (!input) return { success: false };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const response = await fetchWithAuth(
      '/growth',
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      }
    );

    if (response.ok) {
      const json = await response.json();
      if (json && json.success && json.prediction) {
        return json;
      }
    }

    console.warn(`[predictGrowth] Backend returned status ${response?.status}. Falling back to agronomic calculation.`);
    return computeAgronomicGrowthFallback(input);
  } catch (err) {
    console.warn('[predictGrowth] Error during prediction request:', err.message, 'Falling back to agronomic calculation.');
    return computeAgronomicGrowthFallback(input);
  } finally {
    clearTimeout(timeout);
  }
}
