import { describe, it, expect, expectTypeOf } from 'vitest';
import * as analytics from '@/lib/analytics';
import * as matcher from '@/lib/matcher';
import * as parsers from '@/lib/parsers';
import type {
  AnalyticsContract, MatcherComponentRecord, MatcherContract, ParsersContract,
} from '@/types/contracts';

describe('Lane B contracts', () => {
  it('exposes the frozen public functions and signatures', () => {
    expectTypeOf(parsers).toEqualTypeOf<ParsersContract>();
    expectTypeOf(matcher).toEqualTypeOf<MatcherContract>();
    expectTypeOf(analytics).toEqualTypeOf<AnalyticsContract>();
    expect(Object.keys(parsers)).toHaveLength(8);
    expect(Object.keys(matcher)).toHaveLength(4);
    expect(Object.keys(analytics)).toHaveLength(5);
  });

  it('carries equivalent capacitor values and allocated costs from order to assembly', () => {
    const order = parsers.parseLcscOrderFile([
      '商品编号,商品名称,封装,数量,单价',
      'C1001,贴片电容 0.1uF 25V X7R ±5%,C0603,10,0.1',
      '运费,0.2',
    ].join('\n'));
    const allocation = analytics.allocateOrderCosts({
      items: order.items,
      shippingFee: order.shippingFee ?? 0,
      discountAmount: order.discountAmount ?? 0,
    });
    const inventory: MatcherComponentRecord[] = order.items.map((item, index) => ({
      ...item, ...item.spec, category: item.category, id: String(index),
      sku: parsers.generateInternalSku({ ...item, existingSkus: [] }),
      stockQty: item.quantity, avgUnitCost: allocation.items[index].allocatedUnitCost,
      storageLocation: 'B2',
    }));
    const bom = parsers.parseBomFile([
      'Reference,Value,Description,Footprint,Qty,LCSC Part #',
      'C1-C3,100nF,16V X7R 10%,C_0603_1608Metric,3,C9999',
      'C4,100nF,,0603,1,C1001',
    ].join('\n'));
    const lines = bom.lines.map(line => ({ ...line, id: String(line.lineNumber), requiredSpec: line.spec }));
    const matches = matcher.matchBomLines(lines, inventory, 3);
    expect(matches.map(match => match.matchStatus)).toEqual(['SIMILAR', 'EXACT']);
    const shortages = matcher.calculateShortages(lines, inventory, { boardQty: 3 });
    expect(shortages).toHaveLength(1);
    expect(shortages[0]).toMatchObject({
      requiredQty: 12, stockQty: 10, orderQty: 2, lcscPart: 'C1001', designators: ['C1', 'C2', 'C3', 'C4'],
    });
    const pick = matcher.generateAssemblyPickList(lines, inventory, 3);
    expect(pick).toMatchObject({
      estimatedBomCostPerBoard: 0.48, estimatedTotalBomCost: 1.44, shortageCount: 1,
      items: [{ isSubstitute: true, unitCost: 0.12, shortageQty: 2 }],
    });
  });
});
