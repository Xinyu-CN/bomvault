import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { GET as backup, POST as restore } from '@/app/api/backup/route';
import { POST as upload } from '@/app/api/boms/route';
import { GET as getBom } from '@/app/api/boms/[id]/route';
import { GET as exportBom } from '@/app/api/boms/[id]/export/route';
import { POST as match } from '@/app/api/boms/[id]/match/route';
import { GET as getBuild } from '@/app/api/builds/[id]/route';
import { POST as build } from '@/app/api/builds/route';
import { POST as settle } from '@/app/api/builds/[id]/settle/route';
import { GET as components } from '@/app/api/components/route';
import { PATCH as patchComponent } from '@/app/api/components/[id]/route';
import { GET as transactions } from '@/app/api/components/[id]/transactions/route';
import { GET as health } from '@/app/api/health/route';
import { POST as createOrder } from '@/app/api/orders/route';
import { POST as importOrder } from '@/app/api/orders/import-jlc/route';
import { POST as pcb } from '@/app/api/pcbs/route';
import { apiFetch, fetchAllPages, fetchAttachment, readFileForUpload } from '@/components/api';
import { inputNumber, inputQuantity, optionalFee } from '@/components/inputs';
import { backupPayloadSchema } from '@/lib/backup';
import { getDb } from '@/server/db';
import { exportBackup, restoreBackup } from '@/server/services/backupService';
import type { BackupPayload, ComponentDto } from '@/types/domain';
import { useTestDb } from './testDb';

const origin = 'http://localhost';
const context = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (path: string, data: unknown) => new Request(origin + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
});
const orderCsv = [
  '订单号,LC-1',
  '订单日期,2025-03-15',
  '运费,3',
  '优惠,1',
  '商品编号,商品名称,数量,单价,金额',
  'C1234,10kΩ,3,0.333,1.00',
  'C9876,IC,1,2,2',
].join('\n');
const bomCsv = 'Reference,Value,LCSC Part #,Qty\nR1,10k,C1234,1';

afterEach(() => vi.unstubAllGlobals());

