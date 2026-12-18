import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  expandDesignators,
  generateInternalSku,
  inferComponentCategory,
  normalizeFootprint,
  normalizePassiveSpec,
  parseBomFile,
  parseJlcPcbFile,
  parseLcscOrderFile,
} from '@/lib/parsers';
import type { ComponentCategory } from '@/types/domain';

function workbook(rows: (string | number)[][]): Uint8Array {
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Items');
  return new Uint8Array(XLSX.write(book, { bookType: 'xlsx', type: 'array' }));
}

describe('normalizePassiveSpec', () => {
  it.each([
    ['10k', 10000], ['10K', 10000], ['10KΩ', 10000], ['10kohm', 10000], ['10 kΩ', 10000],
    ['4.7k', 4700], ['4K7', 4700], ['4R7', 4.7], ['0R', 0], ['0Ω', 0], ['100R', 100],
    ['1M', 1000000], ['2M2', 2200000], ['10mΩ', 0.01], ['R010', 0.01], ['2R2', 2.2],
  ])('reads resistance %s in ohms', (text, primaryValue) => {
    expect(normalizePassiveSpec(text)).toMatchObject({ category: 'RES', unit: 'OHM', primaryValue });
  });

  it.each([
    ['0.1uF', 100000], ['0.1µF', 100000], ['0.1μF', 100000], ['100nF', 100000],
    ['22pF', 22], ['1uF', 1000000], ['10u', 10000000], ['100n', 100000],
    ['4n7', 4700], ['4.7nF', 4700], ['2p2', 2.2], ['1F', 1e12],
  ])('reads capacitance %s in picofarads', (text, primaryValue) => {
    expect(normalizePassiveSpec(text)).toMatchObject({ category: 'CAP', unit: 'PF', primaryValue });
  });

  it.each([
    ['4.7uH', 4700], ['10uH', 10000], ['100nH', 100], ['1mH', 1000000], ['4u7', 4700],
  ])('reads inductance %s in nanohenries', (text, primaryValue) => {
    expect(normalizePassiveSpec(text)).toMatchObject({ category: 'IND', unit: 'NH', primaryValue });
  });

  it.each<[string, ComponentCategory, number | null]>([
    ['103', 'RES', 10000], ['103', 'CAP', 10000], ['1002', 'RES', 10000],
    ['4701', 'RES', 4700], ['104', 'CAP', 100000], ['2R2', 'IND', 2200], ['4R7', 'IND', 4700],
    ['0603', 'RES', null], ['0805 1% 100mW', 'RES', null], ['R0603 1/10W 103', 'RES', 10000],
    ['0805 1002 4R7', 'RES', 4.7], ['0.1uF', 'RES', null], ['10KΩ', 'CAP', null],
    ['103 4701', 'RES', null], ['10k', 'IC', null],
  ])('uses %s in category %s', (text, category, primaryValue) => {
    expect(normalizePassiveSpec(text, category)).toMatchObject({ category, primaryValue });
  });

  it('separates context and electrical ratings from the marking', () => {
    expect(normalizePassiveSpec('贴片电阻 1002 +/-5% 0.1W 0603')).toEqual({
      category: 'RES', primaryValue: 10000, unit: 'OHM', tolerancePct: 5,
      voltageRatingV: null, dielectric: null, footprint: '0603',
    });
    expect(normalizePassiveSpec('22pF ±0.5% NP0 6.3V 0805', 'CAP', 'C0402')).toEqual({
      category: 'CAP', primaryValue: 22, unit: 'PF', tolerancePct: 0.5,
      voltageRatingV: 6.3, dielectric: 'C0G', footprint: '0402',
    });
    expect(normalizePassiveSpec('100nF 25 V X7R ±10%')).toMatchObject({
      tolerancePct: 10, voltageRatingV: 25, dielectric: 'X7R',
    });
    expect(normalizePassiveSpec('1002')).toMatchObject({ category: null, primaryValue: null, unit: null });
    expect(normalizePassiveSpec('')).toEqual({
      category: null, primaryValue: null, unit: null, tolerancePct: null,
      voltageRatingV: null, dielectric: null, footprint: null,
    });
  });

  it('does not decode identifiers as markings', () => {
    expect(normalizePassiveSpec('TB-RES-0603-0001', 'RES').primaryValue).toBeNull();
    expect(normalizePassiveSpec('ABC-103', 'RES').primaryValue).toBeNull();
    expect(normalizePassiveSpec('U1')).toMatchObject({ category: null, primaryValue: null });
    expect(normalizePassiveSpec('P123')).toMatchObject({ category: null, primaryValue: null });
  });

  it.each(['C0G', 'COG', 'NP0', 'npo'])('normalizes %s dielectric', dielectric => {
    expect(normalizePassiveSpec(`100nF ${dielectric}`).dielectric).toBe('C0G');
  });

  it.each(['X7R', 'X5R', 'X6S', 'X7S', 'Y5V', 'Z5U'])('isolates %s from voltage', dielectric => {
    expect(normalizePassiveSpec(`100nF ${dielectric} 16V`)).toMatchObject({ dielectric, voltageRatingV: 16 });
  });
});

