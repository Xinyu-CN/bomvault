import { describe, it, expect } from 'vitest';
import {
  calculateShortages, generateAssemblyPickList, matchBomLines, serializeLcscShortageCsv,
} from '@/lib/matcher';
import { normalizePassiveSpec } from '@/lib/parsers';
import type { MatcherBomLineInput, MatcherComponentRecord } from '@/types/contracts';
import type { ComponentCategory } from '@/types/domain';

function part(id: string, fields: Partial<MatcherComponentRecord> = {}): MatcherComponentRecord {
  return {
    id, sku: 'TB-RES-0603-' + id, lcscPart: null, name: '10k resistor', brand: 'A',
    category: 'RES', footprint: '0603', primaryValue: 10000, unit: 'OHM', tolerancePct: 1,
    voltageRatingV: null, dielectric: null, stockQty: 100, avgUnitCost: 0.02, storageLocation: null,
    ...fields,
  };
}

function line(id: string, fields: Partial<MatcherBomLineInput> = {}): MatcherBomLineInput {
  return {
    id, designators: [id], qtyPerBoard: 1, rawValue: '10k 1%', rawFootprint: 'R0603',
    rawLcscPart: 'C1234', category: 'RES', ...fields,
  };
}

describe('matchBomLines', () => {
  const exact = part('0001', { lcscPart: 'C1234' });
  const alternate = part('0002', { brand: 'B', avgUnitCost: 0.01 });

  it.each([
    [' c1234 ', '10K'], ['tb-res-0603-0001', '10K'],
    [null, ' C1234 '], ['unknown', ' tb-res-0603-0001 '],
  ])('matches identifiers in %s or %s without running tier two when stocked', (rawLcscPart, rawValue) => {
    const [match] = matchBomLines([line('R1', { rawLcscPart, rawValue })], [alternate, exact]);
    expect(match).toMatchObject({
      lineId: 'R1', requiredQty: 1, matchStatus: 'EXACT', exactComponentId: '0001',
      recommendedComponentId: '0001', recommendedIsSubstitute: false, shortageQty: 0,
      candidates: [{ componentId: '0001', sufficient: true, isSubstitute: false }],
    });
  });

  it('accepts a connector SKU in the value field', () => {
    const connector = part('conn', { category: 'CONN', sku: 'TB-CONN-PH20-0001' });
    const [match] = matchBomLines([line('J1', {
      category: 'CONN', rawValue: 'tb-conn-ph20-0001', rawLcscPart: null,
    })], [connector]);
    expect(match.matchStatus).toBe('EXACT');
  });

  it('chooses another brand with sufficient stock and keeps the empty exact match first', () => {
    const [match] = matchBomLines([line('R1', { qtyPerBoard: 2 })], [alternate, { ...exact, stockQty: 0 }], 5);
    expect(match).toMatchObject({
      requiredQty: 10, matchStatus: 'SIMILAR', recommendedComponentId: '0002', recommendedIsSubstitute: true,
      candidates: [
        { componentId: '0001', stockQty: 0, sufficient: false, isSubstitute: false },
        { componentId: '0002', stockQty: 100, sufficient: true, isSubstitute: true },
      ],
    });
  });

  it('orders sufficient substitutes by cost then stock, and shortages by stock then cost', () => {
    const candidates = [
      part('low', { stockQty: 2, avgUnitCost: 0.01 }),
      part('empty', { stockQty: 0, avgUnitCost: 0 }),
      part('costly', { stockQty: 300, avgUnitCost: 0.2 }),
      part('short', { stockQty: 8, avgUnitCost: 0.2 }),
      part('enough', { stockQty: 10, avgUnitCost: 0.1 }),
      part('cheap-short', { stockQty: 8, avgUnitCost: 0.1 }),
      part('best', { stockQty: 15, avgUnitCost: 0.1 }),
    ];
    const [match] = matchBomLines([line('R1')], candidates, 10);
    expect(match.candidates.map(item => item.componentId))
      .toEqual(['best', 'enough', 'costly', 'cheap-short', 'short', 'low', 'empty']);
    expect(match.recommendedComponentId).toBe('best');
    expect(match.matchStatus).toBe('SIMILAR');
    expect(candidates[0].id).toBe('low');
  });

  it('prefers a short exact part over other shortages, otherwise uses the best shortage', () => {
    const shortExact = { ...exact, stockQty: 1 };
    const others = [part('a', { stockQty: 3 }), part('b', { stockQty: 7 })];
    const [match] = matchBomLines([line('R1')], [shortExact, ...others], 10);
    expect(match).toMatchObject({ matchStatus: 'SHORTAGE', recommendedComponentId: exact.id, shortageQty: 9 });
    expect(matchBomLines([line('R1')], others, 10)[0]).toMatchObject({
      matchStatus: 'SHORTAGE', recommendedComponentId: 'b', shortageQty: 3, recommendedIsSubstitute: true,
    });
    expect(matchBomLines([line('R1')], [part('zero', { stockQty: 0 })])[0].matchStatus).toBe('SHORTAGE');
  });

  it('gates substitutes by category, value, unit, footprint and tolerance', () => {
    const inventory = [
      part('wrongCategory', { category: 'CAP' }), part('wrongUnit', { unit: 'PF' }),
      part('wrongValue', { primaryValue: 10000.02 }), part('unknownValue', { primaryValue: null }),
      part('wrongFootprint', { footprint: 'R0402' }), part('missingFootprint', { footprint: null }),
      part('loose', { tolerancePct: 5 }), part('unknown', { tolerancePct: null }),
      part('within', { primaryValue: 10000.009, footprint: 'R_0603_1608Metric' }),
    ];
    const [strict, relaxed] = matchBomLines([line('R1'), line('R2', { rawValue: '10k 5%' })], inventory);
    expect(strict.candidates.map(item => item.componentId)).toEqual(['within']);
    expect(relaxed.candidates.map(item => item.componentId)).toEqual(['loose', 'within']);
  });

  it('requires voltage and dielectric information for a specified capacitor', () => {
    const requiredSpec = normalizePassiveSpec('0.1uF 16V NP0 ±5%', 'CAP', 'C0603');
    const cap = part('ok', {
      category: 'CAP', unit: 'PF', primaryValue: 100000, voltageRatingV: 25, dielectric: 'NP0',
    });
    const [match] = matchBomLines([line('C1', { category: 'CAP', rawValue: '104', requiredSpec })], [
      cap, { ...cap, id: 'low', voltageRatingV: 10 }, { ...cap, id: 'missing', voltageRatingV: null },
      { ...cap, id: 'wrong', dielectric: 'X7R' }, { ...cap, id: 'blank', dielectric: null },
      { ...cap, id: 'same', dielectric: 'C0G', voltageRatingV: 16 },
    ]);
    expect(match.candidates.map(item => item.componentId)).toEqual(['ok', 'same']);
  });

  it('never matches an unknown value by footprint alone or a nonzero part to zero ohms', () => {
    const inventory = [part('small', { primaryValue: 0.0000001 })];
    for (const rawValue of ['unknown', '0R', '0603']) {
      const [match] = matchBomLines([line('R1', { rawValue })], inventory);
      expect(match.matchStatus).toBe('UNMATCHED');
    }
  });

  it.each<ComponentCategory>(['IC', 'CONN', 'MECH', 'DIODE', 'OTHER'])('skips substitutes for %s', category => {
    const [match] = matchBomLines([line('U1', { category })], [part('a', { category })], 7);
    expect(match).toMatchObject({
      matchStatus: 'UNMATCHED', candidates: [], recommendedComponentId: null,
      recommendedIsSubstitute: false, shortageQty: 7,
    });
  });

  it('honors selected stock and falls back for a stale selection', () => {
    const stock = [{ ...exact, stockQty: 2 }, alternate, part('short', { stockQty: 1 })];
    const matches = matchBomLines(['0001', 'short', '0002', 'stale'].map((selectedComponentId, i) =>
      line('R' + i, { selectedComponentId })), stock, 3);
    expect(matches[0]).toMatchObject({
      matchStatus: 'SHORTAGE', recommendedComponentId: '0001', shortageQty: 1, recommendedIsSubstitute: false,
    });
    expect(matches[1]).toMatchObject({
      matchStatus: 'SHORTAGE', recommendedComponentId: 'short', shortageQty: 2, recommendedIsSubstitute: true,
    });
    expect(matches[1].candidates).toHaveLength(3);
    for (const match of matches.slice(2)) {
      expect(match).toMatchObject({ matchStatus: 'SIMILAR', recommendedComponentId: '0002', shortageQty: 0 });
    }
    const [override] = matchBomLines([line('R1', { selectedComponentId: '0002' })], [exact, alternate]);
    expect(override).toMatchObject({
      recommendedComponentId: '0002', matchStatus: 'SIMILAR', recommendedIsSubstitute: true,
      exactComponentId: '0001',
    });
  });
});

