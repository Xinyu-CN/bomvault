/**
 * Lane B pure algorithm contracts.
 * FROZEN CONTRACT. Implementations live in:
 *   src/lib/parsers/index.ts
 *   src/lib/matcher/index.ts
 *   src/lib/analytics/index.ts
 *
 * Rules:
 * - Pure TypeScript. No Prisma, no Next.js, no filesystem or network access.
 * - Normalized primary value units: RES -> OHM, CAP -> PF, IND -> NH.
 *     0.1uF and 100nF -> 100000 PF; 22pF -> 22 PF; 4.7uH -> 4700 NH;
 *     4R7 (RES) -> 4.7 OHM; 1002 (RES) -> 10000 OHM; 10KΩ -> 10000 OHM.
 * - Money is CNY. Allocation is done in integer milli-yuan (0.001 CNY).
 * - Dates are ISO 8601 strings (YYYY-MM-DD or full ISO) in parsers output.
 *   Analytics treats year and month in UTC.
 */

import type {
  BomMatchStatus,
  BomSourceFormat,
  BuildStatus,
  ComponentCategory,
  NormalizedUnit,
  OrderChannel,
  ProjectTrialCostDto,
  ShareItem,
  MonthlySpendItem,
} from './domain';

// ===========================================================================
// Parsers
// ===========================================================================

export interface NormalizedPassiveParams {
  /** Resolved category: the hint when provided, otherwise inferred from units. */
  category: ComponentCategory | null;
  /** Normalized primary value in `unit`. Null when it cannot be determined. */
  primaryValue: number | null;
  unit: NormalizedUnit | null;
  /** Tolerance in percent, e.g. 1 for "1%" and "±1%". */
  tolerancePct: number | null;
  voltageRatingV: number | null;
  /** Upper case: X7R, X5R, C0G, NP0, Y5V, ... NP0 is reported as C0G. */
  dielectric: string | null;
  /** Normalized footprint such as 0402, 0603. */
  footprint: string | null;
}

export interface ParsedOrderItem {
  lcscPart: string | null;
  /** Manufacturer part number when present. */
  mpn: string | null;
  brand: string | null;
  name: string;
  description: string | null;
  footprint: string | null;
  category: ComponentCategory;
  quantity: number;
  rawUnitPrice: number;
  rawLineTotal: number;
  spec: NormalizedPassiveParams;
}

export interface ParsedLcscOrder {
  orderNumber: string | null;
  orderDate: string | null;
  shippingFee: number | null;
  discountAmount: number | null;
  totalPaid: number | null;
  items: ParsedOrderItem[];
  warnings: string[];
}

export interface ParsedBomLine {
  lineNumber: number;
  /** Expanded designators. */
  designators: string[];
  /** Declared quantity per board. Falls back to designators.length. */
  qtyPerBoard: number;
  /** Value or comment column. */
  rawValue: string;
  rawFootprint: string | null;
  rawLcscPart: string | null;
  rawDescription: string | null;
  manufacturer: string | null;
  mpn: string | null;
  category: ComponentCategory;
  spec: NormalizedPassiveParams;
}

export interface ParsedBomResult {
  format: BomSourceFormat;
  lines: ParsedBomLine[];
  warnings: string[];
}

export interface ParsedJlcPcbOrder {
  orderNumber: string | null;
  orderDate: string | null;
  revision: string | null;
  lengthMm: number;
  widthMm: number;
  layers: number;
  thicknessMm: number;
  solderMaskColor: string;
  surfaceFinish: string;
  totalQty: number;
  totalCost: number;
  unitCost: number;
  warnings: string[];
}

export interface GenerateInternalSkuParams {
  category: ComponentCategory;
  footprint?: string | null;
  /** All SKUs already in use. The result must not collide with them. */
  existingSkus: readonly string[];
  /** Defaults to "TB". Result format: `${prefix}-${CAT}-${FP}-${NNNN}`. */
  prefix?: string;
}

export type FileInput = Buffer | Uint8Array | string;