describe('component metadata', () => {
  it.each([
    ['R0603', '0603'], ['C0402', '0402'], ['L0805', '0805'], ['0603', '0603'],
    ['0603 (1608 Metric)', '0603'], ['SMD 0603', '0603'], ['RES-0603', '0603'],
    ['C_0402_1005Metric', '0402'], [' Resistor_SMD:R_0603_1608Metric ', '0603'],
    ['UFQFPN-48', 'UFQFPN-48'], ['SOT-23', 'SOT-23'], ['PH2.0', 'PH2.0'],
    [' SOIC   wide ', 'SOIC wide'], [null, null], [undefined, null], ['  ', null],
  ])('normalizes package %s', (text, expected) => {
    expect(normalizeFootprint(text)).toBe(expected);
  });

  it.each([
    ['R12', 'RES'], ['C9', 'CAP'], ['L2', 'IND'], ['LED1', 'DIODE'], ['D1', 'DIODE'],
    ['U4', 'IC'], ['IC1', 'IC'], ['J1', 'CONN'], ['P1', 'CONN'], ['CN3', 'CONN'],
    ['X2', 'CONN'], ['MH2', 'MECH'], ['SW1', 'MECH'], ['FB2', 'IND'], ['Y1', 'OTHER'],
  ])('prioritizes designator %s', (ref, category) => {
    expect(inferComponentCategory('capacitor', [ref])).toBe(category);
  });

  it.each([
    ['贴片电阻', 'RES'], ['陶瓷电容', 'CAP'], ['电感', 'IND'], ['发光二极管', 'DIODE'],
    ['连接器', 'CONN'], ['排针', 'CONN'], ['芯片', 'IC'], ['Resistor', 'RES'],
    ['CAPACITOR', 'CAP'], ['power inductor', 'IND'], ['Diode', 'DIODE'], ['pin header', 'CONN'],
    ['connector', 'CONN'], ['MCU', 'IC'], ['100nF', 'CAP'], ['unknown', 'OTHER'],
  ])('recognizes %s', (text, expected) => {
    expect(inferComponentCategory(text)).toBe(expected);
  });

  it('expands references and deduplicates them in first-seen order', () => {
    expect(expandDesignators('R1-R4, R2;R4~R6，C10-C12、TP1\nTP1 R8')).toEqual([
      'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'C10', 'C11', 'C12', 'TP1', 'R8',
    ]);
    expect(expandDesignators('R01 - R03')).toEqual(['R01', 'R02', 'R03']);
    expect(expandDesignators('')).toEqual([]);
  });

  it('ignores unrelated and malformed sequences, gaps and punctuation in the package', () => {
    expect(generateInternalSku({
      category: 'CONN', footprint: 'ph2.0', existingSkus: [
        'TB-CONN-PH20-0001', 'TB-CONN-PH20-0012', 'TB-CONN-PH20-9999X',
        'TB-CONN-PH20-123', 'TB-IC-PH20-5555', 'CUSTOM-CONN-PH20-5555', 'TB-CONN-NA-0030',
      ],
    })).toBe('TB-CONN-PH20-0013');
    expect(generateInternalSku({ category: 'RES', footprint: '---', existingSkus: [] })).toBe('TB-RES-NA-0001');
    expect(generateInternalSku({
      prefix: 'A.1', category: 'IC', existingSkus: ['A.1-IC-NA-0009', 'AX1-IC-NA-0099'],
    })).toBe('A.1-IC-NA-0010');
  });
});

