import type {
  BomMatchStatus,
  BuildStatus,
  ComponentCategory,
  ComponentDto,
  InventoryTxType,
  OrderChannel,
} from '@/types/domain';

export type RadixColor =
  | 'gray'
  | 'blue'
  | 'green'
  | 'amber'
  | 'red'
  | 'purple'
  | 'cyan'
  | 'orange';

export const CATEGORY_LABELS: Record<ComponentCategory, string> = {
  RES: '电阻',
  CAP: '电容',
  IND: '电感',
  DIODE: '二极管',
  IC: '芯片',
  CONN: '接插件',
  MECH: '结构件',
  OTHER: '其他',
};

export const CHANNEL_LABELS: Record<OrderChannel, string> = {
  LCSC: '立创商城',
  TAOBAO: '淘宝',
  OTHER: '其他',
};

export const CHANNEL_COLORS: Record<OrderChannel, RadixColor> = {
  LCSC: 'blue',
  TAOBAO: 'orange',
  OTHER: 'gray',
};

export const MATCH_STATUS_META: Record<BomMatchStatus, { label: string; color: RadixColor }> = {
  EXACT: { label: '精确命中', color: 'green' },
  SIMILAR: { label: '相似替代', color: 'blue' },
  SHORTAGE: { label: '库存不足', color: 'amber' },
  UNMATCHED: { label: '缺料', color: 'red' },
};

export const BUILD_STATUS_META: Record<BuildStatus, { label: string; color: RadixColor }> = {
  IN_PROGRESS: { label: '进行中', color: 'blue' },
  COMPLETED_SUCCESS: { label: '已完成(成品)', color: 'green' },
  COMPLETED_SCRAPPED: { label: '已报废', color: 'red' },
};

export const TX_TYPE_META: Record<InventoryTxType, { label: string; color: RadixColor }> = {
  PURCHASE_IN: { label: '采购入库', color: 'green' },
  BUILD_CONSUME: { label: '焊接消耗', color: 'blue' },
  BUILD_SCRAP: { label: '焊接报废', color: 'red' },
  SALVAGE_RETURN: { label: '拆件回收', color: 'cyan' },
  MANUAL_ADJUST: { label: '盘点调整', color: 'amber' },
};

export function solderMaskBadgeColor(color: string): RadixColor {
  const c = color.trim().toLowerCase();
  if (c.includes('green') || c.includes('绿')) return 'green';
  if (c.includes('blue') || c.includes('蓝')) return 'blue';
  if (c.includes('red') || c.includes('红')) return 'red';
  if (c.includes('yellow') || c.includes('黄')) return 'amber';
  if (c.includes('purple') || c.includes('紫')) return 'purple';
  return 'gray';
}

export function formatMoney(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return `¥${value.toFixed(decimals)}`;
}

export function formatUnitCost(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  return `¥${value.toFixed(4)}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '-';
  return iso.slice(0, 10);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatPrimaryValue(value: number | null, unit: ComponentDto['unit']): string | null {
  if (value === null || unit === null) return null;
  if (unit === 'OHM') {
    if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(3))}MΩ`;
    if (value >= 1_000) return `${Number((value / 1_000).toFixed(3))}kΩ`;
    return `${Number(value.toFixed(3))}Ω`;
  }
  if (unit === 'PF') {
    if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(3))}uF`;
    if (value >= 1_000) return `${Number((value / 1_000).toFixed(3))}nF`;
    return `${Number(value.toFixed(3))}pF`;
  }
  if (unit === 'NH') {
    if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(3))}mH`;
    if (value >= 1_000) return `${Number((value / 1_000).toFixed(3))}uH`;
    return `${Number(value.toFixed(3))}nH`;
  }
  return `${value}`;
}

export function formatComponentSpecSummary(c: Pick<
  ComponentDto,
  'primaryValue' | 'unit' | 'tolerancePct' | 'voltageRatingV' | 'dielectric' | 'specText'
>): string {
  const parts: string[] = [];
  const val = formatPrimaryValue(c.primaryValue, c.unit);
  if (val) parts.push(val);
  if (c.tolerancePct !== null) parts.push(`±${c.tolerancePct}%`);
  if (c.voltageRatingV !== null) parts.push(`${c.voltageRatingV}V`);
  if (c.dielectric) parts.push(c.dielectric);
  if (parts.length > 0) return parts.join(' / ');
  return c.specText ?? '-';
}

export function generatePreviewSku(params: {
  prefix?: string;
  category: ComponentCategory;
  footprint?: string;
  existingSkus: readonly string[];
}): string {
  const rawPrefix = (params.prefix ?? 'TB').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TB';
  const fp = (params.footprint ?? '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'NA';
  const head = `${rawPrefix}-${params.category}-${fp}-`;
  let maxSeq = 0;
  for (const sku of params.existingSkus) {
    if (!sku.toUpperCase().startsWith(head)) continue;
    const tail = sku.slice(head.length);
    if (/^\d+$/.test(tail)) {
      const n = Number.parseInt(tail, 10);
      if (n > maxSeq) maxSeq = n;
    }
  }
  return `${head}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function naturalCompare(a: string | null | undefined, b: string | null | undefined): number {
  const left = a?.trim() || '';
  const right = b?.trim() || '';
  if (!left && !right) return 0;
  if (!left) return 1;
  if (!right) return -1;
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

export function csvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}
