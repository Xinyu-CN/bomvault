import { describe, it, expect } from 'vitest';
import {
  aggregateAnnualAnalytics,
  allocateOrderCosts,
  calculateBuildCost,
  calculateProjectTrialCost,
  calculateWeightedMovingAverage,
} from '@/lib/analytics';
import type { BuildCostInput, ProjectTrialCostResult } from '@/types/contracts';

describe('allocateOrderCosts', () => {
  const items = Array.from({ length: 3 }, () => ({ quantity: 1, rawUnitPrice: 1 }));

  it('splits 10 yuan over three equal lines and honors the payment override', () => {
    const result = allocateOrderCosts({ items, shippingFee: 100, discountAmount: 1, totalPaid: 10 });
    expect(result.subtotal).toBe(3);
    expect(result.totalPaidMilli).toBe(10000);
    expect(result.items.map(item => item.allocatedLineTotalMilli)).toEqual([3334, 3333, 3333]);
  });

  it('floors negative shares before breaking remainder ties in input order', () => {
    const result = allocateOrderCosts({ items, shippingFee: 1, discountAmount: 2 });
    expect(result.items.map(item => item.allocatedLineTotalMilli)).toEqual([667, 667, 666]);
    expect(result.totalPaid).toBe(2);
  });

  it('uses explicit line totals as weights and rounds unit costs to six decimals', () => {
    const result = allocateOrderCosts({
      items: [{ quantity: 3, rawUnitPrice: 5, rawLineTotal: 1 }, { quantity: 2, rawUnitPrice: 1 }],
      shippingFee: 0.1, discountAmount: 0,
    });
    expect(result.items[0]).toEqual({
      rawLineTotal: 1, allocatedLineTotal: 1.033, allocatedLineTotalMilli: 1033,
      allocatedUnitCost: 0.344333,
    });
    expect(result.items[1].allocatedLineTotalMilli).toBe(2067);
  });

  it('uses quantities when the subtotal vanishes', () => {
    const result = allocateOrderCosts({
      items: [{ quantity: 2, rawUnitPrice: 0 }, { quantity: 1, rawUnitPrice: 0 }],
      shippingFee: 1, discountAmount: 0,
    });
    expect(result.items.map(item => item.allocatedLineTotalMilli)).toEqual([667, 333]);
  });

  it('keeps payments exact across positive and negative adjustments of different sizes', () => {
    const lines = Array.from({ length: 37 }, (_, i) => ({ quantity: i + 1, rawUnitPrice: i / 157 }));
    for (const totalPaid of [0, 0.001, 0.2, 1.999, 17.354, 84.993, 258, 10000.12]) {
      const result = allocateOrderCosts({ items: lines, totalPaid, shippingFee: 0, discountAmount: 0 });
      const sum = result.items.reduce((value, item) => value + item.allocatedLineTotalMilli, 0);
      expect(sum).toBe(Math.round(totalPaid * 1000));
      expect(result.items.every(item => item.allocatedLineTotalMilli >= 0)).toBe(true);
    }
  });

  it('clamps an empty order to a nonnegative payment', () => {
    expect(allocateOrderCosts({ items: [], shippingFee: 1, discountAmount: 2 })).toEqual({
      items: [], subtotal: 0, totalPaid: 0, totalPaidMilli: 0,
    });
    expect(allocateOrderCosts({ items: [], shippingFee: 2, discountAmount: 1 }).totalPaid).toBe(1);
  });

  it.each([0, -1, 0.3, NaN])('rejects invalid quantity %s', quantity => {
    expect(() => allocateOrderCosts({
      items: [{ quantity, rawUnitPrice: 1 }], shippingFee: 0, discountAmount: 0,
    })).toThrow('Quantity must be a positive integer');
  });

  it('rejects negative paid amounts and negative allocations', () => {
    const order = { items, shippingFee: 0, discountAmount: 4 };
    expect(() => allocateOrderCosts(order)).toThrow('Total paid must not be negative');
    expect(() => allocateOrderCosts({ ...order, totalPaid: -1 })).toThrow('Total paid must not be negative');
    expect(() => allocateOrderCosts({
      items: [...items, { quantity: 1, rawUnitPrice: -1 }], shippingFee: 0, discountAmount: 0,
    })).toThrow('Discount exceeds line amount');
  });
});