describe('parseBomFile', () => {
  it('reads quoted multiline references and semicolons with irregular LCEDA headers', () => {
    const result = parseBomFile(new TextEncoder().encode(
      '\uFEFF Ｄｅｓｉｇｎａｔｏｒ ;  FooT print ; QUANTITY; CoMMent ;Value; Supplier Part #;Manufacturer;Manufacturer Part;\r\n' +
      '"R1-R2,\r\nR3;R2";R0603;4;10k;other;c1234;Brand;R10K;\r\n' +
      'C1;0402;;;"100nF, X7R";N/A;;;\r\n;;;;;;;;\r\n',
    ));
    expect(result.format).toBe('LCEDA');
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      lineNumber: 2, designators: ['R1', 'R2', 'R3'], qtyPerBoard: 3, rawFootprint: 'R0603',
      rawValue: '10k', rawLcscPart: 'C1234', manufacturer: 'Brand', mpn: 'R10K',
      category: 'RES', spec: { primaryValue: 10000, footprint: '0603' },
    });
    expect(result.lines[1]).toMatchObject({
      qtyPerBoard: 1, rawValue: '100nF, X7R', rawLcscPart: null, spec: { dielectric: 'X7R' },
    });
    expect(result.warnings).toEqual(['Line 2: quantity 4 does not match designator count 3']);
  });

  it.each(['Reference', 'References', 'Ref', 'Refs'])('detects KiCad from %s and skips DNP', header => {
    const result = parseBomFile(
      `${header},Value,Comment,Footprint,Qty,Do not populate,Description\n` +
      '"C1, C2",0.1uF,alternate,C_0402_1005Metric,2,false,16V X5R\n' +
      'L1,4u7,,L0805,1,TRUE,\nU1,MCU,,QFN,1,1,',
    );
    expect(result.format).toBe('KICAD');
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({
      rawValue: '0.1uF', qtyPerBoard: 2, category: 'CAP',
      spec: { primaryValue: 100000, voltageRatingV: 16, dielectric: 'X5R', footprint: '0402' },
    });
    expect(result.warnings).toEqual(['Line 3: DNP item skipped', 'Line 4: DNP item skipped']);
  });

  it('reads Chinese workbook headers and a valid secondary supplier part column', () => {
    const result = parseBomFile(workbook([
      ['位号', '封装', '数量', '型号', '立创编号', 'Supplier Part Number'],
      ['L2~L3', 'L0805', 2, '2R2', 'C22', 'c456'],
      ['', '', 4, '连接器', 'BAD', ''],
      ['', '', 42, '', '', ''],
    ]));
    expect(result.format).toBe('LCEDA');
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0]).toMatchObject({
      designators: ['L2', 'L3'], rawLcscPart: 'C456', category: 'IND', spec: { primaryValue: 2200 },
    });
    expect(result.lines[1]).toMatchObject({ qtyPerBoard: 4, rawLcscPart: null, category: 'CONN' });
  });

  it('honors a format hint and falls back to generic for shared columns', () => {
    expect(parseBomFile('Value\tFootprint\tQty\n22pF\t0603\t5').format).toBe('GENERIC');
    const result = parseBomFile('Reference,Value,Comment\nC1,1uF,2p2', 'bom.csv', 'LCEDA');
    expect(result.lines[0].rawValue).toBe('2p2');
  });

  it('keeps rows from a single reference column', () => {
    const result = parseBomFile('Reference\nR1-R3\nC1');
    expect(result.lines.map(item => item.qtyPerBoard)).toEqual([3, 1]);
  });
});

