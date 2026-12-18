import type { GenerateInternalSkuParams, NormalizedPassiveParams } from '@/types/contracts';
import type { ComponentCategory, NormalizedUnit } from '@/types/domain';

type Passive = 'RES' | 'CAP' | 'IND';
const units: Partial<Record<ComponentCategory, NormalizedUnit>> = { RES: 'OHM', CAP: 'PF', IND: 'NH' };

const sizes = '008004|01005|0201|0402|0603|0805|1008|1206|1210|1806|1808|1812|2010|2220|2225|2512|2920|3920|4527';
const packagePattern = new RegExp(
  `(?<![a-z0-9.])(?:(?:RES|CAP|IND|[RCL])[ _-]*)?(${sizes})(?![a-z0-9.Ω])`, 'i',
);

export function normalizeFootprint(raw: string | null | undefined): string | null {
  const text = raw?.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  return packagePattern.exec(text.normalize('NFKC'))?.[1] ?? text;
}

export function normalizeDielectric(text: string | null): string | null {
  const value = text?.trim().toUpperCase();
  if (!value) return null;
  return ['NP0', 'NPO', 'COG'].includes(value) ? 'C0G' : value;
}

const prefixes = new Map<string, ComponentCategory>([
  ['R', 'RES'], ['C', 'CAP'], ['L', 'IND'], ['FB', 'IND'],
  ['D', 'DIODE'], ['LED', 'DIODE'], ['U', 'IC'], ['IC', 'IC'],
  ['J', 'CONN'], ['P', 'CONN'], ['CN', 'CONN'], ['X', 'CONN'],
  ['MH', 'MECH'], ['H', 'MECH'], ['SW', 'MECH'], ['BT', 'MECH'], ['Y', 'OTHER'],
]);

const keywords: [RegExp, ComponentCategory][] = [
  [/电阻|\b(?:resistors?|res)\b/i, 'RES'],
  [/电容|\b(?:capacitors?|cap|mlcc)\b/i, 'CAP'],
  [/电感|磁珠|\b(?:inductors?|ind|ferrite bead)\b/i, 'IND'],
  [/二极管|\b(?:diodes?|leds?)\b/i, 'DIODE'],
  [/连接器|排针|排母|\b(?:connectors?|headers?)\b/i, 'CONN'],
  [/芯片|单片机|\b(?:MCU|IC|microcontroller)\b/i, 'IC'],
];

function keywordCategory(text: string): ComponentCategory | undefined {
  const keyword = keywords.find(([expression]) => expression.test(text))?.[1];
  if (keyword) return keyword;
  const prefix = packagePattern.exec(text)?.[0][0].toUpperCase();
  return prefix ? prefixes.get(prefix) : undefined;
}

export function inferComponentCategory(text: string, designators?: string[]): ComponentCategory {
  for (const designator of designators ?? []) {
    const prefix = designator.trim().match(/^[a-z]+/i)?.[0].toUpperCase();
    const category = prefix && prefixes.get(prefix);
    if (category) return category;
  }
  return keywordCategory(text) ?? normalizePassiveSpec(text).category ?? 'OTHER';
}

const decimal = String.raw`(?:\d+(?:\.\d+)?|\.\d+)`;
const valueToken = new RegExp(
  String.raw`(?<![a-z0-9.])(?:(\d*)([rkmupnμ])(\d+)(?:Ω|ohms?|[fh])?|(${decimal})\s*([kmg]?(?:Ω|ohms?)|[pnumμ]?[fh]|[rkmupnμ]))(?![a-z0-9])`,
  'gi',
);

function valueCategory(symbol: string, embedded: boolean, hint?: ComponentCategory): Passive {
  if (/h$/i.test(symbol)) return 'IND';
  if (/f$/i.test(symbol)) return 'CAP';
  if (/^[uμnp]$/i.test(symbol)) {
    return hint === 'IND' || (embedded && /^[uμ]$/i.test(symbol) && hint !== 'CAP') ? 'IND' : 'CAP';
  }
  if (/^r$/i.test(symbol) && embedded && hint === 'IND') return 'IND';
  return 'RES';
}

function multiplier(symbol: string, category: Passive): number {
  const prefix = symbol[0].toLowerCase();
  if (category === 'RES') {
    if (prefix === 'k') return 1e3;
    if (prefix === 'm') return symbol[0] === 'm' && symbol.length > 1 ? 1e-3 : 1e6;
    return prefix === 'g' ? 1e9 : 1;
  }
  const scale: Record<string, number> = { p: 1e-12, n: 1e-9, u: 1e-6, μ: 1e-6, r: 1e-6, m: 1e-3 };
  return (scale[prefix] ?? 1) * (category === 'CAP' ? 1e12 : 1e9);
}