describe('calculateShortages and serializeLcscShortageCsv', () => {
  const shared = part('shared', { lcscPart: 'C1234', stockQty: 7 });
  const lines = [
    line('first', { designators: ['R1', 'R3'], qtyPerBoard: 2 }),
    line('second', { designators: ['R2', 'R4', 'R5'], qtyPerBoard: 3, selectedComponentId: 'shared' }),
  ];

  it('groups before applying the buffer, subtracting stock, MOQ and step', () => {
    const result = calculateShortages(lines, [shared], {
      boardQty: 2, passiveBufferRatio: 0.1, passiveMinOrderQty: 11, minOrderQtyStep: 5,
    });
    expect(result).toEqual([{
      componentId: 'shared', sku: shared.sku, lcscPart: 'C1234', comment: '10k resistor',
      category: 'RES', footprint: '0603', designators: ['R1', 'R3', 'R2', 'R4', 'R5'],
      requiredQty: 10, shortageQty: 4, stockQty: 7, orderQty: 15,
      lineIds: ['first', 'second'], isUnmatched: false,
    }]);
    expect(calculateShortages(lines, [shared], { boardQty: 1, passiveMinOrderQty: 100 })).toEqual([]);
  });

  it('avoids an extra unit for a floating point product just above an integer', () => {
    expect(calculateShortages([line('R1')], [], { boardQty: 100, passiveBufferRatio: 0.1 })[0])
      .toMatchObject({ requiredQty: 100, shortageQty: 110, orderQty: 110 });
  });

  it('preserves unmatched lines and applies purchase rules to passive items only', () => {
    const result = calculateShortages([
      line('U1', { category: 'IC', rawValue: 'MCU', rawLcscPart: null }),
      lines[0], line('J1', { category: 'CONN', rawValue: 'Jack', rawLcscPart: 'C9999' }), lines[1],
      line('C1', { category: 'CAP', rawValue: '22pF', rawLcscPart: null }),
    ], [shared], { boardQty: 2, passiveBufferRatio: 0.25, passiveMinOrderQty: 5, minOrderQtyStep: 4 });
    expect(result.map(item => item.lineIds)).toEqual([['U1'], ['first', 'second'], ['J1'], ['C1']]);
    expect(result.map(item => item.orderQty)).toEqual([2, 8, 2, 8]);
    expect(result[2]).toMatchObject({
      componentId: null, sku: null, comment: 'Jack', lcscPart: 'C9999', stockQty: 0, isUnmatched: true,
    });
  });

  it('quotes designators, commas, quotes and newlines and emits exactly one final CRLF', () => {
    const result = calculateShortages([
      line('U1', {
        category: 'IC', rawValue: 'IC, "fast"\r\nMCU', rawFootprint: 'QFN,48', rawLcscPart: null,
        qtyPerBoard: 2, designators: ['U1', 'U2'],
      }),
      line('R3'),
    ], [], { boardQty: 2 });
    const csv = serializeLcscShortageCsv([...result, { ...result[0], orderQty: 0 }]);
    expect(csv).toBe(
      'Comment,Designator,Footprint,LCSC Part #,Quantity\r\n' +
      '"IC, ""fast""\r\nMCU","U1,U2","QFN,48",,4\r\n' +
      '10k 1%,"R3",R0603,C1234,2\r\n',
    );
    expect(serializeLcscShortageCsv([])).toBe('Comment,Designator,Footprint,LCSC Part #,Quantity\r\n');
  });
});

