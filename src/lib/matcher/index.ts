import type {
  MatcherBomLineInput,
  MatcherComponentRecord,
  PickListItem,
  PickListResult,
  ShortageLineItem,
  ShortageOptions,
} from '@/types/contracts';
import { COMPONENT_CATEGORIES, PASSIVE_CATEGORIES } from '@/types/domain';
import { matchBomLines } from './match';

export { matchBomLines };

interface Demand {
  component: MatcherComponentRecord | undefined;
  firstLine: MatcherBomLineInput;
  qtyPerBoard: number;
  designators: string[];
  lineIds: string[];
  isSubstitute: boolean;
}

function aggregateDemand(
  lines: MatcherBomLineInput[],
  inventory: MatcherComponentRecord[],
  boardQty: number,
): Demand[] {
  const matches = matchBomLines(lines, inventory, boardQty);
  const byId = new Map(inventory.map(component => [component.id, component]));
  const byComponent = new Map<string, Demand>();
  const demands: Demand[] = [];
  for (const [index, line] of lines.entries()) {
    const { recommendedComponentId, recommendedIsSubstitute } = matches[index];
    const component = recommendedComponentId === null ? undefined : byId.get(recommendedComponentId);
    let demand = component && byComponent.get(component.id);
    if (!demand) {
      demand = { component, firstLine: line, qtyPerBoard: 0, designators: [], lineIds: [], isSubstitute: false };
      if (component) byComponent.set(component.id, demand);
      demands.push(demand);
    }
    demand.qtyPerBoard += line.qtyPerBoard;
    demand.lineIds.push(line.id);
    demand.designators.push(...line.designators);
    demand.isSubstitute ||= recommendedIsSubstitute;
  }
  return demands;
}

export function calculateShortages(
  lines: MatcherBomLineInput[],
  inventory: MatcherComponentRecord[],
  options: ShortageOptions,
): ShortageLineItem[] {
  const { boardQty, passiveBufferRatio = 0, passiveMinOrderQty = 0, minOrderQtyStep = 1 } = options;
  const step = Math.max(1, minOrderQtyStep);
  const result: ShortageLineItem[] = [];
  for (const demand of aggregateDemand(lines, inventory, boardQty)) {
    const { component, firstLine, qtyPerBoard, designators, lineIds } = demand;
    const category = component?.category ?? firstLine.category;
    const passive = PASSIVE_CATEGORIES.includes(category);
    const requiredQty = qtyPerBoard * boardQty;
    const stockQty = component?.stockQty ?? 0;
    const target = passive ? Math.ceil(Number((requiredQty * (1 + passiveBufferRatio)).toFixed(6))) : requiredQty;
    const shortageQty = Math.max(0, target - stockQty);
    if (!shortageQty) continue;
    const orderQty = passive ? Math.ceil(Math.max(shortageQty, passiveMinOrderQty) / step) * step : shortageQty;
    result.push({
      componentId: component?.id ?? null,
      lcscPart: component ? component.lcscPart : firstLine.rawLcscPart,
      sku: component?.sku ?? null,
      comment: component?.name || firstLine.rawValue,
      designators,
      footprint: component?.footprint ?? firstLine.rawFootprint,
      category, requiredQty, stockQty, shortageQty, orderQty, lineIds,
      isUnmatched: !component,
    });
  }
  return result;
}

function csvCell(value: string, alwaysQuote = false): string {
  return alwaysQuote || /[,"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function serializeLcscShortageCsv(shortages: ShortageLineItem[]): string {
  const rows = ['Comment,Designator,Footprint,LCSC Part #,Quantity'];
  for (const item of shortages) {
    if (item.orderQty <= 0) continue;
    rows.push([
      csvCell(item.comment), csvCell(item.designators.join(','), true),
      csvCell(item.footprint ?? ''), csvCell(item.lcscPart ?? ''), item.orderQty,
    ].join(','));
  }
  return rows.join('\r\n') + '\r\n';
}

const natural = new Intl.Collator('en', { numeric: true });

function comparePickItems(a: PickListItem, b: PickListItem): number {
  if (a.storageLocation === null && b.storageLocation !== null) return 1;
  if (b.storageLocation === null && a.storageLocation !== null) return -1;
  return natural.compare(a.storageLocation ?? '', b.storageLocation ?? '')
    || COMPONENT_CATEGORIES.indexOf(a.category) - COMPONENT_CATEGORIES.indexOf(b.category)
    || natural.compare(a.sku ?? '', b.sku ?? '');
}

function roundCost(value: number): number {
  return Number(value.toFixed(4));
}

export function generateAssemblyPickList(
  lines: MatcherBomLineInput[],
  inventory: MatcherComponentRecord[],
  boardQty: number,
): PickListResult {
  const items: PickListItem[] = [];
  let perBoard = 0;
  for (const demand of aggregateDemand(lines, inventory, boardQty)) {
    const { component, firstLine, qtyPerBoard, designators, lineIds, isSubstitute } = demand;
    const stockQty = component?.stockQty ?? 0;
    const requiredQty = qtyPerBoard * boardQty;
    const unitCost = component?.avgUnitCost ?? 0;
    perBoard += qtyPerBoard * unitCost;
    items.push({
      componentId: component?.id ?? null,
      sku: component?.sku ?? null,
      name: component?.name || firstLine.rawValue,
      category: component?.category ?? firstLine.category,
      footprint: component?.footprint ?? firstLine.rawFootprint,
      storageLocation: component?.storageLocation ?? null,
      designators, qtyPerBoard, requiredQty, stockQty,
      shortageQty: Math.max(0, requiredQty - stockQty),
      isSubstitute, unitCost, lineCost: roundCost(requiredQty * unitCost), lineIds,
    });
  }
  return {
    boardQty,
    items: items.sort(comparePickItems),
    estimatedBomCostPerBoard: roundCost(perBoard),
    estimatedTotalBomCost: roundCost(perBoard * boardQty),
    unmatchedCount: items.filter(item => item.componentId === null).length,
    shortageCount: items.filter(item => item.shortageQty > 0).length,
  };
}