describe('parseLcscOrderFile', () => {
  it('extracts Chinese metadata, unit prices, product fields and summary amounts', () => {
    const result = parseLcscOrderFile([
      '\uFEFF订单号： SO123', '下单时间,2026年3月1日', '',
      ' 商品 编号 ,订购数量,含税单价（元）,金额,商品型号,厂牌,封装,商品名称,规格',
      'c777,10,￥0.01234 元,,ABC,ACME,R0603,贴片电阻,10KΩ ±1% 100mW',
      'C888,5,,"¥1,234.50 CNY",XYZ,ACME,C0402,陶瓷电容,0.1µF X7R 50V',
      '合计,15,,,', ',运费,,￥8', '优惠：-￥5.00', '实付,,,"￥1,237.62"',
    ].join('\n'));
    expect(result).toMatchObject({
      orderNumber: 'SO123', orderDate: '2026-03-01', shippingFee: 8,
      discountAmount: 5, totalPaid: 1237.62, warnings: [],
    });
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      lcscPart: 'C777', mpn: 'ABC', brand: 'ACME', footprint: '0603', category: 'RES',
      name: '贴片电阻', description: '10KΩ ±1% 100mW', quantity: 10,
      rawUnitPrice: 0.01234, rawLineTotal: 0.1234, spec: { primaryValue: 10000, tolerancePct: 1 },
    });
    expect(result.items[1]).toMatchObject({
      rawUnitPrice: 246.9, rawLineTotal: 1234.5,
      spec: { category: 'CAP', primaryValue: 100000, dielectric: 'X7R', voltageRatingV: 50 },
    });
  });

  it('reads UTF-8 TSV bytes with mixed case and full-width fields and warns on dirty rows', () => {
    const bytes = new TextEncoder().encode([
      '\uFEFFOrder No\tSO456', 'Order Date\t2026-03-01 12:30:00',
      'ＬＣＳＣ Ｐａｒｔ ＃\tORDER qTy\tUnit PRICE\tExt.Price\tMPN\tBrand\tPackage\tDescription',
      'C123\t1,000\t$0.12345 each\t123.45\tA\tM\tL0805\tInductor 4.7uH',
      'C456\t2\t\t\t\t\t\tMCU', 'C789\tinvalid', 'Total\t1002',
      'Shipping\t$2', 'Coupon\t-$1', 'Grand Total\t$124.45',
    ].join('\r\n'));
    const result = parseLcscOrderFile(bytes);
    expect(result).toMatchObject({
      orderNumber: 'SO456', orderDate: '2026-03-01', shippingFee: 2, discountAmount: 1, totalPaid: 124.45,
    });
    expect(result.items).toHaveLength(2);
    expect(result.items[0]).toMatchObject({
      lcscPart: 'C123', quantity: 1000, rawUnitPrice: 0.12345, rawLineTotal: 123.45,
      mpn: 'A', brand: 'M', category: 'IND', spec: { primaryValue: 4700 },
    });
    expect(result.warnings).toHaveLength(2);
  });

  it('detects an XLSX order by ZIP signature and converts an Excel date serial', () => {
    const result = parseLcscOrderFile(workbook([
      ['Order Number', 'Order Date', 'LCSC Part Number', 'Qty', 'Amount', 'Manufacture Part Number', 'Comment'],
      ['SO789', 46082.5, 'C12345', 3, 1, 'MPN1', '22pF'],
    ]));
    expect(result.orderDate).toBe('2026-03-01');
    expect(result.orderNumber).toBe('SO789');
    expect(result.items[0]).toMatchObject({
      rawUnitPrice: 1 / 3, rawLineTotal: 1, mpn: 'MPN1', category: 'CAP', spec: { primaryValue: 22 },
    });
  });

  it('finds a semicolon header after metadata containing other delimiters', () => {
    const result = parseLcscOrderFile('Export, generated\nOrder No;SO5\nPart Number;Quantity;Price\nC123;3;0.012345');
    expect(result.orderNumber).toBe('SO5');
    expect(result.items[0].rawLineTotal).toBe(0.037);
  });

  it('reads compact footer rows even when the part column is second', () => {
    const result = parseLcscOrderFile([
      'Description,Part Number,Quantity,Unit Price',
      'Resistor,C123,10,1', 'Total,10', 'Shipping,8', 'Discount,-3', 'Grand Total,15',
    ].join('\n'));
    expect(result).toMatchObject({ shippingFee: 8, discountAmount: 3, totalPaid: 15, warnings: [] });
    expect(result.items).toHaveLength(1);
  });

  it.each(['', 'junk', '编号,数量,单价\n总计,100,50', 'Part Number,Qty\nC123,0'])('rejects files without items (%s)', text => {
    expect(() => parseLcscOrderFile(text)).toThrow('No order items found');
  });
});

