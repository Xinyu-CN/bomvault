import type { Prisma } from '@prisma/client';
import { normalizeDielectric, normalizeFootprint } from '@/lib/parsers/components';
import type {
  AdjustStockRequest,
  AdjustStockResult,
  ComponentDto,
  ComponentListQuery,
  LowStockItem,
  Paginated,
  UpdateComponentRequest,
} from '@/types/domain';
import { getDb } from '../db';
import { badRequest, notFound } from '../http';
import { toComponentDto, toTransactionDto } from '../mappers';

export async function listComponents(query: ComponentListQuery = {}): Promise<Paginated<ComponentDto>> {
  const where: Prisma.ComponentWhereInput = {};
  if (query.category) where.category = query.category;
  if (query.footprint) where.footprint = query.footprint;
  if (query.storageLocation) where.storageLocation = query.storageLocation;
  if (query.search) {
    const s = query.search;
    where.OR = [
      { sku: { contains: s } },
      { lcscPart: { contains: s } },
      { name: { contains: s } },
      { brand: { contains: s } },
      { specText: { contains: s } },
      { footprint: { contains: s } },
    ];
  }
  const rows = await getDb().component.findMany({
    where,
    orderBy: [{ category: 'asc' }, { footprint: 'asc' }, { primaryValue: 'asc' }, { sku: 'asc' }],
  });
  const filtered = query.lowStockOnly
    ? rows.filter((c) => c.minStockAlert > 0 && c.stockQty < c.minStockAlert)
    : rows;
  const pageSize = query.pageSize ?? 200;
  const page = query.page ?? 1;
  return {
    items: filtered.slice((page - 1) * pageSize, page * pageSize).map(toComponentDto),
    total: filtered.length,
  };
}

export async function getComponentById(id: string): Promise<ComponentDto> {
  const row = await getDb().component.findUnique({ where: { id } });
  if (!row) throw notFound('Component not found');
  return toComponentDto(row);
}

function buildComponentUpdateData(input: UpdateComponentRequest): Prisma.ComponentUpdateInput {
  const data: Prisma.ComponentUpdateInput = {};
  if (input.name !== undefined) data.name = input.name;
  if (input.brand !== undefined) data.brand = input.brand || null;
  if (input.footprint !== undefined) data.footprint = normalizeFootprint(input.footprint);
  if (input.tolerancePct !== undefined) data.tolerancePct = input.tolerancePct;
  if (input.voltageRatingV !== undefined) data.voltageRatingV = input.voltageRatingV;
  if (input.dielectric !== undefined) data.dielectric = normalizeDielectric(input.dielectric);
  if (input.storageLocation !== undefined) data.storageLocation = input.storageLocation || null;
  if (input.minStockAlert !== undefined) data.minStockAlert = input.minStockAlert;
  if (input.notes !== undefined) data.notes = input.notes || null;
  return data;
}

export async function updateComponent(id: string, input: UpdateComponentRequest): Promise<ComponentDto> {
  const data = buildComponentUpdateData(input);
  const db = getDb();
  const exists = await db.component.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw notFound('Component not found');
  const row = await db.component.update({ where: { id }, data });
  return toComponentDto(row);
}

export async function bulkUpdateComponents(
  updates: Array<UpdateComponentRequest & { id: string }>,
): Promise<ComponentDto[]> {
  const db = getDb();
  const ids = updates.map((u) => u.id);
  const found = await db.component.count({ where: { id: { in: ids } } });
  if (found !== new Set(ids).size) throw notFound('Component not found');
  const results: ComponentDto[] = [];
  await db.$transaction(async (tx) => {
    for (const { id, ...rest } of updates) {
      const data = buildComponentUpdateData(rest);
      results.push(toComponentDto(await tx.component.update({ where: { id }, data })));
    }
  });
  return results;
}

export async function adjustComponentStock(
  id: string,
  input: AdjustStockRequest,
): Promise<AdjustStockResult> {
  if (!Number.isInteger(input.newQty) || input.newQty < 0) {
    throw badRequest('New quantity must be a non-negative integer');
  }
  return getDb().$transaction(async (tx) => {
    const component = await tx.component.findUnique({ where: { id } });
    if (!component) throw notFound('Component not found');
    const delta = input.newQty - component.stockQty;
    if (delta === 0) {
      return { component: toComponentDto(component), transaction: null };
    }
    const updated = await tx.component.update({
      where: { id },
      data: { stockQty: input.newQty },
    });
    const transaction = await tx.inventoryTransaction.create({
      data: {
        componentId: id,
        type: 'MANUAL_ADJUST',
        quantityDelta: delta,
        unitCostSnapshot: component.avgUnitCost,
        referenceType: 'STOCKTAKE',
        notes: input.notes ?? null,
      },
    });
    return { component: toComponentDto(updated), transaction: toTransactionDto(transaction) };
  });
}

export async function getLowStockComponents(): Promise<LowStockItem[]> {
  const rows = await getDb().component.findMany({ where: { minStockAlert: { gt: 0 } } });
  return rows
    .filter((c) => c.stockQty < c.minStockAlert)
    .map((c) => {
      const deficit = c.minStockAlert - c.stockQty;
      return { component: toComponentDto(c), deficit, suggestedOrderQty: deficit };
    })
    .sort((a, b) => b.deficit - a.deficit || a.component.sku.localeCompare(b.component.sku));
}

export async function getComponentTransactions(id: string) {
  const db = getDb();
  const exists = await db.component.findUnique({ where: { id }, select: { id: true } });
  if (!exists) throw notFound('Component not found');
  const rows = await db.inventoryTransaction.findMany({
    where: { componentId: id },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return rows.map(toTransactionDto);
}
