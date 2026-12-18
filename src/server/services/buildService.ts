import type { Prisma } from '@prisma/client';
import { calculateBuildCost } from '@/lib/analytics';
import { matchBomLines } from '@/lib/matcher';
import type {
  BuildListQuery,
  BuildRecordDto,
  CreateBuildRequest,
  SettleBuildRequest,
  UpdateBuildItemsRequest,
} from '@/types/domain';
import { getDb, type Tx } from '../db';
import { badRequest, conflict, notFound } from '../http';
import { splitDesignators, toBuildDto, toMatcherRecord } from '../mappers';

const buildInclude = {
  project: true,
  pcbBatch: true,
  consumptionItems: { include: { component: true }, orderBy: { id: 'asc' } },
} satisfies Prisma.BuildRecordInclude;

async function loadBuild(db: Tx | ReturnType<typeof getDb>, id: string) {
  const row = await db.buildRecord.findUnique({ where: { id }, include: buildInclude });
  if (!row) throw notFound('Build not found');
  return row;
}

export async function listBuilds(query: BuildListQuery = {}): Promise<BuildRecordDto[]> {
  const where: Prisma.BuildRecordWhereInput = {};
  if (query.projectId) where.projectId = query.projectId;
  if (query.status) where.status = query.status;
  const rows = await getDb().buildRecord.findMany({
    where,
    include: { project: true, pcbBatch: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => toBuildDto(r, false));
}

export async function getBuildById(id: string): Promise<BuildRecordDto> {
  return toBuildDto(await loadBuild(getDb(), id), true);
}

export async function createBuild(input: CreateBuildRequest): Promise<BuildRecordDto> {
  const db = getDb();
  const id = await db.$transaction(async (tx) => {
    const project = await tx.project.findUnique({ where: { id: input.projectId } });
    if (!project) throw notFound('Project not found');
    const pcb = await tx.pcbBatch.findUnique({ where: { id: input.pcbBatchId } });
    if (!pcb || pcb.projectId !== input.projectId) throw notFound('PCB batch not found in project');
    const bom = await tx.bomUpload.findUnique({
      where: { id: input.bomUploadId },
      include: { items: true },
    });
    if (!bom || bom.projectId !== input.projectId) throw notFound('BOM not found in project');
    if (input.boardQty > pcb.unassembledQty) throw conflict('Not enough unassembled boards');

    const components = await tx.component.findMany();
    const componentsById = new Map(components.map((c) => [c.id, c]));
    const items = bom.items.slice().sort((a, b) => a.lineNumber - b.lineNumber);
    const matches = matchBomLines(
      items.map((i) => ({
        id: i.id,
        designators: splitDesignators(i.designators),
        qtyPerBoard: i.qtyPerBoard,
        rawValue: i.rawValue,
        rawFootprint: i.rawFootprint,
        rawLcscPart: i.rawLcscPart,
        category: i.category,
        selectedComponentId: i.selectedComponentId,
      })),
      components.map(toMatcherRecord),
      input.boardQty,
    );
    const matchByLine = new Map(matches.map((m) => [m.lineId, m]));

    const grouped = new Map<string, { qtyPerBoard: number; designators: string[] }>();
    for (const item of items) {
      const componentId = item.selectedComponentId ?? matchByLine.get(item.id)?.recommendedComponentId;
      if (!componentId || !componentsById.has(componentId)) continue;
      const entry = grouped.get(componentId) ?? { qtyPerBoard: 0, designators: [] };
      entry.qtyPerBoard += item.qtyPerBoard;
      entry.designators.push(...splitDesignators(item.designators));
      grouped.set(componentId, entry);
    }
    if (grouped.size === 0) throw conflict('BOM has no lines matched to components');

    const build = await tx.buildRecord.create({
      data: {
        projectId: input.projectId,
        pcbBatchId: input.pcbBatchId,
        bomUploadId: input.bomUploadId,
        boardQty: input.boardQty,
        firmwareVersion: input.firmwareVersion ?? null,
      },
    });
    for (const [componentId, entry] of grouped) {
      const component = componentsById.get(componentId);
      const planned = entry.qtyPerBoard * input.boardQty;
      if (planned > 2147483647) throw badRequest('Planned quantity is too large');
      await tx.buildConsumptionItem.create({
        data: {
          buildRecordId: build.id,
          componentId,
          designators: entry.designators.join(','),
          plannedQty: planned,
          actualQty: planned,
          unitCostSnapshot: component?.avgUnitCost ?? 0,
        },
      });
    }
    return build.id;
  });
  return getBuildById(id);
}

export async function updateBuildItems(
  buildId: string,
  input: UpdateBuildItemsRequest,
): Promise<BuildRecordDto> {
  const db = getDb();
  await db.$transaction(async (tx) => {
    const build = await loadBuild(tx, buildId);
    if (build.status !== 'IN_PROGRESS') throw conflict('Build is already settled');
    const itemsById = new Map(build.consumptionItems.map((i) => [i.id, i]));

    for (const patch of input.items) {
      const item = itemsById.get(patch.itemId);
      if (!item) throw badRequest('Item does not belong to this build');
      const actualQty = patch.actualQty ?? item.actualQty;
      const salvagedQty = patch.salvagedQty ?? item.salvagedQty;
      if (salvagedQty > actualQty) throw badRequest('Salvaged quantity exceeds actual quantity');
      await tx.buildConsumptionItem.update({
        where: { id: item.id },
        data: {
          actualQty,
          salvagedQty,
          isPicked: patch.isPicked ?? item.isPicked,
          isSoldered: patch.isSoldered ?? item.isSoldered,
        },
      });
    }

    const data: Prisma.BuildRecordUpdateInput = {};
    if (input.firmwareVersion !== undefined) data.firmwareVersion = input.firmwareVersion || null;
    if (input.testNotes !== undefined) data.testNotes = input.testNotes || null;
    if (Object.keys(data).length > 0) {
      await tx.buildRecord.update({ where: { id: buildId }, data });
    }
  });
  return getBuildById(buildId);
}

export async function settleBuild(buildId: string, input: SettleBuildRequest): Promise<BuildRecordDto> {
  const db = getDb();
  await db.$transaction(
    async (tx) => {
      const build = await loadBuild(tx, buildId);
      if (build.status !== 'IN_PROGRESS') throw conflict('Build is already settled');
      const pcb = build.pcbBatch;
      if (pcb.unassembledQty < build.boardQty) throw conflict('Not enough unassembled boards');

      const scrapped = input.outcome === 'COMPLETED_SCRAPPED';
      if (!scrapped && input.salvageItems && input.salvageItems.length > 0) {
        throw badRequest('Salvage is only allowed when scrapping');
      }

      const salvageOverride = new Map<string, number>();
      for (const s of input.salvageItems ?? []) {
        if (!build.consumptionItems.some((i) => i.id === s.itemId)) {
          throw badRequest('Item does not belong to this build');
        }
        salvageOverride.set(s.itemId, s.salvagedQty);
      }

      const costItems: Array<{ actualQty: number; salvagedQty: number; unitCost: number }> = [];
      for (const item of build.consumptionItems) {
        const component = await tx.component.findUnique({ where: { id: item.componentId } });
        if (!component) throw notFound('Component not found');
        const salvagedQty = scrapped ? (salvageOverride.get(item.id) ?? item.salvagedQty) : 0;
        if (salvagedQty < 0 || salvagedQty > item.actualQty) {
          throw badRequest(`Salvaged quantity exceeds actual quantity for ${component.sku}`);
        }
        if (component.stockQty < item.actualQty) {
          throw conflict(`Insufficient stock for ${component.sku}`);
        }
        const unitCost = component.avgUnitCost;
        const netDelta = -(item.actualQty - salvagedQty);

        if (item.actualQty > 0) {
          await tx.inventoryTransaction.create({
            data: {
              componentId: component.id,
              type: scrapped ? 'BUILD_SCRAP' : 'BUILD_CONSUME',
              quantityDelta: -item.actualQty,
              unitCostSnapshot: unitCost,
              referenceType: 'BUILD',
              referenceId: build.id,
            },
          });
        }
        if (salvagedQty > 0) {
          await tx.inventoryTransaction.create({
            data: {
              componentId: component.id,
              type: 'SALVAGE_RETURN',
              quantityDelta: salvagedQty,
              unitCostSnapshot: unitCost,
              referenceType: 'BUILD',
              referenceId: build.id,
            },
          });
        }
        if (netDelta !== 0) {
          await tx.component.update({
            where: { id: component.id },
            data: { stockQty: component.stockQty + netDelta },
          });
        }
        await tx.buildConsumptionItem.update({
          where: { id: item.id },
          data: { salvagedQty, unitCostSnapshot: unitCost },
        });
        costItems.push({ actualQty: item.actualQty, salvagedQty, unitCost });
      }

      const cost = calculateBuildCost({
        status: input.outcome,
        boardQty: build.boardQty,
        pcbUnitCost: pcb.unitCost,
        items: costItems,
      });

      await tx.pcbBatch.update({
        where: { id: pcb.id },
        data: scrapped
          ? {
              unassembledQty: pcb.unassembledQty - build.boardQty,
              assembledScrappedQty: pcb.assembledScrappedQty + build.boardQty,
            }
          : {
              unassembledQty: pcb.unassembledQty - build.boardQty,
              assembledSuccessQty: pcb.assembledSuccessQty + build.boardQty,
            },
      });

      await tx.buildRecord.update({
        where: { id: build.id },
        data: {
          status: input.outcome,
          scrapReason: scrapped ? (input.scrapReason ?? null) : null,
          testNotes: input.testNotes ?? build.testNotes,
          firmwareVersion: input.firmwareVersion ?? build.firmwareVersion,
          settledBomCostPerBoard: cost.bomCostPerBoard,
          settledPcbCostPerBoard: cost.pcbCostPerBoard,
          settledTotalCost: cost.totalCost,
          settledAt: new Date(),
        },
      });
    },
    { timeout: 30000 },
  );
  return getBuildById(buildId);
}
