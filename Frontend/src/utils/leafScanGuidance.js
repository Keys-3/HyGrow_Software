export function leafScanGuidance(label) {
  const condition = label.toLowerCase().replace(/[_\s]+/g, ' ');
  if (/\bhealthy\b/.test(condition)) {
    return {
      heading: 'Keep checking new growth',
      advice: [
        'Look at older leaves, new growth, and the undersides of leaves. A single photo covers only the area shown.',
        'If you still see damage, photograph the affected area in daylight and compare it with another plant of the same crop.',
      ],
    };
  }
  const clue = condition.includes('early blight') ? 'Compare older leaves for brown spots with rings, sometimes surrounded by yellow tissue.'
    : condition.includes('late blight') ? 'Check for dark, water-soaked patches that enlarge quickly. Inspect stems and neighboring plants as well.'
    : condition.includes('septoria') ? 'Check lower leaves for small round spots with pale centers and darker edges.'
    : condition.includes('bacterial spot') ? 'Look for small dark spots on leaves and raised spots on fruit. Several leaf diseases can look similar in a photo.'
    : condition.includes('spider mite') ? 'Inspect the undersides of leaves for fine webbing and the tops for clusters of tiny pale dots.'
    : 'Compare the affected leaves with nearby plants. Check where the symptoms start and whether new growth shows the same pattern.';
  return {
    heading: 'What to check next',
    advice: [
      clue,
      'Take a close-up of the damage and an overview of the whole plant. Compare the pattern over time to see whether it is spreading.',
      'If symptoms spread quickly, affect several plants, or differ from the description, ask a local grower adviser or plant diagnostic service to confirm the cause before choosing a treatment.',
    ],
  };
}
