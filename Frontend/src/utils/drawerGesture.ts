export function clampDrawerProgress(progress: number) {
  'worklet';
  return Math.max(0, Math.min(1, progress));
}

export function drawerShouldOpen(progress: number, velocity: number, width: number) {
  'worklet';
  // Project a short fling. Cap its influence so a tiny swipe at either end cancels.
  const momentum = Math.max(-0.32, Math.min(0.32, velocity / width * 0.16));
  return progress + momentum >= 0.5;
}
