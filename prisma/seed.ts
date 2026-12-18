import { PrismaClient, type ComponentCategory, type OrderChannel } from '@prisma/client';

const prisma = new PrismaClient();

interface SeedItem {
  sku: string;
  lcscPart?: string;
  name: string;
  brand: string;
  category: ComponentCategory;
  footprint: string;
  specText: string;
  primaryValue?: number;
  unit?: 'OHM' | 'PF' | 'NH';
  tolerancePct?: number;
  voltageRatingV?: number;
  dielectric?: string;
  quantity: number;
  unitPrice: number;
  storageLocation: string;
  minStockAlert?: number;
}

/** Largest remainder allocation in integer milli-yuan. Standalone so the seed has no lib dependency. */
function allocateMilli(rawMilli: number[], adjustmentMilli: number): number[] {
  const subtotal = rawMilli.reduce((a, b) => a + b, 0);
  const exact = rawMilli.map((r) => (r * adjustmentMilli) / subtotal);
  const floors = exact.map((e) => Math.floor(e));
  let remaining = adjustmentMilli - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((e, i) => ({ i, frac: e - Math.floor(e) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; remaining > 0; k = (k + 1) % order.length, remaining--) {
    floors[order[k].i] += 1;
  }
  return rawMilli.map((r, i) => r + floors[i]);
}

async function seedOrder(params: {
  channel: OrderChannel;
  orderNumber: string;
  orderDate: string;
  shippingFee: number;
  discountAmount: number;
  items: SeedItem[];
}) {
  const rawMilli = params.items.map((i) => Math.round(i.quantity * i.unitPrice * 1000));
  const subtotalMilli = rawMilli.reduce((a, b) => a + b, 0);
  const adjustmentMilli = Math.round((params.shippingFee - params.discountAmount) * 1000);
  const allocated = allocateMilli(rawMilli, adjustmentMilli);
  const totalPaidMilli = subtotalMilli + adjustmentMilli;

  const order = await prisma.purchaseOrder.create({
    data: {
      channel: params.channel,
      orderNumber: params.orderNumber,
      orderDate: new Date(params.orderDate),
      shippingFee: params.shippingFee,
      discountAmount: params.discountAmount,
      subtotal: subtotalMilli / 1000,
      totalPaid: totalPaidMilli / 1000,
    },
  });

  for (let idx = 0; idx < params.items.length; idx++) {
    const item = params.items[idx];
    const allocatedTotal = allocated[idx] / 1000;
    const allocatedUnit = Number((allocatedTotal / item.quantity).toFixed(6));
    const component = await prisma.component.create({
      data: {
        sku: item.sku,
        lcscPart: item.lcscPart ?? null,
        name: item.name,
        brand: item.brand,
        category: item.category,
        footprint: item.footprint,
        specText: item.specText,
        primaryValue: item.primaryValue ?? null,
        unit: item.unit ?? null,
        tolerancePct: item.tolerancePct ?? null,
        voltageRatingV: item.voltageRatingV ?? null,
        dielectric: item.dielectric ?? null,
        stockQty: item.quantity,
        avgUnitCost: allocatedUnit,
        storageLocation: item.storageLocation,
        minStockAlert: item.minStockAlert ?? 0,
      },
    });
    await prisma.purchaseOrderItem.create({
      data: {
        purchaseOrderId: order.id,
        componentId: component.id,
        quantity: item.quantity,
        rawUnitPrice: item.unitPrice,
        rawLineTotal: rawMilli[idx] / 1000,
        allocatedLineTotal: allocatedTotal,
        allocatedUnitCost: allocatedUnit,
        rawDescription: item.specText,
      },
    });
    await prisma.inventoryTransaction.create({
      data: {
        componentId: component.id,
        type: 'PURCHASE_IN',
        quantityDelta: item.quantity,
        unitCostSnapshot: allocatedUnit,
        referenceType: 'PURCHASE_ORDER',
        referenceId: order.id,
        notes: params.orderNumber,
      },
    });
  }
}

async function main() {
  await prisma.buildConsumptionItem.deleteMany();
  await prisma.buildRecord.deleteMany();
  await prisma.bomLineItem.deleteMany();
  await prisma.bomUpload.deleteMany();
  await prisma.pcbBatch.deleteMany();
  await prisma.project.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.purchaseOrderItem.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.component.deleteMany();

  await seedOrder({
    channel: 'LCSC',
    orderNumber: 'SO2603018821',
    orderDate: '2026-03-01',
    shippingFee: 8,
    discountAmount: 5,
    items: [
      {
        sku: 'C25804',
        lcscPart: 'C25804',
        name: '10kΩ ±1% 0603 100mW',
        brand: 'UNI-ROYAL',
        category: 'RES',
        footprint: '0603',
        specText: '10kΩ ±1% 0603',
        primaryValue: 10000,
        unit: 'OHM',
        tolerancePct: 1,
        quantity: 100,
        unitPrice: 0.012,
        storageLocation: 'A1-01',
        minStockAlert: 20,
      },
      {
        sku: 'C25879',
        lcscPart: 'C25879',
        name: '4.7kΩ ±1% 0603 100mW',
        brand: 'UNI-ROYAL',
        category: 'RES',
        footprint: '0603',
        specText: '4.7kΩ ±1% 0603',
        primaryValue: 4700,
        unit: 'OHM',
        tolerancePct: 1,
        quantity: 100,
        unitPrice: 0.0125,
        storageLocation: 'A1-02',
        minStockAlert: 20,
      },
      {
        sku: 'C22975',
        lcscPart: 'C22975',
        name: '1kΩ ±1% 0603 100mW',
        brand: 'YAGEO',
        category: 'RES',
        footprint: '0603',
        specText: '1kΩ ±1% 0603',
        primaryValue: 1000,
        unit: 'OHM',
        tolerancePct: 1,
        quantity: 50,
        unitPrice: 0.013,
        storageLocation: 'A1-03',
        minStockAlert: 20,
      },
      {
        sku: 'C1525',
        lcscPart: 'C1525',
        name: '100nF 16V X7R ±10% 0402',
        brand: 'Samsung',
        category: 'CAP',
        footprint: '0402',
        specText: '100nF 16V X7R ±10% 0402',
        primaryValue: 100000,
        unit: 'PF',
        tolerancePct: 10,
        voltageRatingV: 16,
        dielectric: 'X7R',
        quantity: 200,
        unitPrice: 0.009,
        storageLocation: 'A2-01',
        minStockAlert: 50,
      },
      {
        sku: 'C1555',
        lcscPart: 'C1555',
        name: '22pF 50V C0G ±5% 0402',
        brand: 'Murata',
        category: 'CAP',
        footprint: '0402',
        specText: '22pF 50V C0G ±5% 0402',
        primaryValue: 22,
        unit: 'PF',
        tolerancePct: 5,
        voltageRatingV: 50,
        dielectric: 'C0G',
        quantity: 100,
        unitPrice: 0.011,
        storageLocation: 'A2-02',
        minStockAlert: 20,
      },
      {
        sku: 'C529222',
        lcscPart: 'C529222',
        name: 'STM32G431CBU6',
        brand: 'STMicroelectronics',
        category: 'IC',
        footprint: 'UFQFPN-48',
        specText: 'STM32G431CBU6 Cortex-M4 128KB Flash',
        quantity: 5,
        unitPrice: 18.5,
        storageLocation: 'B1-01',
        minStockAlert: 2,
      },
      {
        sku: 'C167220',
        lcscPart: 'C167220',
        name: '4.7uH 0603 power inductor',
        brand: 'Sunlord',
        category: 'IND',
        footprint: '0603',
        specText: '4.7uH 0603',
        primaryValue: 4700,
        unit: 'NH',
        quantity: 30,
        unitPrice: 0.1,
        storageLocation: 'A3-01',
      },
    ],
  });

  // Out-of-stock YAGEO 10k resistor, used up in earlier builds.
  await prisma.component.create({
    data: {
      sku: 'C22775',
      lcscPart: 'C22775',
      name: '10kΩ ±1% 0603 100mW',
      brand: 'YAGEO',
      category: 'RES',
      footprint: '0603',
      specText: '10kΩ ±1% 0603',
      primaryValue: 10000,
      unit: 'OHM',
      tolerancePct: 1,
      stockQty: 0,
      avgUnitCost: 0.0115,
      storageLocation: 'A1-04',
      minStockAlert: 20,
    },
  });

  await seedOrder({
    channel: 'TAOBAO',
    orderNumber: 'TB202603050091',
    orderDate: '2026-03-05',
    shippingFee: 6,
    discountAmount: 2,
    items: [
      {
        sku: 'TB-CONN-PH20-0001',
        name: 'JST PH2.0 4P connector',
        brand: 'JST',
        category: 'CONN',
        footprint: 'PH2.0',
        specText: 'PH2.0 4P vertical',
        quantity: 20,
        unitPrice: 0.45,
        storageLocation: 'C1-01',
      },
      {
        sku: 'TB-MECH-M3-0001',
        name: 'M3x10 brass standoff',
        brand: 'Generic',
        category: 'MECH',
        footprint: 'M3',
        specText: 'M3x10 female-female',
        quantity: 50,
        unitPrice: 0.18,
        storageLocation: 'C2-01',
      },
      {
        sku: 'TB-IC-MOD-0001',
        name: 'INA240 current sense module',
        brand: 'Generic',
        category: 'IC',
        footprint: 'MOD',
        specText: 'INA240A2 breakout',
        quantity: 3,
        unitPrice: 22,
        storageLocation: 'B2-01',
        minStockAlert: 5,
      },
    ],
  });

  const foc = await prisma.project.create({
    data: { name: 'MiniFOC-Driver', description: 'Three-phase BLDC FOC driver board with STM32G4' },
  });
  const pd = await prisma.project.create({
    data: { name: 'USB-PD-Trigger', description: 'USB PD sink trigger board with fixed output voltage' },
  });

  const focV10 = await prisma.pcbBatch.create({
    data: {
      projectId: foc.id,
      revision: 'v1.0',
      sourceChannel: 'JLC',
      orderNumber: 'JLC-W2602201',
      orderDate: new Date('2026-02-20'),
      lengthMm: 50,
      widthMm: 40,
      layers: 4,
      thicknessMm: 1.6,
      solderMaskColor: 'Matte Black',
      surfaceFinish: 'ENIG',
      totalQty: 5,
      totalCost: 65,
      unitCost: 13,
      storageLocation: 'PCB-A1',
      unassembledQty: 5,
    },
  });
  await prisma.pcbBatch.create({
    data: {
      projectId: foc.id,
      revision: 'v1.1',
      sourceChannel: 'JLC',
      orderNumber: 'JLC-W2603101',
      orderDate: new Date('2026-03-10'),
      lengthMm: 50,
      widthMm: 40,
      layers: 4,
      thicknessMm: 1.6,
      solderMaskColor: 'Blue',
      surfaceFinish: 'Lead-free HASL',
      totalQty: 5,
      totalCost: 42,
      unitCost: 8.4,
      storageLocation: 'PCB-A1',
      unassembledQty: 5,
    },
  });
  await prisma.pcbBatch.create({
    data: {
      projectId: pd.id,
      revision: 'v1.0',
      sourceChannel: 'JLC',
      orderNumber: 'JLC-W2603151',
      orderDate: new Date('2026-03-15'),
      lengthMm: 35,
      widthMm: 25,
      layers: 2,
      thicknessMm: 1.6,
      solderMaskColor: 'Green',
      surfaceFinish: 'HASL',
      totalQty: 10,
      totalCost: 20,
      unitCost: 2,
      storageLocation: 'PCB-A2',
      unassembledQty: 10,
    },
  });
  void focV10;

  const bom = await prisma.bomUpload.create({
    data: {
      projectId: foc.id,
      name: 'MiniFOC-Driver v1.0 BOM',
      revision: 'v1.0',
      sourceFormat: 'LCEDA',
      fileName: 'MiniFOC-Driver_v1.0_BOM.csv',
    },
  });
  const bomLines: Array<{
    designators: string;
    qty: number;
    value: string;
    footprint: string;
    lcsc: string | null;
    category: ComponentCategory;
  }> = [
    { designators: 'R1,R2,R3,R4', qty: 4, value: '10k 1%', footprint: '0603', lcsc: 'C22775', category: 'RES' },
    { designators: 'C1,C2,C3,C4,C5', qty: 5, value: '0.1uF 16V X7R', footprint: '0402', lcsc: 'C1525', category: 'CAP' },
    { designators: 'U1', qty: 1, value: 'STM32G431CBU6', footprint: 'UFQFPN-48', lcsc: 'C529222', category: 'IC' },
    { designators: 'J1', qty: 1, value: 'JST PH2.0 4P', footprint: 'PH2.0', lcsc: null, category: 'CONN' },
    { designators: 'U2', qty: 1, value: 'DRV8316C', footprint: 'WQFN-40', lcsc: 'C2891005', category: 'IC' },
  ];
  for (let i = 0; i < bomLines.length; i++) {
    const l = bomLines[i];
    await prisma.bomLineItem.create({
      data: {
        bomUploadId: bom.id,
        lineNumber: i + 1,
        designators: l.designators,
        qtyPerBoard: l.qty,
        rawValue: l.value,
        rawFootprint: l.footprint,
        rawLcscPart: l.lcsc,
        category: l.category,
      },
    });
  }

  const counts = {
    components: await prisma.component.count(),
    orders: await prisma.purchaseOrder.count(),
    transactions: await prisma.inventoryTransaction.count(),
    projects: await prisma.project.count(),
    pcbBatches: await prisma.pcbBatch.count(),
    bomLines: await prisma.bomLineItem.count(),
  };
  console.log('seed complete', counts);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