describe('calculateWeightedMovingAverage', () => {
  const input = { currentQty: 2, currentAvgCost: 1, inQty: 1, inUnitCost: 3 };

  it('weights inventory and receipts', () => {
    expect(calculateWeightedMovingAverage(input)).toEqual({ newQty: 3, newAvgCost: 1.666667 });
  });

  it.each([-2, 0])('drops the existing value of %i units', currentQty => {
    expect(calculateWeightedMovingAverage({ ...input, currentQty }))
      .toEqual({ newQty: currentQty + 1, newAvgCost: 3 });
  });

  it.each([0, -2])('keeps the old average for an incoming quantity of %i', inQty => {
    expect(calculateWeightedMovingAverage({ ...input, inQty }))
      .toEqual({ newQty: 2 + inQty, newAvgCost: 1 });
  });
});

describe('calculateBuildCost', () => {
  const build: BuildCostInput = {
    status: 'COMPLETED_SUCCESS', boardQty: 3, pcbUnitCost: 2,
    items: [
      { actualQty: 3, salvagedQty: 2, unitCost: 100 },
      { actualQty: 10, salvagedQty: 0, unitCost: 0.1 },
    ],
  };

  it('charges all parts on a successful build', () => {
    expect(calculateBuildCost(build)).toEqual({
      grossBomCost: 301, salvagedValue: 0, netBomCost: 301, pcbCost: 6,
      totalCost: 307, bomCostPerBoard: 100.333333, pcbCostPerBoard: 2, scrapLossCost: 0,
    });
  });

  it('credits two salvaged ICs on a scrapped build', () => {
    expect(calculateBuildCost({ ...build, status: 'COMPLETED_SCRAPPED' })).toEqual({
      grossBomCost: 301, salvagedValue: 200, netBomCost: 101, pcbCost: 6,
      totalCost: 107, bomCostPerBoard: 33.666667, pcbCostPerBoard: 2, scrapLossCost: 107,
    });
  });

  it.each([-1, 4])('rejects invalid salvage quantity %i', salvagedQty => {
    expect(() => calculateBuildCost({ ...build, items: [{ ...build.items[0], salvagedQty }] }))
      .toThrow('Salvaged quantity exceeds actual quantity');
  });

  it.each([0, 1.5])('rejects board quantity %s', boardQty => {
    expect(() => calculateBuildCost({ ...build, boardQty })).toThrow('Board quantity must be a positive integer');
  });
});

describe('calculateProjectTrialCost', () => {
  it('merges revisions, ignores unsettled builds and counts board purchases once', () => {
    const result = calculateProjectTrialCost({
      projectId: 'p', projectName: 'Sensor',
      pcbBatches: [
        { id: 'a', revision: 'A', totalCost: 10, unitCost: 1, unassembledScrappedQty: 2 },
        { id: 'b', revision: 'B', totalCost: 20, unitCost: 2, unassembledScrappedQty: 1 },
        { id: 'c', revision: 'A', totalCost: 30, unitCost: 3, unassembledScrappedQty: 1 },
      ],
      builds: [
        { pcbBatchId: 'a', status: 'COMPLETED_SUCCESS', boardQty: 2, settledBomCostPerBoard: 5, settledPcbCostPerBoard: 1 },
        { pcbBatchId: 'c', status: 'COMPLETED_SCRAPPED', boardQty: 3, settledBomCostPerBoard: 4, settledPcbCostPerBoard: 3 },
        { pcbBatchId: 'b', status: 'IN_PROGRESS', boardQty: 1, settledBomCostPerBoard: 99, settledPcbCostPerBoard: 2 },
      ],
    });
    expect(result).toEqual({
      projectId: 'p', projectName: 'Sensor', totalProjectCost: 82, trialCostTotal: 28,
      unassembledScrapPcbCost: 7, scrapBuildCost: 21,
      byRevision: [
        { revision: 'A', pcbCost: 40, bomCost: 22, trialCost: 26 },
        { revision: 'B', pcbCost: 20, bomCost: 0, trialCost: 2 },
      ],
    });
  });
});

