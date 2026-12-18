import type { FileInput, ParsedJlcPcbOrder, ParsedLcscOrder } from '@/types/contracts';
import { inferComponentCategory, normalizeFootprint, normalizePassiveSpec } from './components';
import { isoDate, key, numeric, readTable, roundPrice, type Row } from './table';

const orderNumbers = ['订单号', '订单编号', 'Order No', 'Order Number', 'Order #'];
const orderDates = ['下单时间', '订单日期', '下单日期', '订单时间', 'Date', 'Order Date'];
const quantities = ['数量', '订购数量', '购买数量', 'Quantity', 'Order Qty', 'Qty', 'PCS'];
const partNumbers = ['商品编号', '立创编号', 'LCSC Part #', 'LCSC Part Number', 'Part Number', '编号'];
const unitPrices = ['单价', '含税单价', 'Unit Price', 'Price'];
const totals = ['金额', '小计', 'Total', 'Amount', 'Ext.Price', 'Line Total', '含税金额'];

const labels = {
  orderNumber: orderNumbers,
  orderDate: orderDates,
  shippingFee: ['运费', '配送费', 'Shipping', 'Shipping Fee', 'Shipping Cost'],
  discountAmount: ['优惠', '满减', '优惠金额', '优惠券', 'Discount', 'Coupon', 'Discount Amount'],
  totalPaid: ['实付', '应付', '实付金额', '应付金额', 'Total Paid', 'Grand Total', 'Amount Paid'],
  summary: ['合计', '总计', '总金额', 'Total', 'Subtotal'],
};

type MetadataField = keyof typeof labels;
const fields = new Map<string, MetadataField>();
for (const field of Object.keys(labels) as MetadataField[]) {
  for (const alias of labels[field]) fields.set(key(alias), field);
}

function fieldOf(text: string): MetadataField | undefined {
  return fields.get(key(text.split(/[:：]/, 1)[0]));
}

function readMetadata(row: Row, order: ParsedLcscOrder): boolean {
  let recognized = false;
  for (const [index, cell] of row.entries()) {
    if (!cell) continue;
    const field = fieldOf(cell);
    if (!field) continue;
    recognized = true;
    if (field === 'summary') continue;
    const inline = cell.match(/[:：]\s*(.+)/)?.[1].trim();
    const value = inline || row.slice(index + 1).find(Boolean);
    if (!value || fieldOf(value)) continue;
    if (field === 'orderNumber') order.orderNumber = value;
    else if (field === 'orderDate') order.orderDate = isoDate(value);
    else {
      const amount = numeric(value);
      if (amount !== null) order[field] = field === 'discountAmount' ? Math.abs(amount) : amount;
    }
  }
  return recognized;
}

export function parseLcscOrderFile(input: FileInput, fileName?: string): ParsedLcscOrder {
  const table = readTable(input, fileName, columns => columns.has(partNumbers) && columns.has(quantities));
  if (!table) throw new Error('No order items found');
  const { metadata, columns, records } = table;
  const order: ParsedLcscOrder = {
    orderNumber: null, orderDate: null, shippingFee: null, discountAmount: null,
    totalPaid: null, items: [], warnings: [],
  };
  for (const row of metadata) readMetadata(row, order);

  for (const { row, line } of records) {
    const part = columns.get(row, partNumbers);
    if ((!part || !/^C\d+$/i.test(part)) && readMetadata(row, order)) continue;
    const quantity = numeric(columns.get(row, quantities));
    if (quantity === null || !Number.isInteger(quantity) || quantity <= 0) {
      order.warnings.push(`Line ${line}: invalid quantity, item skipped`);
      continue;
    }
    const mpn = columns.get(row, ['商品型号', '型号', '厂家型号', 'Manufacture Part Number', 'Manufacturer Part Number', 'MPN']);
    const name = columns.get(row, ['商品名称', '名称', 'Name', 'Product Name']);
    const description = columns.get(row, ['描述', 'Description', '参数', '规格', 'Comment', '商品名称']);
    if (!part && !mpn && !name && !description) {
      order.warnings.push(`Line ${line}: missing item details, item skipped`);
      continue;
    }
    const lcscPart = part?.toUpperCase() ?? null;
    const itemName = name ?? description ?? mpn ?? lcscPart ?? '';
    const unit = numeric(columns.get(row, unitPrices));
    const total = numeric(columns.get(row, totals));
    if (unit === null && total === null) order.warnings.push(`Line ${line}: missing price`);
    const rawUnitPrice = unit ?? (total ?? 0) / quantity;
    const rawLineTotal = total ?? roundPrice(quantity * rawUnitPrice);
    const footprint = normalizeFootprint(columns.get(row, ['封装', 'Package', 'Footprint']));
    const category = inferComponentCategory([description, mpn, name].join(' '));
    const specText = description === itemName ? itemName : [description, itemName].join(' ');
    order.orderNumber ??= columns.get(row, orderNumbers);
    order.orderDate ??= isoDate(columns.get(row, orderDates));
    order.items.push({
      lcscPart, mpn, name: itemName, description, category, footprint, quantity, rawUnitPrice, rawLineTotal,
      brand: columns.get(row, ['品牌', '厂牌', 'Manufacturer', 'Brand']),
      spec: normalizePassiveSpec(specText, category, footprint),
    });
  }
  if (!order.items.length) throw new Error('No order items found');
  return order;
}