export interface ParsersContract {
  /** Parse resistor, capacitor, inductor spec text. Never throws. */
  normalizePassiveSpec(
    input: string,
    hintCategory?: ComponentCategory,
    hintFootprint?: string | null,
  ): NormalizedPassiveParams;
  /** "R0603" / "0603 (1608 Metric)" -> "0603". Null for empty input. */
  normalizeFootprint(raw: string | null | undefined): string | null;
  inferComponentCategory(text: string, designators?: string[]): ComponentCategory;
  /** "R1-R4, R7;R9" -> ["R1","R2","R3","R4","R7","R9"]. */
  expandDesignators(raw: string): string[];
  /**
   * Format: TB-{CAT}-{FP}-{4 digit sequence}. Footprint characters other than
   * A-Z, 0-9 are removed, missing footprint becomes "NA". The sequence is the
   * max existing sequence of the same prefix+category+footprint plus one.
   */
  generateInternalSku(params: GenerateInternalSkuParams): string;
  parseLcscOrderFile(input: FileInput, fileName?: string): ParsedLcscOrder;
  parseBomFile(input: FileInput, fileName?: string, formatHint?: BomSourceFormat): ParsedBomResult;
  parseJlcPcbFile(input: FileInput, fileName?: string): ParsedJlcPcbOrder[];
}

// ===========================================================================
// Matcher
// ===========================================================================

export interface MatcherComponentRecord {
  id: string;
  sku: string;
  lcscPart: string | null;
  name: string;
  brand: string | null;
  category: ComponentCategory;
  footprint: string | null;
  primaryValue: number | null;
  unit: NormalizedUnit | null;
  tolerancePct: number | null;
  voltageRatingV: number | null;
  dielectric: string | null;
  stockQty: number;
  avgUnitCost: number;
  storageLocation: string | null;
}

export interface MatcherBomLineInput {
  id: string;
  designators: string[];
  qtyPerBoard: number;
  rawValue: string;
  rawFootprint: string | null;
  rawLcscPart: string | null;
  category: ComponentCategory;
  /** User chosen component. When set it overrides automatic recommendation. */
  selectedComponentId?: string | null;
  /**
   * Required parameters. When absent the matcher derives them with
   * normalizePassiveSpec(rawValue, category, rawFootprint).
   */
  requiredSpec?: NormalizedPassiveParams | null;
}

export interface MatchCandidate {
  componentId: string;
  isSubstitute: boolean;
  stockQty: number;
  avgUnitCost: number;
  sufficient: boolean;
}

export interface BomLineMatchResult {
  lineId: string;
  /** qtyPerBoard * boardQty */
  requiredQty: number;
  /**
   * EXACT: exact match with stock >= requiredQty.
   * SIMILAR: exact match missing or short, and at least one substitute has stock >= requiredQty.
   * SHORTAGE: candidates exist (exact or substitute) but none has enough stock.
   * UNMATCHED: neither an exact match nor a substitute exists in inventory.
   */
  matchStatus: BomMatchStatus;
  /** Exact match id or null. */
  exactComponentId: string | null;
  /** EXACT -> exact id; SIMILAR -> first sufficient substitute; SHORTAGE -> exact id or best candidate. */
  recommendedComponentId: string | null;
  recommendedIsSubstitute: boolean;
  /** requiredQty - stock of recommended, never negative. For UNMATCHED equals requiredQty. */
  shortageQty: number;
  /**
   * Ordered. Tier 1 exact match first when present. Substitutes follow, with
   * sufficient stock first (lower avgUnitCost, then higher stock), then
   * insufficient stock (higher stock, then lower avgUnitCost).
   */
  candidates: MatchCandidate[];
  note: string | null;
}

export interface ShortageOptions {
  boardQty: number;
  /** Passive only. requiredQty is multiplied by (1 + ratio) and rounded up. Default 0. */
  passiveBufferRatio?: number;
  /** Passive only. Minimum order quantity when order is needed. Default 0. */
  passiveMinOrderQty?: number;
  /** Passive only. Order quantity is rounded up to a multiple of this step. Default 1. */
  minOrderQtyStep?: number;
}

