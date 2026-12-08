import { targetStatus, type TargetRange } from './plantThresholds.ts';

type Advice = { short: string; steps: readonly string[] };

const readings: Record<string, { low: Advice; high: Advice }> = {
  temperature: {
    low: { short: 'Check heating and cold drafts.', steps: ['Confirm air temperature near the leaves with a second thermometer.', 'Check the heater and timers. Reduce cold drafts while keeping air moving around the plants.'] },
    high: { short: 'Check ventilation and heat from lights.', steps: ['Confirm air temperature near the leaves, away from direct light.', 'Check that exhaust and circulation fans are running. Reduce heat from lights or direct sun where possible.'] },
  },
  humidity: {
    low: { short: 'Check dry intake air and humidifier settings.', steps: ['Confirm humidity at canopy height, away from the fan outlet.', 'Check whether the incoming air is dry or the room is too warm. If needed, raise humidity gradually while keeping leaves dry.'] },
    high: { short: 'Increase ventilation and check for condensation.', steps: ['Check leaves and room surfaces for condensation and look for stagnant air between plants.', 'Increase air circulation and ventilation when outside air is drier. Use a dehumidifier if ventilation alone cannot bring the reading down.'] },
  },
  ph: {
    low: { short: 'Verify the pH before raising it.', steps: ['Calibrate the probe and confirm with a fresh, mixed reservoir sample.', 'Check recent dosing. If the reading stays low, follow your pH-up product instructions in small increments and let the reservoir mix before each retest.'] },
    high: { short: 'Verify the pH before lowering it.', steps: ['Calibrate the probe and confirm with a fresh, mixed reservoir sample. Check the pH of recently added water.', 'If it stays high, follow your pH-down product instructions in small increments and let the reservoir mix before each retest.'] },
  },
  tds: {
    low: { short: 'Check the nutrient mix and recent top-offs.', steps: ['Verify the TDS reading with a calibrated meter and check the concentration of your source water.', 'If nutrients were diluted, add the prepared nutrient solution in small increments using the crop recipe. Mix well before retesting.'] },
    high: { short: 'Check for evaporation or excess nutrients.', steps: ['Confirm the reading and check whether the reservoir lost water or recently received extra nutrients.', 'If the solution is too concentrated, add suitable top-up water gradually without overfilling, then mix and recheck TDS and pH.'] },
  },
  waterLevel: {
    low: { short: 'Check the reservoir and pump intake.', steps: ['Check the physical water level and look for leaks, blockages, or a failed top-off.', 'If the pump intake is exposed, stop the pump according to its instructions. Restore the operating water level and confirm flow before resuming.'] },
    high: { short: 'Check the fill valve and drain.', steps: ['Confirm the physical level and check the top-off valve, overflow, and return line.', 'Stop an active fill and lower the reservoir to its normal operating level using the system’s drain procedure.'] },
  },
  lightIntensity: {
    low: { short: 'Check the light schedule and canopy shadows.', steps: ['Confirm the lights should be on for the current growing period. Check the timer and measure at canopy height.', 'Remove unintended shadows or adjust the fixture within its recommended distance and output for the crop.'] },
    high: { short: 'Check stray light or reduce exposure.', steps: ['Check the lighting schedule first. During the dark period, look for light leaks or a timer that has stayed on.', 'During the lit period, check the fixture distance and reduce intensity gradually if it exceeds the crop target. Recheck canopy temperature.'] },
  },
  vpd: {
    low: { short: 'Check for cool, humid air near the leaves.', steps: ['Verify temperature and humidity together at canopy height, since both affect VPD.', 'If leaves are cool and the air is humid, improve air movement and reduce excess humidity while keeping temperature within the crop target.'] },
    high: { short: 'Check for hot, dry air near the leaves.', steps: ['Verify temperature and humidity together at canopy height.', 'Reduce excess heat or raise air humidity gradually, then recheck VPD and confirm the leaves remain dry.'] },
  },
  waterTemp: {
    low: { short: 'Check cold top-off water and reservoir heating.', steps: ['Verify the temperature with a second thermometer in circulating solution.', 'Check for cold top-off water, drafts, or a heater fault. Bring the solution back toward the crop target gradually.'] },
    high: { short: 'Check reservoir heat and aeration.', steps: ['Confirm the reading in circulating solution and check for direct sun, warm top-off water, or heat from equipment.', 'Shade or cool the reservoir gradually. Confirm circulation and aeration are working while the solution is warm.'] },
  },
};

export function criticalSensorAdvice(sensor: string, value: number | null, target: TargetRange | undefined, eligible: boolean) {
  if (!eligible || value === null || !target || targetStatus(value, target) !== 'critical') return undefined;
  const direction = value < target.min ? 'low' : 'high';
  const advice = readings[sensor]?.[direction];
  return advice && { ...advice, direction };
}
