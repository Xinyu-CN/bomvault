import type {
  BomLineItem,
  BomUpload,
  BuildConsumptionItem,
  BuildRecord,
  Component,
  InventoryTransaction,
  PcbBatch,
  Project,
  PurchaseOrder,
  PurchaseOrderItem,
} from '@prisma/client';
import type { MatcherComponentRecord } from '@/types/contracts';
import type {
  BomLineItemDto,
  BomSourceFormat,
  BomUploadDto,
  BuildConsumptionItemDto,
  BuildRecordDto,
  ComponentDto,
  InventoryTransactionDto,
  NormalizedUnit,
  PcbBatchDto,
  PurchaseOrderDto,
} from '@/types/domain';

export function toComponentDto(c: Component): ComponentDto {
  return {
    id: c.id,
    sku: c.sku,
    lcscPart: c.lcscPart,
    name: c.name,
    brand: c.brand,
    category: c.category,
    footprint: c.footprint,
    specText: c.specText,
    primaryValue: c.primaryValue,
    unit: c.unit as NormalizedUnit | null,
    tolerancePct: c.tolerancePct,
    voltageRatingV: c.voltageRatingV,
    dielectric: c.dielectric,
    stockQty: c.stockQty,
    avgUnitCost: c.avgUnitCost,
    storageLocation: c.storageLocation,
    minStockAlert: c.minStockAlert,
    notes: c.notes,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export function toMatcherRecord(c: Component): MatcherComponentRecord {
  return {
    id: c.id,
    sku: c.sku,
    lcscPart: c.lcscPart,
    name: c.name,
    brand: c.brand,
    category: c.category,
    footprint: c.footprint,
    primaryValue: c.primaryValue,
    unit: c.unit as NormalizedUnit | null,
    tolerancePct: c.tolerancePct,
    voltageRatingV: c.voltageRatingV,
    dielectric: c.dielectric,
    stockQty: c.stockQty,
    avgUnitCost: c.avgUnitCost,
    storageLocation: c.storageLocation,
  };
}

export function toTransactionDto(t: InventoryTransaction): InventoryTransactionDto {
  return {
    id: t.id,
    componentId: t.componentId,
    type: t.type,
    quantityDelta: t.quantityDelta,
    unitCostSnapshot: t.unitCostSnapshot,
    referenceType: t.referenceType,
    referenceId: t.referenceId,
    notes: t.notes,
    createdAt: t.createdAt.toISOString(),
  };
}

export function toOrderDto(
  o: PurchaseOrder & { items: Array<PurchaseOrderItem & { component: Component }> },
): PurchaseOrderDto {
  return {
    id: o.id,
    channel: o.channel,
    orderNumber: o.orderNumber,
    orderDate: o.orderDate.toISOString(),
    shippingFee: o.shippingFee,
    discountAmount: o.discountAmount,
    subtotal: o.subtotal,
    totalPaid: o.totalPaid,
    notes: o.notes,
    createdAt: o.createdAt.toISOString(),
    items: o.items.map((i) => ({
      id: i.id,
      componentId: i.componentId,
      sku: i.component.sku,
      name: i.component.name,
      quantity: i.quantity,
      rawUnitPrice: i.rawUnitPrice,
      rawLineTotal: i.rawLineTotal,
      allocatedLineTotal: i.allocatedLineTotal,
      allocatedUnitCost: i.allocatedUnitCost,
    })),
  };
}

export function toPcbDto(p: PcbBatch & { project: Project }): PcbBatchDto {
  return {
    id: p.id,
    projectId: p.projectId,
    projectName: p.project.name,
    revision: p.revision,
    sourceChannel: p.sourceChannel,
    orderNumber: p.orderNumber,
    orderDate: p.orderDate.toISOString(),
    lengthMm: p.lengthMm,
    widthMm: p.widthMm,
    layers: p.layers,
    thicknessMm: p.thicknessMm,
    solderMaskColor: p.solderMaskColor,
    surfaceFinish: p.surfaceFinish,
    totalQty: p.totalQty,
    totalCost: p.totalCost,
    unitCost: p.unitCost,
    storageLocation: p.storageLocation,
    unassembledQty: p.unassembledQty,
    assembledSuccessQty: p.assembledSuccessQty,
    assembledScrappedQty: p.assembledScrappedQty,
    unassembledScrappedQty: p.unassembledScrappedQty,
    notes: p.notes,
  };
}

export function splitDesignators(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function toBomLineDto(l: BomLineItem): BomLineItemDto {
  return {
    id: l.id,
    lineNumber: l.lineNumber,
    designators: splitDesignators(l.designators),
    qtyPerBoard: l.qtyPerBoard,
    rawValue: l.rawValue,
    rawFootprint: l.rawFootprint,
    rawLcscPart: l.rawLcscPart,
    rawDescription: l.rawDescription,
    category: l.category,
    matchStatus: l.matchStatus,
    selectedComponentId: l.selectedComponentId,
    isSubstitute: l.isSubstitute,
    matchNote: l.matchNote,
  };
}

export function toBomDto(
  b: BomUpload & { project: Project; items?: BomLineItem[]; _count?: { items: number } },
  includeItems: boolean,
): BomUploadDto {
  const items = b.items ?? [];
  const dto: BomUploadDto = {
    id: b.id,
    projectId: b.projectId,
    projectName: b.project.name,
    name: b.name,
    revision: b.revision,
    sourceFormat: b.sourceFormat as BomSourceFormat,
    fileName: b.fileName,
    createdAt: b.createdAt.toISOString(),
    lineCount: b._count?.items ?? items.length,
  };
  if (includeItems) {
    dto.items = items.slice().sort((a, c) => a.lineNumber - c.lineNumber).map(toBomLineDto);
  }
  return dto;
}

export function toBuildItemDto(
  i: BuildConsumptionItem & { component: Component },
): BuildConsumptionItemDto {
  return {
    id: i.id,
    componentId: i.componentId,
    sku: i.component.sku,
    name: i.component.name,
    footprint: i.component.footprint,
    storageLocation: i.component.storageLocation,
    designators: i.designators,
    plannedQty: i.plannedQty,
    actualQty: i.actualQty,
    isPicked: i.isPicked,
    isSoldered: i.isSoldered,
    salvagedQty: i.salvagedQty,
    unitCostSnapshot: i.unitCostSnapshot,
    currentStockQty: i.component.stockQty,
  };
}

export function toBuildDto(
  b: BuildRecord & {
    project: Project;
    pcbBatch: PcbBatch;
    consumptionItems?: Array<BuildConsumptionItem & { component: Component }>;
  },
  includeItems: boolean,
): BuildRecordDto {
  const dto: BuildRecordDto = {
    id: b.id,
    projectId: b.projectId,
    projectName: b.project.name,
    pcbBatchId: b.pcbBatchId,
    pcbRevision: b.pcbBatch.revision,
    bomUploadId: b.bomUploadId,
    boardQty: b.boardQty,
    status: b.status,
    firmwareVersion: b.firmwareVersion,
    testNotes: b.testNotes,
    scrapReason: b.scrapReason,
    settledBomCostPerBoard: b.settledBomCostPerBoard,
    settledPcbCostPerBoard: b.settledPcbCostPerBoard,
    settledTotalCost: b.settledTotalCost,
    settledAt: b.settledAt ? b.settledAt.toISOString() : null,
    createdAt: b.createdAt.toISOString(),
  };
  if (includeItems) {
    dto.items = (b.consumptionItems ?? []).map(toBuildItemDto);
  }
  return dto;
}
