import type { OrderAllocationInput, OrderAllocationResult } from '@/types/contracts';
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
      orderBy: [{ orderDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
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
  skuPrefix: string,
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
    sku = generateInternalSku({ prefix: skuPrefix, category, footprint, existingSkus: Array.from(knownSkus) });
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

function allocate(input: OrderAllocationInput) {
  for (const item of input.items) {
    if (item.quantity > 2147483647) throw badRequest('Order quantity is too large');
    if (item.rawUnitPrice < 0 || (item.rawLineTotal ?? 0) < 0) {
      throw badRequest('Order prices must not be negative');
    }
  }
  if (input.shippingFee < 0 || input.discountAmount < 0) {
    throw badRequest('Order fees must not be negative');
  }
  try {
    const result = allocateOrderCosts(input);
    if (!Number.isSafeInteger(result.totalPaidMilli) || !Number.isFinite(result.subtotal)) {
      throw new Error('Order amount is too large');
    }
    return result;
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'Invalid order amounts');
  }
}

export async function createOrder(input: CreateOrderRequest, skuPrefix = 'TB'): Promise<PurchaseOrderDto> {
  const allocation = allocate({
    items: input.items.map((i) => ({ quantity: i.quantity, rawUnitPrice: i.unitPrice })),
    shippingFee: input.shippingFee ?? 0,
    discountAmount: input.discountAmount ?? 0,
    totalPaid: input.totalPaid,
  });
  return saveOrder(input, allocation, skuPrefix);
}

async function saveOrder(input: CreateOrderRequest, allocation: OrderAllocationResult, skuPrefix = 'TB') {
  const db = getDb();
  const duplicate = await db.purchaseOrder.findUnique({ where: { orderNumber: input.orderNumber } });
  if (duplicate) throw conflict('Order number already exists');

  const orderId = await db.$transaction(
    async (tx) => {
      const existingSkus = await tx.component.findMany({
        where: { sku: { startsWith: skuPrefix } },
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
        const component = await resolveComponent(tx, item, knownSkus, skuPrefix);

        const average = calculateWeightedMovingAverage({
          currentQty: component.stockQty,
          currentAvgCost: component.avgUnitCost,
          inQty: item.quantity,
          inUnitCost: alloc.allocatedUnitCost,
        });
        if (average.newQty > 2147483647) throw badRequest('Stock quantity is too large');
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

function prepareLcscOrder(input: ImportJlcOrderRequest) {
  let parsed;
  try {
    parsed = parseLcscOrderFile(decodeContent(input.content, input.encoding), input.fileName);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'Order file could not be parsed');
  }

  const shippingFee = input.shippingFee ?? parsed.shippingFee ?? 0;
  const discountAmount = input.discountAmount ?? parsed.discountAmount ?? 0;
  const totalPaid = input.totalPaid ?? parsed.totalPaid ?? undefined;
  const allocation = allocate({ items: parsed.items, shippingFee, discountAmount, totalPaid });
  return { parsed, shippingFee, discountAmount, allocation };
}

export async function importLcscOrder(input: ImportJlcOrderRequest): Promise<ImportOrderResult> {
  const { parsed, shippingFee, discountAmount, allocation } = prepareLcscOrder(input);
  const orderNumber = input.orderNumber ?? parsed.orderNumber;
  if (!orderNumber) throw badRequest('Order number is required');
  const orderDate = input.orderDate ?? parsed.orderDate;
  if (!orderDate) throw badRequest('Order date is required');

  const request: CreateOrderRequest = {
    channel: 'LCSC',
    orderNumber,
    orderDate,
    shippingFee,
    discountAmount,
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

  const order = await saveOrder(request, allocation);
  return { order, warnings: parsed.warnings };
}

export function previewLcscOrder(input: ImportJlcOrderRequest) {
  const { parsed, shippingFee, discountAmount, allocation } = prepareLcscOrder(input);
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