export interface ShortageLineItem {
  /** Null for unmatched lines. */
  componentId: string | null;
  lcscPart: string | null;
  sku: string | null;
  /** Component name or raw BOM value. */
  comment: string;
  designators: string[];
  footprint: string | null;
  category: ComponentCategory;
  /** Aggregated demand across all lines pointing at the same component. */
  requiredQty: number;
  stockQty: number;
  shortageQty: number;
  /** Quantity to purchase after buffer, MOQ and step. 0 when no shortage. */
  orderQty: number;
  lineIds: string[];
  isUnmatched: boolean;
}

export interface PickListItem {
  componentId: string | null;
  sku: string | null;
  name: string;
  category: ComponentCategory;
  footprint: string | null;
  storageLocation: string | null;
  designators: string[];
  qtyPerBoard: number;
  requiredQty: number;
  stockQty: number;
  shortageQty: number;
  isSubstitute: boolean;
  unitCost: number;
  lineCost: number;
  lineIds: string[];
}

export interface PickListResult {
  boardQty: number;
  /** Sorted by storageLocation (natural order, null last), category, sku. */
  items: PickListItem[];
  estimatedBomCostPerBoard: number;
  estimatedTotalBomCost: number;
  unmatchedCount: number;
  shortageCount: number;
}

export interface MatcherContract {
  matchBomLines(
    lines: MatcherBomLineInput[],
    inventory: MatcherComponentRecord[],
    boardQty?: number,
  ): BomLineMatchResult[];
  calculateShortages(
    lines: MatcherBomLineInput[],
    inventory: MatcherComponentRecord[],
    options: ShortageOptions,
  ): ShortageLineItem[];
  /** RFC 4180. Headers: Comment,Designator,Footprint,LCSC Part #,Quantity. Rows use orderQty > 0 only. */
  serializeLcscShortageCsv(shortages: ShortageLineItem[]): string;
  generateAssemblyPickList(
    lines: MatcherBomLineInput[],
    inventory: MatcherComponentRecord[],
    boardQty: number,
  ): PickListResult;
}

// ===========================================================================
// Analytics
// ===========================================================================

export interface OrderAllocationItemInput {
  quantity: number;
  rawUnitPrice: number;
  /** Optional explicit line total. Defaults to quantity * rawUnitPrice rounded to milli-yuan. */
  rawLineTotal?: number;
}

export interface OrderAllocationInput {
  items: OrderAllocationItemInput[];
  shippingFee: number;
  discountAmount: number;
  /**
   * Actual amount paid. When provided it overrides shippingFee - discountAmount:
   * adjustment = totalPaid - subtotal. Must be >= 0.
   */
  totalPaid?: number;
}

export interface OrderAllocationItemResult {
  rawLineTotal: number;
  allocatedLineTotal: number;
  /** Integer milli-yuan. The sum over items equals totalPaidMilli exactly. */
  allocatedLineTotalMilli: number;
  /** Number(allocatedLineTotal / quantity).toFixed(6). */
  allocatedUnitCost: number;
}

export interface OrderAllocationResult {
  subtotal: number;
  totalPaid: number;
  totalPaidMilli: number;
  items: OrderAllocationItemResult[];
}

export interface MovingAverageInput {
  currentQty: number;
  currentAvgCost: number;
  inQty: number;
  inUnitCost: number;
}

export interface MovingAverageResult {
  newQty: number;
  /** Rounded to 6 decimals. */
  newAvgCost: number;
}

export interface BuildCostItemInput {
  actualQty: number;
  salvagedQty: number;
  unitCost: number;
}

export interface BuildCostInput {
  status: Exclude<BuildStatus, 'IN_PROGRESS'>;
  boardQty: number;
  pcbUnitCost: number;
  items: BuildCostItemInput[];
}

