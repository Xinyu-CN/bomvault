import type { Prisma } from '@prisma/client';
import {
  allocateOrderCosts,
  calculateWeightedMovingAverage,
} from '@/lib/analytics';
import {
  generateInternalSku,
  inferComponentCategory,
  normalizeFootprint,
  normalizePassiveSpec,
  parseLcscOrderFile,
} from '@/lib/parsers';
import type {
  ComponentCategory,
  CreateOrderRequest,
  ImportJlcOrderRequest,
  ImportOrderResult,
  OrderListQuery,
  Paginated,
  PurchaseOrderDto,
  PurchaseOrderItemInput,
} from '@/types/domain';
import { PASSIVE_CATEGORIES } from '@/types/domain';
import { getDb, type Tx } from '../db';
import { AppError, badRequest, conflict, decodeContent } from '../http';
import { toOrderDto } from '../mappers';

const orderInclude = { items: { include: { component: true } } } satisfies Prisma.PurchaseOrderInclude;

export async function listOrders(query: OrderListQuery = {}): Promise<Paginated<PurchaseOrderDto>> {
  const db = getDb();
  const where: Prisma.PurchaseOrderWhereInput = {};
  if (query.channel) where.channel = query.channel;
  if (query.year) {
    where.orderDate = {
      gte: new Date(Date.UTC(query.year, 0, 1)),
      lt: new Date(Date.UTC(query.year + 1, 0, 1)),
    };
  }
  const pageSize = query.pageSize ?? 50;
  const page = query.page ?? 1;
  const [total, rows] = await Promise.all([
    db.purchaseOrder.count({ where }),
    db.purchaseOrder.findMany({
      where,
      include: orderInclude,
      orderBy: [{ orderDate: 'desc' }, { createdAt: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return { items: rows.map(toOrderDto), total };
}

export async function getOrderById(id: string): Promise<PurchaseOrderDto> {
  const row = await getDb().purchaseOrder.findUnique({ where: { id }, include: orderInclude });
  if (!row) throw new AppError(404, 'NOT_FOUND', 'Order not found');
  return toOrderDto(row);
}

async function resolveComponent(
  tx: Tx,
  item: PurchaseOrderItemInput,
  knownSkus: Set<string>,
) {
  const conditions: Prisma.ComponentWhereInput[] = [];
  if (item.sku) conditions.push({ sku: item.sku }, { lcscPart: item.sku });
  if (item.lcscPart) conditions.push({ lcscPart: item.lcscPart }, { sku: item.lcscPart });
  if (conditions.length > 0) {
    const existing = await tx.component.findFirst({ where: { OR: conditions } });
    if (existing) {
      if (item.storageLocation && !existing.storageLocation) {
        return tx.component.update({
          where: { id: existing.id },
          data: { storageLocation: item.storageLocation },
        });
      }
      return existing;
    }
  }

  const textForCategory = [item.name, item.specText ?? '', item.footprint ?? ''].join(' ');
  const category: ComponentCategory = item.category ?? inferComponentCategory(textForCategory);
  const footprint = normalizeFootprint(item.footprint) ?? null;
  const isPassive = PASSIVE_CATEGORIES.includes(category);
  const spec = isPassive
    ? normalizePassiveSpec([item.name, item.specText ?? ''].join(' '), category, footprint)
    : null;

  let sku = item.sku ?? item.lcscPart;
  if (!sku) {
    sku = generateInternalSku({ category, footprint, existingSkus: Array.from(knownSkus) });
  }
  knownSkus.add(sku);

  return tx.component.create({
    data: {
      sku,
      lcscPart: item.lcscPart ?? null,
      name: item.name,
      brand: item.brand ?? null,
      category,
      footprint: footprint ?? item.footprint ?? null,
      specText: item.specText ?? null,
      primaryValue: spec?.primaryValue ?? null,
      unit: spec?.unit ?? null,
      tolerancePct: spec?.tolerancePct ?? null,
      voltageRatingV: spec?.voltageRatingV ?? null,
      dielectric: spec?.dielectric ?? null,
      storageLocation: item.storageLocation ?? null,
    },
  });
}

export async function createOrder(input: CreateOrderRequest): Promise<PurchaseOrderDto> {
  const allocation = (() => {
    try {
      return allocateOrderCosts({
        items: input.items.map((i) => ({ quantity: i.quantity, rawUnitPrice: i.unitPrice })),
        shippingFee: input.shippingFee ?? 0,
        discountAmount: input.discountAmount ?? 0,
        totalPaid: input.totalPaid,
      });
    } catch (error) {
      throw badRequest(error instanceof Error ? error.message : 'Invalid order amounts');
    }
  })();

  const db = getDb();
  const duplicate = await db.purchaseOrder.findUnique({ where: { orderNumber: input.orderNumber } });
  if (duplicate) throw conflict('Order number already exists');

  const orderId = await db.$transaction(
    async (tx) => {
      const existingSkus = await tx.component.findMany({
        where: { sku: { startsWith: 'TB' } },
        select: { sku: true },
      });
      const knownSkus = new Set(existingSkus.map((s) => s.sku));

      const order = await tx.purchaseOrder.create({
        data: {
          channel: input.channel,
          orderNumber: input.orderNumber,
          orderDate: new Date(input.orderDate),
          shippingFee: input.shippingFee ?? 0,
          discountAmount: input.discountAmount ?? 0,
          subtotal: allocation.subtotal,
          totalPaid: allocation.totalPaid,
          notes: input.notes ?? null,
        },
      });

      for (let idx = 0; idx < input.items.length; idx++) {
        const item = input.items[idx];
        const alloc = allocation.items[idx];
        const component = await resolveComponent(tx, item, knownSkus);

        const average = calculateWeightedMovingAverage({
          currentQty: component.stockQty,
          currentAvgCost: component.avgUnitCost,
          inQty: item.quantity,
          inUnitCost: alloc.allocatedUnitCost,
        });
        await tx.component.update({
          where: { id: component.id },
          data: { stockQty: average.newQty, avgUnitCost: average.newAvgCost },
        });
        await tx.purchaseOrderItem.create({
          data: {
            purchaseOrderId: order.id,
            componentId: component.id,
            quantity: item.quantity,
            rawUnitPrice: item.unitPrice,
            rawLineTotal: alloc.rawLineTotal,
            allocatedLineTotal: alloc.allocatedLineTotal,
            allocatedUnitCost: alloc.allocatedUnitCost,
            rawDescription: item.specText ?? item.name,
          },
        });
        await tx.inventoryTransaction.create({
          data: {
            componentId: component.id,
            type: 'PURCHASE_IN',
            quantityDelta: item.quantity,
            unitCostSnapshot: alloc.allocatedUnitCost,
            referenceType: 'PURCHASE_ORDER',
            referenceId: order.id,
            notes: input.orderNumber,
          },
        });
      }
      return order.id;
    },
    { timeout: 30000 },
  );

  return getOrderById(orderId);
}

export async function importLcscOrder(input: ImportJlcOrderRequest): Promise<ImportOrderResult> {
  let parsed;
  try {
    parsed = parseLcscOrderFile(decodeContent(input.content, input.encoding), input.fileName);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'Order file could not be parsed');
  }

  const orderNumber = input.orderNumber ?? parsed.orderNumber;
  if (!orderNumber) throw badRequest('Order number is required');
  const orderDate = input.orderDate ?? parsed.orderDate;
  if (!orderDate) throw badRequest('Order date is required');

  const request: CreateOrderRequest = {
    channel: 'LCSC',
    orderNumber,
    orderDate,
    shippingFee: input.shippingFee ?? parsed.shippingFee ?? 0,
    discountAmount: input.discountAmount ?? parsed.discountAmount ?? 0,
    totalPaid: input.totalPaid ?? parsed.totalPaid ?? undefined,
    items: parsed.items.map((i) => ({
      lcscPart: i.lcscPart ?? undefined,
      name: i.name,
      brand: i.brand ?? undefined,
      category: i.category,
      footprint: i.footprint ?? undefined,
      specText: i.description ?? undefined,
      quantity: i.quantity,
      unitPrice: i.rawUnitPrice,
    })),
  };
  if (request.items.length === 0) throw badRequest('No order items found');

  const order = await createOrder(request);
  return { order, warnings: parsed.warnings };
}

export function previewLcscOrder(input: ImportJlcOrderRequest) {
  let parsed;
  try {
    parsed = parseLcscOrderFile(decodeContent(input.content, input.encoding), input.fileName);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'Order file could not be parsed');
  }
  const shippingFee = input.shippingFee ?? parsed.shippingFee ?? 0;
  const discountAmount = input.discountAmount ?? parsed.discountAmount ?? 0;
  const totalPaid = input.totalPaid ?? parsed.totalPaid ?? undefined;
  let allocation;
  try {
    allocation = allocateOrderCosts({
      items: parsed.items.map((i) => ({
        quantity: i.quantity,
        rawUnitPrice: i.rawUnitPrice,
        rawLineTotal: i.rawLineTotal,
      })),
      shippingFee,
      discountAmount,
      totalPaid,
    });
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'Invalid order amounts');
  }
  return {
    orderNumber: input.orderNumber ?? parsed.orderNumber,
    orderDate: input.orderDate ?? parsed.orderDate,
    shippingFee,
    discountAmount,
    subtotal: allocation.subtotal,
    totalPaid: allocation.totalPaid,
    warnings: parsed.warnings,
    items: parsed.items.map((item, idx) => ({
      lcscPart: item.lcscPart,
      name: item.name,
      brand: item.brand,
      category: item.category,
      footprint: item.footprint,
      quantity: item.quantity,
      rawUnitPrice: item.rawUnitPrice,
      rawLineTotal: allocation.items[idx].rawLineTotal,
      allocatedLineTotal: allocation.items[idx].allocatedLineTotal,
      allocatedUnitCost: allocation.items[idx].allocatedUnitCost,
    })),
  };
}
