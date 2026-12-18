import type {
  AnnualAnalyticsInput,
  AnnualAnalyticsResult,
  BuildCostInput,
  BuildCostResult,
  MovingAverageInput,
  MovingAverageResult,
  OrderAllocationInput,
  OrderAllocationResult,
  ProjectTrialCostInput,
  ProjectTrialCostResult,
} from '@/types/contracts';
import type { ShareItem } from '@/types/domain';

function round(value: number, digits = 4): number {
  return Number(value.toFixed(digits));
}

// Integer division truncates toward zero. Use a nonnegative remainder so that
// negative shares also start at their floor before awarding the leftover mills.
function apportion(adjustment: number, weights: number[]): number[] {
  const denominator = BigInt(weights.reduce((sum, weight) => sum + weight, 0));
  const shares = weights.map((weight, index) => {
    const numerator = BigInt(adjustment) * BigInt(weight);
    const remainder = (numerator % denominator + denominator) % denominator;
    return { index, remainder, amount: Number((numerator - remainder) / denominator) };
  });
  const amounts = shares.map(share => share.amount);
  const leftover = adjustment - amounts.reduce((sum, amount) => sum + amount, 0);
  shares.sort((a, b) => Number(b.remainder - a.remainder) || a.index - b.index);
  for (let i = 0; i < leftover; i++) amounts[shares[i].index]++;
  return amounts;
}

export function allocateOrderCosts(input: OrderAllocationInput): OrderAllocationResult {
  const { items, shippingFee, discountAmount, totalPaid } = input;
  const raw = items.map(({ quantity, rawUnitPrice, rawLineTotal }) => {
    if (!Number.isInteger(quantity) || quantity <= 0) {
      throw new Error('Quantity must be a positive integer');
    }
    return Math.round((rawLineTotal ?? quantity * rawUnitPrice) * 1000);
  });
  const subtotal = raw.reduce((sum, value) => sum + value, 0);
  const adjustment = totalPaid === undefined
    ? Math.round((shippingFee - discountAmount) * 1000)
    : Math.round(totalPaid * 1000) - subtotal;
  const paid = items.length ? subtotal + adjustment : Math.max(0, adjustment);
  if (paid < 0 || (totalPaid !== undefined && totalPaid < 0)) {
    throw new Error('Total paid must not be negative');
  }
  const weights = subtotal === 0 ? items.map(item => item.quantity) : raw;
  const shares = items.length ? apportion(adjustment, weights) : [];
  return {
    subtotal: subtotal / 1000,
    totalPaid: paid / 1000,
    totalPaidMilli: paid,
    items: items.map(({ quantity }, index) => {
      const allocatedLineTotalMilli = raw[index] + shares[index];
      if (allocatedLineTotalMilli < 0) throw new Error('Discount exceeds line amount');
      const allocatedLineTotal = allocatedLineTotalMilli / 1000;
      return {
        rawLineTotal: raw[index] / 1000,
        allocatedLineTotal,
        allocatedLineTotalMilli,
        allocatedUnitCost: round(allocatedLineTotal / quantity, 6),
      };
    }),
  };
}

export function calculateWeightedMovingAverage(input: MovingAverageInput): MovingAverageResult {
  const { currentQty, currentAvgCost, inQty, inUnitCost } = input;
  const newQty = currentQty + inQty;
  if (inQty <= 0) return { newQty, newAvgCost: currentAvgCost };
  const onHand = Math.max(0, currentQty);
  const value = onHand * currentAvgCost + inQty * inUnitCost;
  return { newQty, newAvgCost: round(value / (onHand + inQty), 6) };
}

export function calculateBuildCost(input: BuildCostInput): BuildCostResult {
  const { boardQty, pcbUnitCost, status, items } = input;
  if (!Number.isInteger(boardQty) || boardQty <= 0) {
    throw new Error('Board quantity must be a positive integer');
  }
  const scrapped = status === 'COMPLETED_SCRAPPED';
  let gross = 0;
  let salvaged = 0;
  for (const { actualQty, salvagedQty, unitCost } of items) {
    if (!(salvagedQty >= 0 && salvagedQty <= actualQty)) {
      throw new Error('Salvaged quantity exceeds actual quantity');
    }
    gross += actualQty * unitCost;
    if (scrapped) salvaged += salvagedQty * unitCost;
  }
  const net = gross - salvaged;
  const pcb = boardQty * pcbUnitCost;
  const totalCost = round(net + pcb);
  return {
    grossBomCost: round(gross),
    salvagedValue: round(salvaged),
    netBomCost: round(net),
    pcbCost: round(pcb),
    totalCost,
    bomCostPerBoard: round(net / boardQty, 6),
    pcbCostPerBoard: round(pcbUnitCost, 6),
    scrapLossCost: scrapped ? totalCost : 0,
  };
}

type RevisionCost = ProjectTrialCostResult['byRevision'][number];

