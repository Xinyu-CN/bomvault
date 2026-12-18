import { aggregateAnnualAnalytics, calculateProjectTrialCost } from '@/lib/analytics';
import type { AnnualAnalyticsDto } from '@/types/domain';
import { getDb } from '../db';

export async function getAnnualAnalytics(year: number): Promise<AnnualAnalyticsDto> {
  const db = getDb();
  const [orders, pcbBatches, builds, projects] = await Promise.all([
    db.purchaseOrder.findMany({ include: { items: { include: { component: true } } } }),
    db.pcbBatch.findMany(),
    db.buildRecord.findMany(),
    db.project.findMany({ include: { pcbBatches: true, buildRecords: true } }),
  ]);

  const projectTrialCosts = projects.map((p) =>
    calculateProjectTrialCost({
      projectId: p.id,
      projectName: p.name,
      pcbBatches: p.pcbBatches.map((b) => ({
        id: b.id,
        revision: b.revision,
        totalCost: b.totalCost,
        unitCost: b.unitCost,
        unassembledScrappedQty: b.unassembledScrappedQty,
      })),
      builds: p.buildRecords.map((b) => ({
        pcbBatchId: b.pcbBatchId,
        status: b.status,
        boardQty: b.boardQty,
        settledBomCostPerBoard: b.settledBomCostPerBoard,
        settledPcbCostPerBoard: b.settledPcbCostPerBoard,
      })),
    }),
  );

  return aggregateAnnualAnalytics({
    year,
    orders: orders.map((o) => ({
      channel: o.channel,
      orderDate: o.orderDate,
      totalPaid: o.totalPaid,
      items: o.items.map((i) => ({
        category: i.component.category,
        allocatedLineTotal: i.allocatedLineTotal,
      })),
    })),
    pcbBatches: pcbBatches.map((b) => ({
      orderDate: b.orderDate,
      totalCost: b.totalCost,
      unitCost: b.unitCost,
      unassembledScrappedQty: b.unassembledScrappedQty,
    })),
    builds: builds.map((b) => ({
      status: b.status,
      settledAt: b.settledAt,
      settledTotalCost: b.settledTotalCost,
    })),
    projectTrialCosts,
  });
}