const sizes = ['尺寸', '板子尺寸', 'PCB尺寸', 'Size', 'Dimensions', 'Board Size'];
const lengths = ['长', '长度', '板长', 'Length', 'Length mm', 'Board Length'];
const widths = ['宽', '宽度', '板宽', 'Width', 'Width mm', 'Board Width'];

function surfaceFinish(raw: string | null): string {
  if (!raw) return 'HASL';
  if (/无铅喷锡|lead[- ]?free\s*hasl/i.test(raw)) return 'Lead-free HASL';
  if (/沉金|ENIG/i.test(raw)) return 'ENIG';
  if (/喷锡|HASL/i.test(raw)) return 'HASL';
  return raw;
}

export function parseJlcPcbFile(input: FileInput, fileName?: string): ParsedJlcPcbOrder[] {
  const table = readTable(input, fileName, columns =>
    columns.has(quantities) && (columns.has(sizes) || (columns.has(lengths) && columns.has(widths))));
  if (!table) throw new Error('No PCB orders found');
  const { columns, records } = table;
  const orders: ParsedJlcPcbOrder[] = [];
  // The contract stores warnings on orders. Attach skipped rows to the next
  // valid order, and trailing skips to the final order.
  const pending: string[] = [];
  for (const { row, line } of records) {
    const size = columns.get(row, sizes)?.normalize('NFKC')
      .match(/(\d+(?:\.\d+)?)\s*(?:mm)?\s*[x*×]\s*(\d+(?:\.\d+)?)/i);
    const lengthMm = size ? Number(size[1]) : numeric(columns.get(row, lengths));
    const widthMm = size ? Number(size[2]) : numeric(columns.get(row, widths));
    const totalQty = numeric(columns.get(row, quantities));
    if (!lengthMm || lengthMm <= 0 || !widthMm || widthMm <= 0 || !totalQty ||
      totalQty <= 0 || !Number.isInteger(totalQty)) {
      pending.push(`Line ${line}: invalid size or quantity, order skipped`);
      continue;
    }
    const totalCost = numeric(columns.get(row, ['实付', '金额', '总价', 'Total', 'Amount Paid', '订单金额', 'Total Cost']));
    if (totalCost === null) pending.push(`Line ${line}: missing total cost`);
    orders.push({
      orderNumber: columns.get(row, orderNumbers),
      orderDate: isoDate(columns.get(row, orderDates)),
      revision: columns.get(row, ['版本', '版号', 'PCB版本', 'Revision', 'Rev', 'Version']),
      lengthMm, widthMm,
      layers: numeric(columns.get(row, ['层数', 'Layers', 'Layer Count', '4层'])) ?? 2,
      thicknessMm: numeric(columns.get(row, ['板厚', 'Thickness', 'Board Thickness'])) ?? 1.6,
      solderMaskColor: columns.get(row, ['阻焊颜色', 'Solder Mask', 'Color', 'Solder Mask Color']) ?? 'Green',
      surfaceFinish: surfaceFinish(columns.get(row, ['表面处理', 'Surface Finish', 'Finish'])),
      totalQty,
      totalCost: totalCost ?? 0,
      unitCost: roundPrice((totalCost ?? 0) / totalQty),
      warnings: pending.splice(0),
    });
  }
  if (!orders.length) throw new Error('No PCB orders found');
  orders[orders.length - 1].warnings.push(...pending);
  return orders;
}