export interface BuildCostResult {
  /** Sum of actualQty * unitCost. */
  grossBomCost: number;
  /** Sum of salvagedQty * unitCost. Zero unless status is COMPLETED_SCRAPPED. */
  salvagedValue: number;
  /** grossBomCost - salvagedValue. */
  netBomCost: number;
  pcbCost: number;
  totalCost: number;
  /** netBomCost / boardQty, 6 decimals. */
  bomCostPerBoard: number;
  pcbCostPerBoard: number;
  /** netBomCost + pcbCost when scrapped, otherwise 0. */
  scrapLossCost: number;
}

export interface TrialPcbBatchInput {
  id: string;
  revision: string;
  totalCost: number;
  unitCost: number;
  unassembledScrappedQty: number;
}

export interface TrialBuildInput {
  pcbBatchId: string;
  status: BuildStatus;
  boardQty: number;
  /** Net BOM cost per board locked at settlement. */
  settledBomCostPerBoard: number | null;
  settledPcbCostPerBoard: number | null;
}

export interface ProjectTrialCostInput {
  projectId: string;
  projectName: string;
  pcbBatches: TrialPcbBatchInput[];
  builds: TrialBuildInput[];
}

/**
 * totalProjectCost = sum(pcb totalCost) + sum(boardQty * settledBomCostPerBoard) over settled builds.
 * scrapBuildCost = sum over COMPLETED_SCRAPPED builds of boardQty * (bom + pcb per board).
 * unassembledScrapPcbCost = sum(unassembledScrappedQty * unitCost).
 * trialCostTotal = scrapBuildCost + unassembledScrapPcbCost.
 * PCB cost is never counted twice. IN_PROGRESS builds are ignored.
 */
export type ProjectTrialCostResult = ProjectTrialCostDto;

export interface AnnualOrderInput {
  channel: OrderChannel;
  orderDate: string | Date;
  totalPaid: number;
  items: Array<{ category: ComponentCategory; allocatedLineTotal: number }>;
}

export interface AnnualPcbInput {
  orderDate: string | Date;
  totalCost: number;
  unitCost: number;
  unassembledScrappedQty: number;
}

export interface AnnualBuildInput {
  status: BuildStatus;
  settledAt: string | Date | null;
  settledTotalCost: number | null;
}

export interface AnnualAnalyticsInput {
  year: number;
  orders: AnnualOrderInput[];
  pcbBatches: AnnualPcbInput[];
  builds: AnnualBuildInput[];
  projectTrialCosts: ProjectTrialCostResult[];
  /** Default 5. */
  topN?: number;
}

export interface AnnualAnalyticsResult {
  year: number;
  /** componentSpend + pcbSpend */
  totalSpend: number;
  /** Sum of totalPaid of orders in year. */
  componentSpend: number;
  /** Sum of PCB batch totalCost with orderDate in year. */
  pcbSpend: number;
  /**
   * Scrapped builds settled in year (settledTotalCost) plus
   * unassembledScrappedQty * unitCost of PCB batches ordered in year.
   */
  scrapLossTotal: number;
  /** Component orders by channel. ratio = amount / componentSpend. */
  byChannel: ShareItem[];
  /** Component spend by category from allocated line totals. */
  byCategory: ShareItem[];
  /** Always 12 entries, month 1..12. */
  monthlySpend: MonthlySpendItem[];
  /** Sorted by trialCostTotal desc, trialCostTotal > 0 only. */
  topTrialCostProjects: ProjectTrialCostResult[];
}

export interface AnalyticsContract {
  allocateOrderCosts(input: OrderAllocationInput): OrderAllocationResult;
  calculateWeightedMovingAverage(input: MovingAverageInput): MovingAverageResult;
  calculateBuildCost(input: BuildCostInput): BuildCostResult;
  calculateProjectTrialCost(input: ProjectTrialCostInput): ProjectTrialCostResult;
  aggregateAnnualAnalytics(input: AnnualAnalyticsInput): AnnualAnalyticsResult;
}
