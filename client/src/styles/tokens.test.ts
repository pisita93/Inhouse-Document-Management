import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = path.resolve(__dirname, '..');
const THEME = 'styles/theme.css';
/** Replaced by the side menu, which removes this exception. */
const NOT_YET_RESTYLED = ['styles/shell.css'];

const cssFiles = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.replace(/\\/g, '/'))
  .filter((f) => f.endsWith('.css'));

const withoutComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const read = (file: string) => withoutComments(readFileSync(path.join(SRC, file), 'utf8'));

/** The first value wins, so that a media query further down doesn't count. */
function declarations(css: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [, name, value] of css.matchAll(/(--[\w-]+):\s*([^;]+);/g)) {
    if (!found.has(name!)) found.set(name!, value!.trim());
  }
  return found;
}

function tokenReader(): (name: string) => string {
  const all = new Map([...declarations(read(THEME)), ...declarations(read('styles/tokens.css'))]);
  return function value(name: string): string {
    const raw = all.get(name);
    if (raw == null) throw new Error(`${name} is not defined`);
    const reference = /^var\((--[\w-]+)\)$/.exec(raw);
    return reference ? value(reference[1]!) : raw;
  };
}

/** WCAG 2 relative luminance of "#rrggbb". */
function luminance(hex: string): number {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a colour: ${hex}`);
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

const BACKGROUNDS = ['bg', 'surface', 'surface-sunk', 'surface-hover', 'selected'];

const TEXT_PAIRS: [string, string][] = [
  ...['ink', 'ink-soft', 'ink-faint', 'link', 'pointer', 'danger'].flatMap((text) =>
    BACKGROUNDS.map((bg): [string, string] => [text, bg]),
  ),
  ...['primary', 'primary-hover', 'primary-pressed'].map((bg): [string, string] => [
    'on-primary',
    bg,
  ]),
  ['on-secondary', 'secondary'],
  ['on-secondary', 'secondary-hover'],
  ...['pointer', 'highlight', 'danger', 'ok', 'warn'].map((c): [string, string] => [
    c,
    `${c}-tint`,
  ]),
  ['on-status', 'danger'],
  ['on-status', 'danger-hover'],
];

describe('design tokens', () => {
  it.each(TEXT_PAIRS)('text pairs reach 4.5:1: %s on %s', (text, bg) => {
    const value = tokenReader();
    expect(contrast(value(`--dms-${text}`), value(`--dms-${bg}`))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(BACKGROUNDS)('field borders reach 3:1: on %s', (bg) => {
    const value = tokenReader();
    expect(contrast(value('--dms-line-strong'), value(`--dms-${bg}`))).toBeGreaterThanOrEqual(3);
  });
});

describe('style sheets', () => {
  it('finds the style sheets', () => {
    expect(cssFiles).toContain(THEME);
    expect(cssFiles.length).toBeGreaterThan(10);
  });

  it.each(cssFiles.filter((f) => f !== THEME && !NOT_YET_RESTYLED.includes(f)))(
    'colours are only written in theme.css: %s',
    (file) => {
      expect(read(file).match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\(/gi) ?? []).toEqual([]);
    },
  );

  it.each(cssFiles.filter((f) => f !== THEME))('layers come from tokens: %s', (file) => {
    const layers = [...read(file).matchAll(/(?<!-)z-index:\s*([^;]+);/g)].map((m) => m[1]);
    expect(layers.filter((l) => !/^var\(--dms-z-[\w-]+\)$/.test(l!))).toEqual([]);
  });

  it.each(cssFiles)('the accent tokens are gone: %s', (file) => {
    expect(read(file)).not.toContain('--dms-accent');
  });

  it('only uses tokens that exist', () => {
    const value = tokenReader();
    for (const file of cssFiles.filter((f) => f !== THEME)) {
      for (const [, name] of read(file).matchAll(/var\((--[\w-]+)\)/g)) {
        expect(() => value(name!), `${file}: ${name}`).not.toThrow();
      }
    }
  });
});