function readValue(text: string, hint?: ComponentCategory): [ComponentCategory | null, number | null] {
  if (hint && !(hint in units)) return [hint, null];
  let hasValue = false;
  for (const match of text.matchAll(valueToken)) {
    const [, whole, marker, fraction, literal, suffix] = match;
    // A leading R can indicate a fractional resistance (R010). U1 and P1
    // without a leading number are references, not engineering notation.
    if (whole === '' && !/^r$/i.test(marker)) continue;
    hasValue = true;
    const category = valueCategory(suffix ?? marker, marker !== undefined, hint);
    if (hint && category !== hint) continue;
    const amount = Number(literal ?? `${whole || '0'}.${fraction}`);
    const scaled = amount * multiplier(suffix ?? marker, category);
    return [category, Number.isFinite(scaled) ? Number(scaled.toPrecision(15)) : null];
  }
  if (!hasValue && (hint === 'RES' || hint === 'CAP')) {
    const numbers = text.match(/(?<![a-z0-9._-])\d+(?:\.\d+)?(?![a-z0-9._-])/gi);
    const code = numbers?.[0];
    if (numbers?.length === 1 && code && (hint === 'RES' ? /^\d{3,4}$/ : /^\d{3}$/).test(code)) {
      return [hint, Number(code.slice(0, -1)) * 10 ** Number(code.slice(-1))];
    }
  }
  return [hint ?? null, null];
}

export function normalizePassiveSpec(
  input: string,
  hintCategory?: ComponentCategory,
  hintFootprint?: string | null,
): NormalizedPassiveParams {
  const text = (input ?? '').normalize('NFKC');
  const footprint = normalizeFootprint(hintFootprint) ?? packagePattern.exec(text)?.[1] ?? null;
  const dielectric = normalizeDielectric(text.match(/X7R|X5R|X6S|X7S|Y5V|Z5U|C[0O]G|NP[0O]/i)?.[0] ?? null);
  const tolerance = /(?:(?:±|\+\s*\/\s*-)\s*)?(\d+(?:\.\d+)?)\s*%/;
  const voltage = /(?<![a-z0-9.])(\d+(?:\.\d+)?)\s*V\b/i;
  const percent = tolerance.exec(text);
  const volts = voltage.exec(text);
  // Remove ratings and both parts of an imperial/metric package before decoding SMD markings.
  const cleaned = text
    .replace(new RegExp(packagePattern, 'gi'), ' ')
    .replace(/\d{4}\s*metric\b/gi, ' ')
    .replace(/\d+(?:[./]\d+)?\s*m?W\b/gi, ' ')
    .replace(tolerance, ' ').replace(voltage, ' ');
  const context = hintCategory ?? keywordCategory(text);
  const [category, primaryValue] = readValue(cleaned, context);
  return {
    category,
    primaryValue,
    unit: category ? units[category] ?? null : null,
    tolerancePct: percent ? Number(percent[1]) : null,
    voltageRatingV: volts ? Number(volts[1]) : null,
    dielectric,
    footprint,
  };
}

export function expandDesignators(raw: string): string[] {
  const result = new Set<string>();
  const tokens = raw.trim().replace(/\s*([-~])\s*/g, '$1').split(/[,;，；、\s]+/);
  for (const token of tokens) {
    if (!token) continue;
    const range = /^([a-z]+)(\d+)[-~]\1(\d+)$/i.exec(token);
    if (range) {
      const [, prefix, first, last] = range;
      const start = Number(first);
      const end = Number(last);
      if (Number.isSafeInteger(end) && end >= start && end - start < 100000) {
        const padding = first.startsWith('0') ? first.length : 0;
        for (let i = start; i <= end; i++) result.add(prefix + String(i).padStart(padding, '0'));
        continue;
      }
    }
    result.add(token);
  }
  return [...result];
}

export function generateInternalSku(params: GenerateInternalSkuParams): string {
  const { category, footprint, existingSkus, prefix = 'TB' } = params;
  const code = footprint?.toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NA';
  const stem = `${prefix}-${category}-${code}-`;
  let max = 0;
  for (const sku of existingSkus) {
    if (!sku.startsWith(stem)) continue;
    const sequence = sku.slice(stem.length);
    if (/^\d{4}$/.test(sequence)) max = Math.max(max, Number(sequence));
  }
  let next = max + 1;
  while (existingSkus.includes(stem + String(next).padStart(4, '0'))) next++;
  return stem + String(next).padStart(4, '0');
}