describe('aggregateAnnualAnalytics', () => {
  function project(cost: number): ProjectTrialCostResult {
    return {
      projectId: String(cost), projectName: 'P', totalProjectCost: cost,
      trialCostTotal: cost, scrapBuildCost: cost, unassembledScrapPcbCost: 0, byRevision: [],
    };
  }

  it('filters in UTC, orders shares and ranks positive trial costs', () => {
    const projectTrialCosts = [1, 0, 3, 2].map(project);
    const result = aggregateAnnualAnalytics({
      year: 2026, topN: 2, projectTrialCosts,
      orders: [
        { orderDate: '2026-01-01T00:30:00+08:00', channel: 'LCSC', totalPaid: 250, items: [] },
        { orderDate: '2026-02-01', channel: 'TAOBAO', totalPaid: 10, items: [{ category: 'RES', allocatedLineTotal: 10 }] },
        { orderDate: '2026-01-01T00:00:00', channel: 'LCSC', totalPaid: 10, items: [{ category: 'IC', allocatedLineTotal: 10 }] },
        { orderDate: '2027-01-01T01:00:00+02:00', channel: 'OTHER', totalPaid: 40, items: [{ category: 'CAP', allocatedLineTotal: 40 }] },
      ],
      pcbBatches: [
        { orderDate: new Date('2026-02-03Z'), totalCost: 12, unitCost: 3, unassembledScrappedQty: 1 },
        { orderDate: '2025-02-03', totalCost: 99, unitCost: 1, unassembledScrappedQty: 10 },
      ],
      builds: [
        { status: 'COMPLETED_SCRAPPED', settledAt: '2026-08-01', settledTotalCost: 7 },
        { status: 'COMPLETED_SCRAPPED', settledAt: '2025-08-01', settledTotalCost: 100 },
        { status: 'COMPLETED_SUCCESS', settledAt: '2026-01-01', settledTotalCost: 5 },
        { status: 'IN_PROGRESS', settledAt: null, settledTotalCost: null },
      ],
    });
    expect(result).toMatchObject({
      year: 2026, componentSpend: 60, pcbSpend: 12, totalSpend: 72, scrapLossTotal: 10,
      byChannel: [
        { key: 'OTHER', amount: 40, ratio: 0.666667 },
        { key: 'LCSC', amount: 10, ratio: 0.166667 },
        { key: 'TAOBAO', amount: 10, ratio: 0.166667 },
      ],
      byCategory: [
        { key: 'CAP', amount: 40, ratio: 0.666667 },
        { key: 'IC', amount: 10, ratio: 0.166667 },
        { key: 'RES', amount: 10, ratio: 0.166667 },
      ],
      topTrialCostProjects: [project(3), project(2)],
    });
    expect(result.monthlySpend).toHaveLength(12);
    expect(result.monthlySpend[1]).toEqual({ month: 2, componentSpend: 10, pcbSpend: 12, total: 22 });
    expect(result.monthlySpend[11].total).toBe(40);
    expect(result.monthlySpend.reduce((sum, month) => sum + month.total, 0)).toBe(result.totalSpend);
    expect(projectTrialCosts.map(p => p.trialCostTotal)).toEqual([1, 0, 3, 2]);
  });

  it('returns empty shares and twelve zero months without purchases', () => {
    const result = aggregateAnnualAnalytics({
      year: 2026, orders: [], pcbBatches: [], builds: [], projectTrialCosts: [0, 1, 2, 3, 4, 5, 6].map(project),
    });
    expect(result.byChannel).toEqual([]);
    expect(result.byCategory).toEqual([]);
    expect(result.monthlySpend.map(month => month.total)).toEqual(Array(12).fill(0));
    expect(result.topTrialCostProjects.map(p => p.trialCostTotal)).toEqual([6, 5, 4, 3, 2]);
  });
});
