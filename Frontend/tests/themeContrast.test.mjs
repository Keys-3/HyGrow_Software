import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const source = readFileSync(new URL('../src/theme/theme.ts', import.meta.url), 'utf8');
const themes = {};
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } });
runInNewContext(outputText, {
  exports: themes,
  require: name => name === 'react-native' ? { Platform: { select: styles => styles.web } } : {},
});

function luminance(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/i);
  const [red, green, blue] = hex.slice(1).match(/../g).map(pair => {
    const c = parseInt(pair, 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * red + .7152 * green + .0722 * blue;
}

function contrast(foreground, background, minimum) {
  const [low, high] = [foreground, background].map(luminance).sort((a, b) => a - b);
  const ratio = (high + .05) / (low + .05);
  assert.ok(ratio >= minimum, `${foreground} on ${background} has contrast ${ratio.toFixed(2)} below ${minimum}`);
}

for (const mode of ['light', 'dark']) {
  const colors = themes[mode + 'Colors'];
  test(`${mode} text, actions and sensor marks stay readable across the main surfaces`, () => {
    for (const background of [colors.background, colors.surface, colors.surfaceLight, colors.surfaceMuted, colors.activeTint]) {
      for (const ink of [colors.text, colors.textSecondary, colors.textMuted, colors.accent]) contrast(ink, background, 4.5);
      for (const ink of Object.values(colors.sensor)) contrast(ink, background, 3);
    }
    contrast(colors.actionText, colors.action, 4.5);
    contrast(colors.primaryLight, colors.highlight, 4.5);
  });
}

test('dark surfaces stay neutral and step up in brightness from page to selected control', () => {
  const { background, surface, surfaceMuted, surfaceLight, activeTint, borderStrong } = themes.darkColors;
  const surfaces = [background, surface, surfaceMuted, surfaceLight, activeTint];
  for (const [index, color] of surfaces.entries()) {
    assert.equal(new Set(color.slice(1).match(/../g)).size, 1);
    if (index) assert.ok(luminance(color) > luminance(surfaces[index - 1]));
    contrast(borderStrong, color, 3);
  }
});
