import { Prisma } from '@prisma/client';
import type { BackupPayload, RestoreBackupResult } from '@/types/domain';
import { getDb, type Tx } from '../db';
import { badRequest } from '../http';
import { backupPayloadSchema } from '../schemas';

interface TableDelegate {
  findMany(): Promise<Array<Record<string, unknown>>>;
  deleteMany(): Promise<unknown>;
  createMany(args: { data: Array<Record<string, unknown>> }): Promise<unknown>;
}

/** Insert order respects foreign keys. Deletion runs in reverse. */
const TABLES = [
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

function delegateOf(client: Tx, key: string): TableDelegate {
  return (client as unknown as Record<string, TableDelegate>)[key];
}

function dateFieldsOf(modelName: string): string[] {
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name === modelName);
  return model ? model.fields.filter((f) => f.type === 'DateTime').map((f) => f.name) : [];
}

export async function exportBackup(): Promise<BackupPayload> {
  const db = getDb();
  const tables = await db.$transaction(async (tx) => {
    const result: Record<string, Array<Record<string, unknown>>> = {};
    for (const [model, key] of TABLES) {
      result[model] = await delegateOf(tx, key).findMany();
    }
    return result;
  });
  // Date values become ISO strings through JSON serialization at the API layer.
  const normalized = JSON.parse(JSON.stringify(tables)) as BackupPayload['tables'];
  return { version: 1, exportedAt: new Date().toISOString(), tables: normalized };
}

export async function restoreBackup(payload: unknown): Promise<RestoreBackupResult> {
  const parsed = backupPayloadSchema.safeParse(payload);
  if (!parsed.success) throw badRequest('Backup payload is invalid');
  const { tables } = parsed.data;
  for (const [model] of TABLES) {
    if (!Array.isArray(tables[model])) throw badRequest(`Backup is missing table ${model}`);
  }

  const restored: Record<string, number> = {};
  await getDb().$transaction(
    async (tx) => {
      for (const [, key] of [...TABLES].reverse()) {
        await delegateOf(tx, key).deleteMany();
      }
      for (const [model, key] of TABLES) {
        const dateFields = dateFieldsOf(model);
        const rows = tables[model].map((row) => {
          const out: Record<string, unknown> = { ...row };
          for (const f of dateFields) {
            const v = out[f];
            if (typeof v === 'string') {
              const d = new Date(v);
              if (Number.isNaN(d.getTime())) throw badRequest(`Invalid date in ${model}.${f}`);
              out[f] = d;
            }
          }
          return out;
        });
        for (let i = 0; i < rows.length; i += 200) {
          await delegateOf(tx, key).createMany({ data: rows.slice(i, i + 200) });
        }
        restored[model] = rows.length;
      }
    },
    { timeout: 120000 },
  );
  return { restored };
}
