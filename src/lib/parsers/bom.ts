import type { FileInput, ParsedBomResult } from '@/types/contracts';
import type { BomSourceFormat } from '@/types/domain';
import { expandDesignators, inferComponentCategory, normalizePassiveSpec } from './components';
import { type Columns, key, readTable } from './table';

const kicadReferences = ['Reference', 'References', 'Refs', 'Ref'];
const lcedaDesignators = ['Designator', 'Designators', '位号', '元件位号'];
const references = [...kicadReferences, ...lcedaDesignators, 'RefDes', 'Reference Designator'];
const supplierParts = [
  'LCSC Part', 'LCSC Part Number', 'LCSC', 'JLCPCB Part #', '立创编号', '商品编号',
  'Supplier Part', 'Supplier Part Number',
];
const values = ['Value', '值', '数值'];
const comments = ['Comment', '注释', '备注'];
const names = ['Name', '名称', '型号'];
const dnp = ['DNP', 'Do not populate', 'Do not fit', '不贴装'];

function detectFormat(columns: Columns): BomSourceFormat {
  if (columns.has(kicadReferences)) return 'KICAD';
  if (columns.has([...lcedaDesignators, ...supplierParts, 'Manufacturer Part', 'Supplier', ...comments])) {
    return 'LCEDA';
  }
  if (columns.has(['Datasheet', ...dnp])) return 'KICAD';
  return 'GENERIC';
}

export function parseBomFile(
  input: FileInput,
  fileName?: string,
  formatHint?: BomSourceFormat,
): ParsedBomResult {
  const table = readTable(input, fileName, columns => columns.has([...references, ...values, ...comments, ...names]));
  if (!table) return { format: formatHint ?? 'GENERIC', lines: [], warnings: ['No BOM header found'] };
  const { columns, records } = table;
  const format = formatHint ?? detectFormat(columns);
  const order = format === 'LCEDA' ? [...comments, ...values] : [...values, ...comments];
  const result: ParsedBomResult = { format, lines: [], warnings: [] };
  for (const { row, line } of records) {
    const designators = expandDesignators(columns.get(row, references) ?? '');
    const rawValue = columns.get(row, [...order, ...names]) ?? '';
    if (!designators.length && !rawValue) continue;
    const omitted = key(columns.get(row, dnp) ?? '');
    if (['1', 'true', 'yes', 'y', 'dnp', 'donotpopulate', 'x', '是'].includes(omitted)) {
      result.warnings.push(`Line ${line}: DNP item skipped`);
      continue;
    }

    const declared = columns.get(row, ['Quantity', 'Qty', '数量', '用量', '每板数量']);
    const count = declared ? Number(declared.normalize('NFKC').replace(/,/g, '')) : NaN;
    let qtyPerBoard = Number.isFinite(count) ? count : designators.length;
    if (designators.length && qtyPerBoard !== designators.length) {
      result.warnings.push(`Line ${line}: quantity ${qtyPerBoard} does not match designator count ${designators.length}`);
      qtyPerBoard = designators.length;
    }

    const rawFootprint = columns.get(row, ['Footprint', 'Package', '封装', '封装名称']);
    const rawDescription = columns.get(row, ['Description', '描述', '说明', '规格', '参数']);
    const category = inferComponentCategory([rawValue, rawFootprint, rawDescription].join(' '), designators);
    result.lines.push({
      lineNumber: line,
      designators,
      qtyPerBoard,
      rawValue,
      rawFootprint,
      rawLcscPart: columns.get(row, supplierParts, /^C\d{3,}$/i)?.toUpperCase() ?? null,
      rawDescription,
      manufacturer: columns.get(row, ['Manufacturer', 'Brand', '厂家', '制造商', '品牌', '厂牌']),
      mpn: columns.get(row, ['Manufacturer Part', 'Manufacturer Part Number', 'Manufacture Part Number', 'MPN', '厂家型号', '型号']),
      category,
      spec: normalizePassiveSpec([rawValue, rawDescription].join(' '), category, rawFootprint),
    });
  }
  return result;
}
