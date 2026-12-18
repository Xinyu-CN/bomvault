import { z } from 'zod';
import {
  BOM_MATCH_STATUSES,
  BUILD_STATUSES,
  COMPONENT_CATEGORIES,
  ORDER_CHANNELS,
} from '@/types/domain';

const category = z.enum(COMPONENT_CATEGORIES);
const channel = z.enum(ORDER_CHANNELS);
const text = z.string().trim().min(1);
const optText = z.string().trim().min(1).optional();
const money = z.number().finite().min(0);
const posInt = z.int32().positive();
const nonNegInt = z.int32().min(0);
const isoDate = z.string().refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');
const encoding = z.enum(['text', 'base64']);

/** Query helpers. Values arrive as strings. */
const qInt = z.coerce.number().int();
const qBool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');
const numericInput = z.union([z.number(), z.string().trim().min(1)]).pipe(z.coerce.number());
const formMoney = numericInput.pipe(money);

export const previewQuerySchema = z.object({ preview: qBool.optional() });
export const recordIdSchema = z.object({ id: text });

// Orders

export const purchaseOrderItemSchema = z.object({
  sku: optText,
  lcscPart: optText,
  name: text,
  brand: optText,
  category: category.optional(),
  footprint: optText,
  specText: optText,
  quantity: posInt,
  unitPrice: money,
  storageLocation: optText,
});

export const createOrderQuerySchema = z.object({
  skuPrefix: z.string().regex(/^[A-Z0-9]+$/).optional(),
});

export const createOrderSchema = z.object({
  channel,
  orderNumber: text,
  orderDate: isoDate,
  shippingFee: money.optional(),
  discountAmount: money.optional(),
  totalPaid: money.optional(),
  notes: optText,
  items: z.array(purchaseOrderItemSchema).min(1),
});

export const importJlcOrderSchema = z.object({
  content: z.string().min(1),
  encoding: encoding.optional(),
  fileName: optText,
  orderNumber: optText,
  orderDate: isoDate.optional(),
  shippingFee: formMoney.optional(),
  discountAmount: formMoney.optional(),
  totalPaid: formMoney.optional(),
});

export const orderListQuerySchema = z.object({
  channel: channel.optional(),
  year: qInt.min(2000).max(2100).optional(),
  page: qInt.min(1).optional(),
  pageSize: qInt.min(1).max(1000).optional(),
});

// Components

export const componentListQuerySchema = z.object({
  category: category.optional(),
  footprint: optText,
  storageLocation: optText,
  search: optText,
  lowStockOnly: qBool.optional(),
  page: qInt.min(1).optional(),
  pageSize: qInt.min(1).max(1000).optional(),
});

export const updateComponentSchema = z.object({
  name: text.optional(),
  brand: z.string().trim().nullable().optional(),
  footprint: z.string().trim().nullable().optional(),
  tolerancePct: z.number().finite().positive().max(100).nullable().optional(),
  voltageRatingV: z.number().finite().positive().max(100000).nullable().optional(),
  dielectric: z.string().trim().nullable().optional(),
  storageLocation: z.string().trim().nullable().optional(),
  minStockAlert: nonNegInt.optional(),
  notes: z.string().nullable().optional(),
});

export const bulkUpdateComponentsSchema = z.object({
  updates: z.array(updateComponentSchema.extend({ id: text })).min(1),
});

export const adjustStockSchema = z.object({
  newQty: nonNegInt,
  notes: optText,
});

// Projects and PCB batches

export const createProjectSchema = z.object({
  name: text,
  description: optText,
});

export const createPcbBatchSchema = z.object({
  projectId: text,
  revision: text,
  sourceChannel: optText,
  orderNumber: optText,
  orderDate: isoDate.optional(),
  lengthMm: z.number().positive(),
  widthMm: z.number().positive(),
  layers: posInt.optional(),
  thicknessMm: z.number().positive().optional(),
  solderMaskColor: optText,
  surfaceFinish: optText,
  totalQty: posInt,
  totalCost: money,
  storageLocation: optText,
  notes: optText,
});

export const importJlcPcbSchema = z.object({
  projectId: text,
  revision: optText,
  content: z.string().min(1),
  encoding: encoding.optional(),
  fileName: optText,
  storageLocation: optText,
});

export const updatePcbBatchSchema = z.object({
  revision: text.optional(),
  storageLocation: z.string().trim().nullable().optional(),
  notes: z.string().nullable().optional(),
  scrapUnassembledQty: posInt.optional(),
});

export const collectionUpdatePcbSchema = updatePcbBatchSchema.extend({ id: text });

export const pcbListQuerySchema = z.object({
  projectId: optText,
  hasUnassembled: qBool.optional(),
});

// BOM

export const bomListQuerySchema = z.object({ projectId: optText });
export const previewBomSchema = z.object({
  content: z.string().min(1),
  encoding: encoding.optional(),
  fileName: optText,
  formatHint: z.enum(['LCEDA', 'KICAD', 'GENERIC']).optional(),
});

export const uploadBomLineSchema = z.object({
  designators: z.array(text).min(1),
  qtyPerBoard: posInt.optional(),
  rawValue: text,
  rawFootprint: optText,
  rawLcscPart: optText,
  rawDescription: optText,
  category: category.optional(),
});

export const uploadBomSchema = previewBomSchema
  .partial({ content: true })
  .extend({
    projectId: text,
    name: text,
    revision: optText,
    lines: z.array(uploadBomLineSchema).min(1).optional(),
  })
  .refine((v) => v.content !== undefined || v.lines !== undefined, {
    message: 'Provide content or lines',
  });

export const matchRequestSchema = z.object({
  boardQty: numericInput.pipe(posInt).optional(),
});

export const updateSelectionsSchema = z.object({
  selections: z
    .array(z.object({ lineId: text, componentId: z.string().trim().min(1).nullable() }))
    .min(1),
});

export const bomExportQuerySchema = z.object({
  type: z.enum(['shortage-csv', 'pick-list']),
  boardQty: numericInput.pipe(posInt).optional(),
  passiveBufferRatio: numericInput.pipe(z.number().min(0).max(10)).optional(),
  passiveMinOrderQty: numericInput.pipe(nonNegInt).optional(),
  minOrderQtyStep: numericInput.pipe(posInt).optional(),
});

// Builds

export const createBuildSchema = z.object({
  projectId: text,
  pcbBatchId: text,
  bomUploadId: text,
  boardQty: posInt,
  firmwareVersion: optText,
});

export const updateBuildItemsSchema = z.object({
  items: z
    .array(
      z.object({
        itemId: text,
        actualQty: nonNegInt.optional(),
        isPicked: z.boolean().optional(),
        isSoldered: z.boolean().optional(),
        salvagedQty: nonNegInt.optional(),
      }),
    )
    .default([]),
  firmwareVersion: z.string().trim().nullable().optional(),
  testNotes: z.string().nullable().optional(),
});

export const settleBuildSchema = z.object({
  outcome: z.enum(['COMPLETED_SUCCESS', 'COMPLETED_SCRAPPED']),
  scrapReason: optText,
  testNotes: optText,
  firmwareVersion: optText,
  salvageItems: z.array(z.object({ itemId: text, salvagedQty: nonNegInt })).optional(),
});

export const buildListQuerySchema = z.object({
  projectId: optText,
  status: z.enum(BUILD_STATUSES).optional(),
});

// Analytics and backup

export const annualQuerySchema = z.object({
  year: qInt.min(2000).max(2100).optional(),
});

export { backupPayloadSchema } from '@/lib/backup';

export const matchStatusSchema = z.enum(BOM_MATCH_STATUSES);
