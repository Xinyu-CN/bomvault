import { describe, expect, it } from 'vitest';
import { evaluatePassiveSelection } from '@/components/passiveSpec';

describe('evaluatePassiveSelection', () => {
  const baseCapLine = {
    category: 'CAP' as const,
    rawValue: '100nF 16V ±10% X7R',
    rawDescription: null,
    rawFootprint: '0402',
  };

  it('passes when voltage is higher, tolerance is tighter, and dielectric matches', () => {
    const result = evaluatePassiveSelection(baseCapLine, {
      category: 'CAP',
      footprint: '0402',
      primaryValue: 100000,
      unit: 'PF',
      tolerancePct: 5,
      voltageRatingV: 50,
      dielectric: 'X7R',
    });
    expect(result.hasError).toBe(false);
    expect(result.hasWarning).toBe(false);
    expect(result.issues).toEqual([]);
    expect(result.shortTag).toBeNull();
  });

  it('flags under-rated voltage and looser tolerance as hard errors', () => {
    const result = evaluatePassiveSelection(baseCapLine, {
      category: 'CAP',
      footprint: '0402',
      primaryValue: 100000,
      unit: 'PF',
      tolerancePct: 20,
      voltageRatingV: 10,
      dielectric: 'X5R',
    });
    expect(result.hasError).toBe(true);
    expect(result.issues.map((i) => i.code)).toEqual([
      'VOLTAGE_TOO_LOW',
      'TOLERANCE_TOO_LOOSE',
      'DIELECTRIC_MISMATCH',
    ]);
    expect(result.shortTag).toBe('耐压不足');
  });

  it('treats NP0 and C0G dielectrics as equivalent', () => {
    const result = evaluatePassiveSelection(
      {
        category: 'CAP',
        rawValue: '22pF 50V NP0',
        rawDescription: '±5%',
        rawFootprint: '0402',
      },
      {
        category: 'CAP',
        footprint: '0402',
        primaryValue: 22,
        unit: 'PF',
        tolerancePct: 5,
        voltageRatingV: 50,
        dielectric: 'C0G',
      },
    );
    expect(result.hasError).toBe(false);
    expect(result.hasWarning).toBe(false);
  });

  it('parses required voltage/tolerance from rawDescription when rawValue omits them', () => {
    const result = evaluatePassiveSelection(
      {
        category: 'RES',
        rawValue: '10k',
        rawDescription: '10kOhm ±0.1% 50V 0603',
        rawFootprint: '0603',
      },
      {
        category: 'RES',
        footprint: '0603',
        primaryValue: 10000,
        unit: 'OHM',
        tolerancePct: 1,
        voltageRatingV: 50,
        dielectric: null,
      },
    );
    expect(result.hasError).toBe(true);
    expect(result.issues.map((i) => i.code)).toContain('TOLERANCE_TOO_LOOSE');
    expect(result.shortTag).toBe('精度偏低');
  });

  it('warns when BOM omits capacitor voltage or resistor tolerance', () => {
    const capWarn = evaluatePassiveSelection(
      {
        category: 'CAP',
        rawValue: '0.1uF',
        rawDescription: null,
        rawFootprint: '0402',
      },
      {
        category: 'CAP',
        footprint: '0402',
        primaryValue: 100000,
        unit: 'PF',
        tolerancePct: 10,
        voltageRatingV: 16,
        dielectric: 'X7R',
      },
    );
    expect(capWarn.hasError).toBe(false);
    expect(capWarn.hasWarning).toBe(true);
    expect(capWarn.issues[0]?.code).toBe('BOM_VOLTAGE_UNSPECIFIED');

    const resWarn = evaluatePassiveSelection(
      {
        category: 'RES',
        rawValue: '10k',
        rawDescription: null,
        rawFootprint: '0603',
      },
      {
        category: 'RES',
        footprint: '0603',
        primaryValue: 10000,
        unit: 'OHM',
        tolerancePct: 5,
        voltageRatingV: null,
        dielectric: null,
      },
    );
    expect(resWarn.hasError).toBe(false);
    expect(resWarn.hasWarning).toBe(true);
    expect(resWarn.issues[0]?.code).toBe('BOM_TOLERANCE_UNSPECIFIED');
  });

  it('warns when selected component lacks required voltage or tolerance metadata', () => {
    const result = evaluatePassiveSelection(baseCapLine, {
      category: 'CAP',
      footprint: '0402',
      primaryValue: 100000,
      unit: 'PF',
      tolerancePct: null,
      voltageRatingV: null,
      dielectric: null,
    });
    expect(result.hasError).toBe(false);
    expect(result.hasWarning).toBe(true);
    expect(result.issues.map((i) => i.code)).toEqual([
      'VOLTAGE_MISSING',
      'TOLERANCE_MISSING',
      'DIELECTRIC_MISSING',
    ]);
    expect(result.shortTag).toBe('缺耐压');
  });
});
