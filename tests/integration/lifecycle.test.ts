import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dbFile = path.resolve(__dirname, '../../prisma/test-lifecycle.db');
process.env.DATABASE_URL = `file:${dbFile}`;

function removeDbFiles() {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    fs.rmSync(`${dbFile}${suffix}`, { force: true });
  }
}

const LCSC_CSV = [
  '商品编号,商品型号,品牌,封装,商品名称,数量,单价,金额',
  'C25804,0603WAF1002T5E,UNI-ROYAL,0603,10kΩ ±1% 0603,100,0.012,1.2',
  'C1525,CL05B104KO5NNNC,Samsung,0402,100nF 16V X7R ±10% 0402,100,0.009,0.9',
  'C529222,STM32G431CBU6,STMicroelectronics,UFQFPN-48,STM32G431CBU6,2,20,40',
  'C22775,RC0603FR-0710KL,YAGEO,0603,10kΩ ±1% 0603,10,0.0115,0.115',
].join('\n');

/** Shared across the ordered steps below. */
const state: {
  ids: Record<string, string>;
  projectId: string;
  pcbId: string;
  bomId: string;
  buildId: string;
  backupBefore?: unknown;
} = { ids: {}, projectId: '', pcbId: '', bomId: '', buildId: '' };

describe('lifecycle', () => {
  beforeAll(async () => {
    removeDbFiles();
    execSync('npx prisma db push --skip-generate --force-reset', {
      cwd: path.resolve(__dirname, '../..'),
      env: { ...process.env, DATABASE_URL: `file:${dbFile}` },
      stdio: 'pipe',
    });
  }, 120000);

  afterAll(async () => {
    const { resetDbClient } = await import('@/server/db');
    await resetDbClient();
    removeDbFiles();
  });

  it('imports an LCSC order with shipping and discount and allocates costs exactly', async () => {
    const { importLcscOrder } = await import('@/server/services/orderService');
    const { getDb } = await import('@/server/db');
    const result = await importLcscOrder({
      content: LCSC_CSV,
      fileName: 'lcsc-order.csv',
      orderNumber: 'SO-LIFECYCLE-1',
      orderDate: '2026-03-01',
      shippingFee: 10,
      discountAmount: 4,
    });
    const order = result.order;
    expect(order.channel).toBe('LCSC');
    expect(order.items).toHaveLength(4);
    expect(order.subtotal).toBeCloseTo(42.215, 6);
    expect(order.totalPaid).toBeCloseTo(48.215, 6);

    const allocatedMilli = order.items.map((i) => Math.round(i.allocatedLineTotal * 1000));
    expect(allocatedMilli.reduce((a, b) => a + b, 0)).toBe(48215);

    const byLcsc = async (lcscPart: string) => {
      const c = await getDb().component.findUniqueOrThrow({ where: { lcscPart } });
      state.ids[lcscPart] = c.id;
      return c;
    };
    const res = await byLcsc('C25804');
    expect(res.category).toBe('RES');
    expect(res.primaryValue).toBe(10000);
    expect(res.unit).toBe('OHM');
    expect(res.footprint).toBe('0603');
    expect(res.stockQty).toBe(100);
    expect(res.avgUnitCost).toBeCloseTo(0.01371, 6);

    const cap = await byLcsc('C1525');
    expect(cap.primaryValue).toBe(100000);
    expect(cap.unit).toBe('PF');
    expect(cap.avgUnitCost).toBeCloseTo(0.01028, 6);

    const ic = await byLcsc('C529222');
    expect(ic.avgUnitCost).toBeCloseTo(22.8425, 6);
    expect(ic.stockQty).toBe(2);

    const yageo = await byLcsc('C22775');
    expect(yageo.avgUnitCost).toBeCloseTo(0.0131, 6);

    const txs = await getDb().inventoryTransaction.findMany({ where: { type: 'PURCHASE_IN' } });
    expect(txs).toHaveLength(4);

    const dup = importLcscOrder({
      content: LCSC_CSV,
      orderNumber: 'SO-LIFECYCLE-1',
      orderDate: '2026-03-01',
    });
    await expect(dup).rejects.toMatchObject({ status: 409 });
  });

  it('adjusts stock manually and records the ledger row', async () => {
    const { adjustComponentStock, updateComponent } = await import(
      '@/server/services/componentService'
    );
    const result = await adjustComponentStock(state.ids.C22775, { newQty: 0, notes: 'used up' });
    expect(result.component.stockQty).toBe(0);
    expect(result.transaction?.type).toBe('MANUAL_ADJUST');
    expect(result.transaction?.quantityDelta).toBe(-10);

    await updateComponent(state.ids.C25804, { storageLocation: 'A1-01' });
    await updateComponent(state.ids.C1525, { storageLocation: 'A2-01' });
    await updateComponent(state.ids.C529222, { storageLocation: 'B1-01' });
  });

  it('creates a Taobao order with an automatic TB code', async () => {
    const { createOrder } = await import('@/server/services/orderService');
    const { getDb } = await import('@/server/db');
    const order = await createOrder({
      channel: 'TAOBAO',
      orderNumber: 'TB-LIFECYCLE-1',
      orderDate: '2026-03-05',
      shippingFee: 6,
      discountAmount: 2,
      items: [
        {
          name: 'JST PH2.0 4P connector',
          category: 'CONN',
          footprint: 'PH2.0',
          quantity: 20,
          unitPrice: 0.45,
          storageLocation: 'C1-01',
        },
      ],
    });
    expect(order.totalPaid).toBeCloseTo(13, 6);
    expect(order.items[0].sku).toBe('TB-CONN-PH20-0001');
    expect(order.items[0].allocatedUnitCost).toBeCloseTo(0.65, 6);

    const comp = await getDb().component.findUniqueOrThrow({ where: { sku: 'TB-CONN-PH20-0001' } });
    state.ids.connector = comp.id;
    expect(comp.stockQty).toBe(20);
    expect(comp.avgUnitCost).toBeCloseTo(0.65, 6);
  });

  it('creates a project and a PCB batch', async () => {
    const { createPcbBatch, createProject } = await import('@/server/services/projectPcbService');
    const project = await createProject({ name: 'Lifecycle-Project' });
    state.projectId = project.id;
    const pcb = await createPcbBatch({
      projectId: project.id,
      revision: 'v1.0',
      orderDate: '2026-02-20',
      lengthMm: 50,
      widthMm: 40,
      layers: 4,
      totalQty: 5,
      totalCost: 50,
    });
    state.pcbId = pcb.id;
    expect(pcb.unitCost).toBeCloseTo(10, 6);
    expect(pcb.unassembledQty).toBe(5);
  });

  it('matches a similar resistor and exports the shortage list and pick list', async () => {
    const { uploadBom, matchBom, updateBomSelections, exportBom, getBomById } = await import(
      '@/server/services/bomService'
    );
    const uploaded = await uploadBom({
      projectId: state.projectId,
      name: 'Lifecycle BOM',
      lines: [
        { designators: ['R1', 'R2'], rawValue: '10k 1%', rawFootprint: '0603', rawLcscPart: 'C22775', category: 'RES' },
        { designators: ['C1', 'C2'], rawValue: '0.1uF 16V X7R', rawFootprint: '0402', rawLcscPart: 'C1525', category: 'CAP' },
        { designators: ['U1'], rawValue: 'STM32G431CBU6', rawFootprint: 'UFQFPN-48', rawLcscPart: 'C529222', category: 'IC' },
        { designators: ['J1'], rawValue: 'JST PH2.0 4P', rawFootprint: 'PH2.0', rawLcscPart: 'TB-CONN-PH20-0001', category: 'CONN' },
        { designators: ['U2'], rawValue: 'DRV8316C', rawFootprint: 'WQFN-40', rawLcscPart: 'C2891005', category: 'IC' },
      ],
    });
    state.bomId = uploaded.bom.id;
    expect(uploaded.bom.lineCount).toBe(5);

    const matched = await matchBom(state.bomId, 1);
    const byNumber = new Map(matched.lines.map((l) => [l.lineNumber, l]));
    expect(byNumber.get(1)?.matchStatus).toBe('SIMILAR');
    expect(byNumber.get(1)?.recommendedComponentId).toBe(state.ids.C25804);
    expect(byNumber.get(1)?.recommendedIsSubstitute).toBe(true);
    expect(byNumber.get(2)?.matchStatus).toBe('EXACT');
    expect(byNumber.get(3)?.matchStatus).toBe('EXACT');
    expect(byNumber.get(4)?.matchStatus).toBe('EXACT');
    expect(byNumber.get(5)?.matchStatus).toBe('UNMATCHED');

    const bomBefore = await getBomById(state.bomId);
    const line1 = bomBefore.items?.find((i) => i.lineNumber === 1);
    expect(line1?.selectedComponentId).toBe(state.ids.C25804);
    expect(line1?.isSubstitute).toBe(true);

    const updated = await updateBomSelections(state.bomId, {
      selections: [{ lineId: line1!.id, componentId: state.ids.C25804 }],
    });
    expect(updated.items?.find((i) => i.lineNumber === 1)?.matchStatus).toBe('SIMILAR');

    const shortage = await exportBom(state.bomId, { type: 'shortage-csv' });
    expect(shortage.type).toBe('shortage-csv');
    if (shortage.type === 'shortage-csv') {
      const lines = shortage.csv.trim().split(/\r?\n/);
      expect(lines[0]).toBe('Comment,Designator,Footprint,LCSC Part #,Quantity');
      expect(lines).toHaveLength(2);
      expect(lines[1]).toContain('DRV8316C');
      expect(lines[1]).toContain('C2891005');
      expect(shortage.csv).not.toContain('C25804');
    }

    const pick = await exportBom(state.bomId, { type: 'pick-list', boardQty: 1 });
    expect(pick.type).toBe('pick-list');
    if (pick.type === 'pick-list') {
      const locations = pick.pickList.items.map((i) => i.storageLocation);
      expect(locations).toEqual(['A1-01', 'A2-01', 'B1-01', 'C1-01', null]);
      expect(pick.pickList.unmatchedCount).toBe(1);
      expect(pick.pickList.estimatedBomCostPerBoard).toBeCloseTo(23.54048, 3);
    }
  });

  it('settles a scrapped build with an adjusted quantity and a salvaged IC', async () => {
    const { createBuild, getBuildById, settleBuild, updateBuildItems } = await import(
      '@/server/services/buildService'
    );
    const { getDb } = await import('@/server/db');

    const build = await createBuild({
      projectId: state.projectId,
      pcbBatchId: state.pcbId,
      bomUploadId: state.bomId,
      boardQty: 1,
    });
    state.buildId = build.id;
    expect(build.items).toHaveLength(4);
    const item = (componentId: string) => build.items!.find((i) => i.componentId === componentId)!;
    expect(item(state.ids.C25804).plannedQty).toBe(2);

    await updateBuildItems(build.id, {
      items: [
        { itemId: item(state.ids.C25804).id, actualQty: 3, isPicked: true, isSoldered: true },
        { itemId: item(state.ids.C1525).id, isPicked: true, isSoldered: true },
        { itemId: item(state.ids.C529222).id, isPicked: true, isSoldered: true },
        { itemId: item(state.ids.connector).id, isPicked: true, isSoldered: true },
      ],
      firmwareVersion: 'fw-0.1',
    });

    const settled = await settleBuild(build.id, {
      outcome: 'COMPLETED_SCRAPPED',
      scrapReason: 'reflow short',
      salvageItems: [{ itemId: item(state.ids.C529222).id, salvagedQty: 1 }],
    });
    expect(settled.status).toBe('COMPLETED_SCRAPPED');
    expect(settled.scrapReason).toBe('reflow short');
    expect(settled.settledPcbCostPerBoard).toBeCloseTo(10, 6);
    expect(settled.settledBomCostPerBoard).toBeCloseTo(0.71169, 4);
    expect(settled.settledTotalCost).toBeCloseTo(10.71169, 4);

    const stock = async (id: string) =>
      (await getDb().component.findUniqueOrThrow({ where: { id } })).stockQty;
    expect(await stock(state.ids.C25804)).toBe(97);
    expect(await stock(state.ids.C1525)).toBe(98);
    expect(await stock(state.ids.C529222)).toBe(2);
    expect(await stock(state.ids.connector)).toBe(19);

    const icTx = await getDb().inventoryTransaction.findMany({
      where: { componentId: state.ids.C529222, referenceType: 'BUILD' },
    });
    expect(icTx.map((t) => [t.type, t.quantityDelta]).sort()).toEqual([
      ['BUILD_SCRAP', -1],
      ['SALVAGE_RETURN', 1],
    ]);
    const resTx = await getDb().inventoryTransaction.findMany({
      where: { componentId: state.ids.C25804, referenceType: 'BUILD' },
    });
    expect(resTx.map((t) => [t.type, t.quantityDelta])).toEqual([['BUILD_SCRAP', -3]]);

    const pcb = await getDb().pcbBatch.findUniqueOrThrow({ where: { id: state.pcbId } });
    expect(pcb.unassembledQty).toBe(4);
    expect(pcb.assembledScrappedQty).toBe(1);
    expect(pcb.assembledSuccessQty).toBe(0);

    await expect(settleBuild(build.id, { outcome: 'COMPLETED_SUCCESS' })).rejects.toMatchObject({
      status: 409,
    });
    expect((await getBuildById(build.id)).status).toBe('COMPLETED_SCRAPPED');
  });

  it('scraps an unassembled board and reports exact annual analytics', async () => {
    const { updatePcbBatch } = await import('@/server/services/projectPcbService');
    const { getAnnualAnalytics } = await import('@/server/services/analyticsService');

    const pcb = await updatePcbBatch(state.pcbId, { scrapUnassembledQty: 1 });
    expect(pcb.unassembledQty).toBe(3);
    expect(pcb.unassembledScrappedQty).toBe(1);
    expect(
      pcb.unassembledQty + pcb.assembledSuccessQty + pcb.assembledScrappedQty + pcb.unassembledScrappedQty,
    ).toBe(pcb.totalQty);

    const buildYear = new Date().getUTCFullYear();
    const analytics = await getAnnualAnalytics(2026);
    expect(analytics.componentSpend).toBeCloseTo(61.215, 4);
    expect(analytics.pcbSpend).toBeCloseTo(50, 4);
    expect(analytics.totalSpend).toBeCloseTo(111.215, 4);
    const expectedScrap = 10 + (buildYear === 2026 ? 10.71169 : 0);
    expect(analytics.scrapLossTotal).toBeCloseTo(expectedScrap, 3);
    expect(analytics.monthlySpend).toHaveLength(12);
    expect(analytics.monthlySpend[1].pcbSpend).toBeCloseTo(50, 4);
    expect(analytics.monthlySpend[2].componentSpend).toBeCloseTo(61.215, 4);
    const lcsc = analytics.byChannel.find((c) => c.key === 'LCSC');
    expect(lcsc?.amount).toBeCloseTo(48.215, 4);
    expect(analytics.byChannel.find((c) => c.key === 'TAOBAO')?.amount).toBeCloseTo(13, 4);
    expect(analytics.topTrialCostProjects[0].projectName).toBe('Lifecycle-Project');
    expect(analytics.topTrialCostProjects[0].trialCostTotal).toBeCloseTo(20.71169, 3);
  });

  it('serves the component list through the route handler envelope', async () => {
    const { GET } = await import('@/app/api/components/route');
    const response = await GET(new Request('http://localhost/api/components?category=RES'));
    expect(response.status).toBe(200);
    const body = (await response.json()) as { ok: boolean; data: { items: unknown[]; total: number } };
    expect(body.ok).toBe(true);
    expect(body.data.total).toBe(2);

    const bad = await GET(new Request('http://localhost/api/components?category=NOPE'));
    expect(bad.status).toBe(400);
    const badBody = (await bad.json()) as { ok: boolean; error: { code: string } };
    expect(badBody.ok).toBe(false);
    expect(badBody.error.code).toBe('VALIDATION_ERROR');
  });

  it('restores the full database from a backup export', async () => {
    const { exportBackup, restoreBackup } = await import('@/server/services/backupService');
    const { adjustComponentStock } = await import('@/server/services/componentService');
    const { getDb } = await import('@/server/db');

    const before = await exportBackup();
    await adjustComponentStock(state.ids.C25804, { newQty: 5 });
    await getDb().inventoryTransaction.deleteMany();
    const mutated = await exportBackup();
    expect(JSON.stringify(mutated.tables)).not.toBe(JSON.stringify(before.tables));

    const result = await restoreBackup(before);
    expect(result.restored.Component).toBe(before.tables.Component.length);
    const after = await exportBackup();
    expect(after.tables).toEqual(before.tables);
    const comp = await getDb().component.findUniqueOrThrow({ where: { id: state.ids.C25804 } });
    expect(comp.stockQty).toBe(97);

    await expect(restoreBackup({ version: 2 })).rejects.toMatchObject({ status: 400 });
  });
});