export function calculateProjectTrialCost(input: ProjectTrialCostInput): ProjectTrialCostResult {
  const revisions = new Map<string, RevisionCost>();
  const byBatch = new Map<string, RevisionCost>();
  let projectCost = 0;
  let unassembled = 0;
  let scrap = 0;
  for (const batch of input.pcbBatches) {
    const { id, revision, totalCost, unassembledScrappedQty, unitCost } = batch;
    const entry = revisions.get(revision) ?? { revision, pcbCost: 0, bomCost: 0, trialCost: 0 };
    const loss = unassembledScrappedQty * unitCost;
    entry.pcbCost += totalCost;
    entry.trialCost += loss;
    revisions.set(revision, entry);
    byBatch.set(id, entry);
    projectCost += totalCost;
    unassembled += loss;
  }
  for (const build of input.builds) {
    if (build.status === 'IN_PROGRESS') continue;
    const entry = byBatch.get(build.pcbBatchId);
    const bom = build.boardQty * (build.settledBomCostPerBoard ?? 0);
    projectCost += bom;
    if (entry) entry.bomCost += bom;
    if (build.status === 'COMPLETED_SCRAPPED') {
      // The board purchase was already counted in projectCost.
      const loss = bom + build.boardQty * (build.settledPcbCostPerBoard ?? 0);
      scrap += loss;
      if (entry) entry.trialCost += loss;
    }
  }
  return {
    projectId: input.projectId,
    projectName: input.projectName,
    totalProjectCost: round(projectCost),
    trialCostTotal: round(scrap + unassembled),
    scrapBuildCost: round(scrap),
    unassembledScrapPcbCost: round(unassembled),
    byRevision: Array.from(revisions.values(), entry => ({
      revision: entry.revision,
      pcbCost: round(entry.pcbCost),
      bomCost: round(entry.bomCost),
      trialCost: round(entry.trialCost),
    })),
  };
}

function monthIndex(value: string | Date, year: number): number {
  // A timestamp without a zone describes UTC, regardless of the host time zone.
  const date = typeof value === 'string'
    ? new Date(/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/.test(value)
      ? value.replace(' ', 'T') + 'Z' : value)
    : value;
  return date.getUTCFullYear() === year ? date.getUTCMonth() : -1;
}

function shares(totals: Map<string, number>, base: number): ShareItem[] {
  return Array.from(totals, ([key, value]) => {
    const amount = round(value);
    return { key, amount, ratio: base ? round(amount / base, 6) : 0 };
  }).filter(item => item.amount !== 0)
    .sort((a, b) => b.amount - a.amount || a.key.localeCompare(b.key, 'en'));
}

export function aggregateAnnualAnalytics(input: AnnualAnalyticsInput): AnnualAnalyticsResult {
  const { year, orders, pcbBatches, builds, projectTrialCosts, topN = 5 } = input;
  const channels = new Map<string, number>();
  const categories = new Map<string, number>();
  const monthlySpend = Array.from({ length: 12 }, (_, index) => ({
    month: index + 1, componentSpend: 0, pcbSpend: 0, total: 0,
  }));
  let loss = 0;
  for (const order of orders) {
    const month = monthlySpend[monthIndex(order.orderDate, year)];
    if (!month) continue;
    month.componentSpend += order.totalPaid;
    channels.set(order.channel, (channels.get(order.channel) ?? 0) + order.totalPaid);
    for (const { category, allocatedLineTotal } of order.items) {
      categories.set(category, (categories.get(category) ?? 0) + allocatedLineTotal);
    }
  }
  for (const batch of pcbBatches) {
    const month = monthlySpend[monthIndex(batch.orderDate, year)];
    if (!month) continue;
    month.pcbSpend += batch.totalCost;
    loss += batch.unassembledScrappedQty * batch.unitCost;
  }
  for (const build of builds) {
    if (build.status === 'COMPLETED_SCRAPPED' && build.settledAt != null
      && monthIndex(build.settledAt, year) >= 0) {
      loss += build.settledTotalCost ?? 0;
    }
  }
  // Round cumulative sums so sub-cent fractions cannot drift across months.
  let components = 0;
  let pcbs = 0;
  for (const month of monthlySpend) {
    const previousComponents = round(components);
    const previousPcbs = round(pcbs);
    components += month.componentSpend;
    pcbs += month.pcbSpend;
    month.componentSpend = round(round(components) - previousComponents);
    month.pcbSpend = round(round(pcbs) - previousPcbs);
    month.total = round(month.componentSpend + month.pcbSpend);
  }
  const componentSpend = round(components);
  const pcbSpend = round(pcbs);
  return {
    year,
    totalSpend: round(componentSpend + pcbSpend),
    componentSpend,
    pcbSpend,
    scrapLossTotal: round(loss),
    byChannel: shares(channels, componentSpend),
    byCategory: shares(categories, componentSpend),
    monthlySpend,
    topTrialCostProjects: projectTrialCosts
      .filter(project => project.trialCostTotal > 0)
      .sort((a, b) => b.trialCostTotal - a.trialCostTotal)
      .slice(0, Math.max(0, topN)),
  };
}
