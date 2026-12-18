import { z } from 'zod';

/** Insert order respects foreign keys. Deletion runs in reverse. */
export const TABLES = [
  ['Component', 'component'],
  ['PurchaseOrder', 'purchaseOrder'],
  ['PurchaseOrderItem', 'purchaseOrderItem'],
  ['InventoryTransaction', 'inventoryTransaction'],
  ['Project', 'project'],
  ['PcbBatch', 'pcbBatch'],
  ['BomUpload', 'bomUpload'],
  ['BomLineItem', 'bomLineItem'],
  ['BuildRecord', 'buildRecord'],
  ['BuildConsumptionItem', 'buildConsumptionItem'],
] as const;

export const backupPayloadSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().refine((value) => !Number.isNaN(Date.parse(value))),
  tables: z.record(z.string(), z.array(z.object({ id: z.string().trim().min(1) }).catchall(z.unknown()))),
}).refine(({ tables }) => TABLES.every(([model]) => Array.isArray(tables[model])), {
  message: 'Backup is missing required tables',
});