describe('frontend requests and route handlers', () => {
  useTestDb();
  let empty: BackupPayload;
  beforeAll(async () => {
    empty = await exportBackup();
  });

  beforeEach(async () => {
    await restoreBackup(empty);
  });

  it('rejects invalid preview flags, fields and malformed multipart without importing', async () => {
    const body = { content: orderCsv };
    for (const query of ['preview=maybe', 'preview=true&preview=false']) {
      const response = await importOrder(post(`/api/orders/import-jlc?${query}`, body));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ ok: false, error: { message: expect.any(String) } });
    }
    for (const shippingFee of [null, false, '', -1]) {
      expect((await importOrder(post('/api/orders/import-jlc', { ...body, shippingFee }))).status).toBe(400);
    }
    expect((await importOrder(post('/api/orders/import-jlc', { content: orderCsv.replace('0.333', '-1') }))).status).toBe(400);
    const invalid = new Request(origin + '/api/boms?preview=true', {
      method: 'POST', headers: { 'Content-Type': 'multipart/form-data' }, body: 'invalid',
    });
    expect((await upload(invalid)).status).toBe(400);
    for (const extra of [{ encoding: 'raw' }, { formatHint: 'unknown' }, { content: 'not a BOM' },
      { content: 'Value,Qty\nIC,-2' }]) {
      expect((await upload(post('/api/boms?preview=true', { content: bomCsv, ...extra }))).status).toBe(400);
    }
    expect(await getDb().purchaseOrder.count()).toBe(0);
    expect(await getDb().bomUpload.count()).toBe(0);
  });

  it('previews multipart and imports JSON with identical file metadata and milli-yuan allocations', async () => {
    const form = new FormData();
    form.set('file', new File([orderCsv], 'order.csv'));
    const response = await importOrder(new Request(origin + '/api/orders/import-jlc?preview=true', {
      method: 'POST', body: form,
    }));
    expect(response.status).toBe(200);
    const { data } = await response.json();
    expect(data).toMatchObject({
      orderNumber: 'LC-1', orderDate: '2025-03-15', shippingFee: 3, discountAmount: 1, subtotal: 3, totalPaid: 5,
    });
    expect(await getDb().component.count()).toBe(0);
    const file = await readFileForUpload(new File([orderCsv], 'order.csv'));
    const imported = await importOrder(post('/api/orders/import-jlc', file));
    expect(imported.status).toBe(201);
    const { data: { order } } = await imported.json();
    expect(order.orderDate.slice(0, 10)).toBe(data.orderDate);
    expect(order.subtotal).toBe(data.subtotal);
    expect(order.totalPaid).toBe(data.totalPaid);
    for (const item of data.items) {
      expect(order.items).toContainEqual(expect.objectContaining({
        sku: item.lcscPart, rawLineTotal: item.rawLineTotal,
        allocatedLineTotal: item.allocatedLineTotal, allocatedUnitCost: item.allocatedUnitCost,
      }));
    }
  });

  it('assigns custom SKU sequences at write time and still accepts explicit existing SKUs', async () => {
    const item = { name: '10k', category: 'RES', footprint: 'R0603', unitPrice: 1, quantity: 2 };
    const body = { channel: 'TAOBAO', orderDate: '2026-03-10', items: [item] };
    for (const suffix of ['0001', '0002']) {
      const result = await createOrder(post('/api/orders?skuPrefix=LAB', { ...body, orderNumber: suffix }));
      expect(result.status).toBe(201);
      expect((await result.json()).data.items[0].sku).toBe(`LAB-RES-0603-${suffix}`);
    }
    const sku = 'LAB-RES-0603-0001';
    const result = await createOrder(post('/api/orders', {
      ...body, orderNumber: 'restock', items: [{ ...item, sku }],
    }));
    expect(result.status).toBe(201);
    expect((await getDb().component.findUniqueOrThrow({ where: { sku } })).stockQty).toBe(4);
  });

  it('reads XLSX via the browser upload encoding and rejects malformed base64', async () => {
    const book = XLSX.utils.book_new();
    const rows = [['Reference', 'Value', 'Qty'], ['R1', '10k', 1]];
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Board');
    const file = new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' })], 'bom.xlsx');
    const body = await readFileForUpload(file);
    expect(body.encoding).toBe('base64');
    const result = await upload(post('/api/boms?preview=true', body));
    expect((await result.json()).data.lines[0].rawValue).toBe('10k');
    const invalid = await upload(post('/api/boms?preview=true', { ...body, content: body.content + '!!' }));
    expect(invalid.status).toBe(400);
  });

  it('supports read-only BOM matching, persisted matching, downloads and build details', async () => {
    await getDb().component.create({ data: { sku: 'C1234', name: '10k', stockQty: 3, lcscPart: 'C1234' } });
    const project = await getDb().project.create({ data: { name: 'Preview' } });
    const preview = await upload(post('/api/boms?preview=1', { content: bomCsv }));
    expect((await preview.json()).data.lines).toHaveLength(1);
    expect(await getDb().bomUpload.count()).toBe(0);
    const saved = await upload(post('/api/boms', { name: 'Board', projectId: project.id, content: bomCsv }));
    expect(saved.status).toBe(201);
    const { data: { bom } } = await saved.json();
    const ctx = context(bom.id);
    const path = `/api/boms/${bom.id}`;
    const detail = async () => (await (await getBom(new Request(origin + path), ctx)).json()).data.items[0];
    const matched = await match(post(path + '/match?preview=true', { boardQty: 4 }), ctx);
    expect((await matched.json()).data.lines[0]).toMatchObject({ requiredQty: 4, shortageQty: 1 });
    expect((await detail()).selectedComponentId).toBeNull();
    await match(post(path + '/match', { boardQty: '1' }), ctx);
    expect((await detail()).selectedComponentId).toBeTruthy();
    const url = path + '/export?type=shortage-csv&boardQty=4&passiveMinOrderQty=0&minOrderQtyStep=1';
    vi.stubGlobal('fetch', (path: string) => exportBom(new Request(origin + path), ctx));
    expect(await fetchAttachment(url, 'text/csv')).toContain('C1234');
    await expect(fetchAttachment(url + '&passiveBufferRatio=10.1', 'text/csv')).rejects.toThrow('passiveBufferRatio');
    await expect(apiFetch(path + '/export?type=pick-list&boardQty=1.1')).rejects.toThrow('boardQty');

    const batch = { projectId: project.id, revision: 'v1', lengthMm: 30, widthMm: 20, totalQty: 1, totalCost: 0 };
    const invalid = await pcb(post('/api/pcbs', { ...batch, content: 'Length,Width,Qty,Total,Layers\n30,20,1,-1,1.5' }));
    expect(invalid.status).toBe(400);
    const { data } = await (await pcb(post('/api/pcbs', batch))).json();
    const input = { projectId: project.id, pcbBatchId: data.id, bomUploadId: bom.id };
    expect((await build(post('/api/builds', { ...input, boardQty: 2 }))).status).toBe(409);
    const created = await build(post('/api/builds', { ...input, boardQty: 1 }));
    const { data: record } = await created.json();
    const buildPath = '/api/builds/' + record.id;
    const result = await getBuild(new Request(origin + buildPath), context(record.id));
    expect((await result.json()).data.items[0]).toMatchObject({ actualQty: 1, footprint: null });
    const badSalvage = await settle(post(buildPath + '/settle', {
      outcome: 'COMPLETED_SCRAPPED', salvageItems: [{ itemId: record.items[0].id, salvagedQty: 2 }],
    }), context(record.id));
    expect(badSalvage.status).toBe(400);
    expect((await getDb().buildRecord.findUniqueOrThrow({ where: { id: record.id } })).status).toBe('IN_PROGRESS');
  });

  it('handles empty lists, all pages and transaction histories beyond the first 100 records', async () => {
    vi.stubGlobal('fetch', (path: string) => components(new Request(origin + path)));
    const before = await getDb().component.count();
    await getDb().component.createMany({
      data: Array.from({ length: 1001 }, (_, i) => ({ name: 'part', sku: `test-${i}` })),
    });
    const items = await fetchAllPages<ComponentDto>('/api/components');
    expect(new Set(items.map((i) => i.id)).size).toBe(before + 1001);
    const id = items.find((i) => i.sku === 'test-1')!.id;
    const req = new Request(origin + `/api/components/${id}/transactions`);
    expect((await (await transactions(req, context(id))).json()).data).toEqual([]);
    await getDb().inventoryTransaction.createMany({
      data: Array.from({ length: 101 }, () => ({ componentId: id, type: 'MANUAL_ADJUST' as const, quantityDelta: 1 })),
    });
    expect((await (await transactions(req, context(id))).json()).data).toHaveLength(101);
  });

  it('rolls back malformed backup rows and reports a client error', async () => {
    await getDb().project.create({ data: { name: 'Keep' } });
    const invalid = { ...empty, tables: { ...empty.tables, Project: [{ id: 'project-without-name' }] } };
    expect((await restore(post('/api/backup', invalid))).status).toBe(400);
    expect(await getDb().project.count({ where: { name: 'Keep' } })).toBe(1);
  });

  it('returns standard errors for missing IDs and raw JSON for backup', async () => {
    for (const handler of [getBom, getBuild, transactions]) {
      const response = await handler(new Request(origin), context('missing'));
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ ok: false, error: { code: 'NOT_FOUND' } });
    }
    vi.stubGlobal('fetch', backup);
    const payload = JSON.parse(await fetchAttachment('/api/backup', 'application/json'));
    expect(backupPayloadSchema.safeParse(payload).success).toBe(true);
    expect(backupPayloadSchema.safeParse({ ...payload, exportedAt: null }).success).toBe(false);
    expect(backupPayloadSchema.safeParse({ ...payload, tables: { Project: [] } }).success).toBe(false);
  });

  it('enforces voltage and tolerance from BOM description and allows updating passive specs', async () => {
    const project = await getDb().project.create({ data: { name: 'SpecGate' } });
    const lowV = await getDb().component.create({
      data: {
        sku: 'CAP-16V',
        name: '100nF 16V X7R',
        category: 'CAP',
        footprint: '0402',
        primaryValue: 100000,
        unit: 'PF',
        voltageRatingV: 16,
        tolerancePct: 10,
        dielectric: 'X7R',
        stockQty: 100,
        avgUnitCost: 0.01,
      },
    });
    const highV = await getDb().component.create({
      data: {
        sku: 'CAP-50V',
        name: '100nF 50V X7R',
        category: 'CAP',
        footprint: '0402',
        primaryValue: 100000,
        unit: 'PF',
        voltageRatingV: 10,
        tolerancePct: 20,
        dielectric: 'X5R',
        stockQty: 50,
        avgUnitCost: 0.02,
      },
    });

    const patchRes = await patchComponent(
      new Request(origin + `/api/components/${highV.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          footprint: 'C0402',
          voltageRatingV: 50,
          tolerancePct: 10,
          dielectric: 'X7R',
        }),
      }),
      context(highV.id),
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).data as ComponentDto;
    expect(patched.footprint).toBe('0402');
    expect(patched.voltageRatingV).toBe(50);
    expect(patched.tolerancePct).toBe(10);
    expect(patched.dielectric).toBe('X7R');

    const bomRes = await upload(
      post('/api/boms', {
        projectId: project.id,
        name: 'HighVoltageCapBOM',
        lines: [
          {
            designators: ['C1'],
            rawValue: '100nF',
            rawDescription: '50V ±10% X7R 0402',
            rawFootprint: '0402',
            category: 'CAP',
          },
        ],
      }),
    );
    expect(bomRes.status).toBe(201);
    const bomId = (await bomRes.json()).data.bom.id as string;

    const matchRes = await match(post(`/api/boms/${bomId}/match`, { boardQty: 1 }), context(bomId));
    expect(matchRes.status).toBe(200);
    const lineMatch = (await matchRes.json()).data.lines[0];
    expect(lineMatch.recommendedComponentId).toBe(highV.id);
    expect(lineMatch.candidates.map((c: { componentId: string }) => c.componentId)).not.toContain(lowV.id);
  });

  it('reports healthy database connectivity on /api/health', async () => {
    const res = await health();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, data: { status: 'ok' } });
  });
});

it('rejects invalid input without truncating quantities or defaulting invalid fees to zero', () => {
  for (const input of ['1.2', '-1', '', ' ', '2147483648', '10x', 'Infinity']) {
    expect(inputQuantity(input)).toBeNaN();
  }
  expect(inputQuantity('0')).toBe(0);
  expect(inputNumber('')).toBeNaN();
  expect(optionalFee('0', '运费')).toBe(0);
  expect(optionalFee('', '运费')).toBeUndefined();
  expect(() => optionalFee('-0.1', '运费')).toThrow('运费');
});

it('surfaces server messages and rejects malformed response envelopes', async () => {
  for (const payload of [{ ok: true }, {}, null, { ok: false }]) {
    vi.stubGlobal('fetch', async () => Response.json(payload));
    await expect(apiFetch('/api/orders')).rejects.toThrow('响应格式无效');
  }
  vi.stubGlobal('fetch', async () => Response.json({ ok: false, error: { message: 'Backup failed' } }, { status: 500 }));
  await expect(fetchAttachment('/api/backup', 'application/json')).rejects.toThrow('Backup failed');
});