describe('parseJlcPcbFile', () => {
  it('parses board options, dates, defaults, and retains skipped row warnings', () => {
    const orders = parseJlcPcbFile([
      '订单号,下单时间,板子尺寸,层数,板厚,阻焊颜色,表面处理,数量,订单金额,版本',
      'BAD,2026-03-01,,,,,,2,10,',
      'PCB1,2026/03/01,50 × 40 mm,4层,1.2mm,Blue,沉金,3,¥10,A',
      'PCB2,2026年3月2日,50*40,,,,无铅喷锡,4,￥24,B',
      'PCB3,2026-03-03 18:19:00,50x40mm,,,,有铅喷锡,5,20,C',
      'BAD2,,100x100,,,,,,0,',
    ].join('\n'));
    expect(orders).toHaveLength(3);
    expect(orders[0]).toMatchObject({
      orderNumber: 'PCB1', orderDate: '2026-03-01', lengthMm: 50, widthMm: 40, layers: 4,
      thicknessMm: 1.2, solderMaskColor: 'Blue', surfaceFinish: 'ENIG', totalQty: 3,
      totalCost: 10, unitCost: 3.3333, revision: 'A',
    });
    expect(orders[1]).toMatchObject({
      orderDate: '2026-03-02', surfaceFinish: 'Lead-free HASL', layers: 2, thicknessMm: 1.6,
      solderMaskColor: 'Green', unitCost: 6,
    });
    expect(orders[2]).toMatchObject({ orderDate: '2026-03-03', surfaceFinish: 'HASL', unitCost: 4 });
    expect(orders.flatMap(order => order.warnings)).toHaveLength(2);
  });

  it('reads separate dimensions and default options from a workbook', () => {
    const result = parseJlcPcbFile(workbook([
      ['Order No', 'Date', 'Length (mm)', 'Width (mm)', 'PCS', 'Amount Paid'],
      ['J1', 46082, 45.5, 23, 10, 12.34],
    ]), 'boards.XLSX');
    expect(result).toEqual([{
      orderNumber: 'J1', orderDate: '2026-03-01', lengthMm: 45.5, widthMm: 23,
      layers: 2, thicknessMm: 1.6, solderMaskColor: 'Green', surfaceFinish: 'HASL',
      revision: null, totalQty: 10, totalCost: 12.34, unitCost: 1.234, warnings: [],
    }]);
  });

  it('rejects a file with no valid boards', () => {
    expect(() => parseJlcPcbFile('Size,Qty,Total\n50x40,,8\n,3,9')).toThrow('No PCB orders found');
  });
});