describe('generateAssemblyPickList', () => {
  it('aggregates stock, sorts locations naturally, and includes shortages and unmatched parts', () => {
    const inventory = [
      part('r', { lcscPart: 'C1234', storageLocation: 'A1-10', stockQty: 3, avgUnitCost: 0.05 }),
      part('c', { lcscPart: 'C2222', storageLocation: 'A1-2', category: 'CAP', avgUnitCost: 0.2 }),
      part('u', { lcscPart: 'C3333', category: 'IC', avgUnitCost: 10 }),
      part('s', { storageLocation: 'A1-2', avgUnitCost: 0.1 }),
    ];
    const lines = [
      line('U1', { category: 'IC', rawLcscPart: 'C3333' }),
      line('R1'), line('R2'), line('C1', { category: 'CAP', rawLcscPart: 'C2222' }),
      line('R3', { selectedComponentId: 's' }),
      line('J1', { category: 'CONN', rawLcscPart: null, rawValue: 'Header' }),
    ];
    const result = generateAssemblyPickList(lines, inventory, 2);
    expect(result.items.map(item => item.componentId)).toEqual(['s', 'c', 'r', 'u', null]);
    expect(result.items[0].isSubstitute).toBe(true);
    expect(result.items[2]).toMatchObject({
      designators: ['R1', 'R2'], lineIds: ['R1', 'R2'], qtyPerBoard: 2,
      requiredQty: 4, shortageQty: 1, lineCost: 0.2, unitCost: 0.05,
    });
    expect(result.items[4]).toMatchObject({
      componentId: null, name: 'Header', unitCost: 0, lineCost: 0, shortageQty: 2,
    });
    expect(result).toMatchObject({
      boardQty: 2, shortageCount: 2, unmatchedCount: 1,
      estimatedBomCostPerBoard: 10.4, estimatedTotalBomCost: 20.8,
    });
  });

  it('rounds after summing fractional unit costs and sorts tied locations by SKU', () => {
    const inventory = [
      part('b', { lcscPart: 'C2222', avgUnitCost: 0.00004 }),
      part('a', { lcscPart: 'C1111', avgUnitCost: 0.00004 }),
    ];
    const result = generateAssemblyPickList([
      line('R1', { rawLcscPart: 'C2222' }), line('R2', { rawLcscPart: 'C1111' }),
    ], inventory, 10);
    expect(result.items.map(item => item.componentId)).toEqual(['a', 'b']);
    expect(result.estimatedBomCostPerBoard).toBe(0.0001);
    expect(result.estimatedTotalBomCost).toBe(0.0008);
    expect(result.shortageCount).toBe(0);
  });
});
