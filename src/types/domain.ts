/**
 * Shared domain types: DTOs, query filters and API envelopes.
 * FROZEN CONTRACT. Used by both the backend and the frontend.
 * All dates are ISO 8601 strings. All money values are CNY.
 */

export const ORDER_CHANNELS = ['LCSC', 'TAOBAO', 'OTHER'] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export const COMPONENT_CATEGORIES = ['RES', 'CAP', 'IND', 'DIODE', 'IC', 'CONN', 'MECH', 'OTHER'] as const;
export type ComponentCategory = (typeof COMPONENT_CATEGORIES)[number];

export const INVENTORY_TX_TYPES = [
  'PURCHASE_IN',
  'BUILD_CONSUME',
  'BUILD_SCRAP',
  'SALVAGE_RETURN',
  'MANUAL_ADJUST',
] as const;
export type InventoryTxType = (typeof INVENTORY_TX_TYPES)[number];

export const BOM_MATCH_STATUSES = ['EXACT', 'SIMILAR', 'SHORTAGE', 'UNMATCHED'] as const;
export type BomMatchStatus = (typeof BOM_MATCH_STATUSES)[number];

export const BUILD_STATUSES = ['IN_PROGRESS', 'COMPLETED_SUCCESS', 'COMPLETED_SCRAPPED'] as const;
export type BuildStatus = (typeof BUILD_STATUSES)[number];

/** Normalized primary value unit. RES -> OHM, CAP -> PF, IND -> NH. */
export type NormalizedUnit = 'OHM' | 'PF' | 'NH';

export type BomSourceFormat = 'LCEDA' | 'KICAD' | 'GENERIC';

export const PASSIVE_CATEGORIES: readonly ComponentCategory[] = ['RES', 'CAP', 'IND'];

// ---------------------------------------------------------------------------
// API envelope
// ---------------------------------------------------------------------------

export interface ApiSuccessResponse<T> {
  ok: true;
  data: T;
}

export interface ApiErrorBody {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiErrorResponse {
  ok: false;
  error: ApiErrorBody;
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;

export interface Paginated<T> {
  items: T[];
  total: number;
}

// ---------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------

export interface ComponentDto {
  id: string;
  sku: string;
  lcscPart: string | null;
  name: string;
  brand: string | null;
  category: ComponentCategory;
  footprint: string | null;
  specText: string | null;
  primaryValue: number | null;
  unit: NormalizedUnit | null;
  tolerancePct: number | null;
  voltageRatingV: number | null;
  dielectric: string | null;
  stockQty: number;
  avgUnitCost: number;
  storageLocation: string | null;
  minStockAlert: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ComponentListQuery {
  category?: ComponentCategory;
  footprint?: string;
  storageLocation?: string;
  search?: string;
  lowStockOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface UpdateComponentRequest {
  name?: string;
  brand?: string | null;
  footprint?: string | null;
  tolerancePct?: number | null;
  voltageRatingV?: number | null;
  dielectric?: string | null;
  storageLocation?: string | null;
  minStockAlert?: number;
  notes?: string | null;
}

export interface AdjustStockRequest {
  /** Target absolute stock quantity after the stocktake. */
  newQty: number;
  notes?: string;
}

export interface InventoryTransactionDto {
  id: string;
  componentId: string;
  type: InventoryTxType;
  quantityDelta: number;
  unitCostSnapshot: number;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  createdAt: string;
}

export interface AdjustStockResult {
  component: ComponentDto;
  transaction: InventoryTransactionDto | null;
}

export interface LowStockItem {
  component: ComponentDto;
  /** minStockAlert - stockQty, always positive. */
  deficit: number;
  /** Suggested purchase quantity to reach the alert threshold. */
  suggestedOrderQty: number;
}

// ---------------------------------------------------------------------------
// Purchase orders
// ---------------------------------------------------------------------------

export interface PurchaseOrderItemInput {
  /** Existing component SKU or LCSC part number. Optional for new Taobao items. */
  sku?: string;
  lcscPart?: string;
  name: string;
  brand?: string;
  category?: ComponentCategory;
  footprint?: string;
  /** Free text spec, e.g. "10k 1% 0603". Used to derive normalized parameters. */
  specText?: string;
  quantity: number;
  unitPrice: number;
  storageLocation?: string;
}

export interface CreateOrderRequest {
  channel: OrderChannel;
  orderNumber: string;
  orderDate: string;
  shippingFee?: number;
  discountAmount?: number;
  /** Actual amount paid. When omitted: subtotal + shippingFee - discountAmount. */
  totalPaid?: number;
  notes?: string;
  items: PurchaseOrderItemInput[];
}

export interface ImportJlcOrderRequest {
  /** Raw file text for CSV or base64 for XLSX. */
  content: string;
  encoding?: 'text' | 'base64';
  fileName?: string;
  /** Override or supply values missing from the file. */
  orderNumber?: string;
  orderDate?: string;
  shippingFee?: number;
  discountAmount?: number;
  totalPaid?: number;
}

export interface PurchaseOrderItemDto {
  id: string;
  componentId: string;
  sku: string;
  name: string;
  quantity: number;
  rawUnitPrice: number;
  rawLineTotal: number;
  allocatedLineTotal: number;
  allocatedUnitCost: number;
}

export interface PurchaseOrderDto {
  id: string;
  channel: OrderChannel;
  orderNumber: string;
  orderDate: string;
  shippingFee: number;
  discountAmount: number;
  subtotal: number;
  totalPaid: number;
  notes: string | null;
  createdAt: string;
  items: PurchaseOrderItemDto[];
}

export interface OrderListQuery {
  channel?: OrderChannel;
  year?: number;
  page?: number;
  pageSize?: number;
}

export interface ImportOrderResult {
  order: PurchaseOrderDto;
  warnings: string[];
}

// ---------------------------------------------------------------------------
// Projects and PCB batches
// ---------------------------------------------------------------------------

export interface ProjectDto {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  pcbBatchCount: number;
  bomCount: number;
  buildCount: number;
}

export interface CreateProjectRequest {
  name: string;
  description?: string;
}

export interface PcbBatchDto {
  id: string;
  projectId: string;
  projectName: string;
  revision: string;
  sourceChannel: string;
  orderNumber: string | null;
  orderDate: string;
  lengthMm: number;
  widthMm: number;
  layers: number;
  thicknessMm: number;
  solderMaskColor: string;
  surfaceFinish: string;
  totalQty: number;
  totalCost: number;
  unitCost: number;
  storageLocation: string | null;
  unassembledQty: number;
  assembledSuccessQty: number;
  assembledScrappedQty: number;
  unassembledScrappedQty: number;
  notes: string | null;
}

export interface CreatePcbBatchRequest {
  projectId: string;
  revision: string;
  sourceChannel?: string;
  orderNumber?: string;
  orderDate?: string;
  lengthMm: number;
  widthMm: number;
  layers?: number;
  thicknessMm?: number;
  solderMaskColor?: string;
  surfaceFinish?: string;
  totalQty: number;
  /** Total cost including shipping. */
  totalCost: number;
  storageLocation?: string;
  notes?: string;
}

export interface ImportJlcPcbRequest {
  projectId: string;
  /** Revision label applied to every imported batch when the file has none. */
  revision?: string;
  content: string;
  encoding?: 'text' | 'base64';
  fileName?: string;
  storageLocation?: string;
}

export interface UpdatePcbBatchRequest {
  revision?: string;
  storageLocation?: string | null;
  notes?: string | null;
  /** Number of unassembled boards to scrap directly. Positive integer. */
  scrapUnassembledQty?: number;
}

export interface PcbListQuery {
  projectId?: string;
  hasUnassembled?: boolean;
}

// ---------------------------------------------------------------------------
// BOM
// ---------------------------------------------------------------------------

export interface BomLineItemDto {
  id: string;
  lineNumber: number;
  designators: string[];
  qtyPerBoard: number;
  rawValue: string;
  rawFootprint: string | null;
  rawLcscPart: string | null;
  rawDescription: string | null;
  category: ComponentCategory;
  matchStatus: BomMatchStatus;
  selectedComponentId: string | null;
  isSubstitute: boolean;
  matchNote: string | null;
}

export interface BomUploadDto {
  id: string;
  projectId: string;
  projectName: string;
  name: string;
  revision: string | null;
  sourceFormat: BomSourceFormat;
  fileName: string | null;
  createdAt: string;
  lineCount: number;
  items?: BomLineItemDto[];
}

export interface UploadBomLineInput {
  designators: string[];
  qtyPerBoard?: number;
  rawValue: string;
  rawFootprint?: string;
  rawLcscPart?: string;
  rawDescription?: string;
  category?: ComponentCategory;
}

export interface UploadBomRequest {
  projectId: string;
  name: string;
  revision?: string;
  /** Provide either file content or structured lines. */
  content?: string;
  encoding?: 'text' | 'base64';
  fileName?: string;
  formatHint?: BomSourceFormat;
  lines?: UploadBomLineInput[];
}

export interface UploadBomResult {
  bom: BomUploadDto;
  warnings: string[];
}

export interface MatchRequest {
  boardQty?: number;
}

export interface MatchCandidateDto {
  componentId: string;
  sku: string;
  lcscPart: string | null;
  name: string;
  brand: string | null;
  isSubstitute: boolean;
  stockQty: number;
  avgUnitCost: number;
  storageLocation: string | null;
  sufficient: boolean;
}

export interface BomLineMatchDto {
  lineId: string;
  lineNumber: number;
  requiredQty: number;
  matchStatus: BomMatchStatus;
  recommendedComponentId: string | null;
  recommendedIsSubstitute: boolean;
  shortageQty: number;
  note: string | null;
  candidates: MatchCandidateDto[];
}

export interface MatchBomResult {
  bomId: string;
  boardQty: number;
  lines: BomLineMatchDto[];
  summary: Record<BomMatchStatus, number>;
}

export interface UpdateSelectionsRequest {
  selections: Array<{
    lineId: string;
    /** null clears the selection. */
    componentId: string | null;
  }>;
}

export type BomExportType = 'shortage-csv' | 'pick-list';

export interface BomExportQuery {
  type: BomExportType;
  boardQty?: number;
  passiveBufferRatio?: number;
  passiveMinOrderQty?: number;
  minOrderQtyStep?: number;
}

// ---------------------------------------------------------------------------
// Builds
// ---------------------------------------------------------------------------

export interface BuildConsumptionItemDto {
  id: string;
  componentId: string;
  sku: string;
  name: string;
  footprint?: string | null;
  storageLocation: string | null;
  designators: string | null;
  plannedQty: number;
  actualQty: number;
  isPicked: boolean;
  isSoldered: boolean;
  salvagedQty: number;
  unitCostSnapshot: number;
  currentStockQty: number;
}

export interface BuildRecordDto {
  id: string;
  projectId: string;
  projectName: string;
  pcbBatchId: string;
  pcbRevision: string;
  bomUploadId: string;
  boardQty: number;
  status: BuildStatus;
  firmwareVersion: string | null;
  testNotes: string | null;
  scrapReason: string | null;
  settledBomCostPerBoard: number | null;
  settledPcbCostPerBoard: number | null;
  settledTotalCost: number | null;
  settledAt: string | null;
  createdAt: string;
  items?: BuildConsumptionItemDto[];
}

export interface CreateBuildRequest {
  projectId: string;
  pcbBatchId: string;
  bomUploadId: string;
  boardQty: number;
  firmwareVersion?: string;
}

export interface UpdateBuildItemsRequest {
  items: Array<{
    itemId: string;
    actualQty?: number;
    isPicked?: boolean;
    isSoldered?: boolean;
    salvagedQty?: number;
  }>;
  firmwareVersion?: string | null;
  testNotes?: string | null;
}

export interface SettleBuildRequest {
  outcome: 'COMPLETED_SUCCESS' | 'COMPLETED_SCRAPPED';
  scrapReason?: string;
  testNotes?: string;
  firmwareVersion?: string;
  /** Only valid for COMPLETED_SCRAPPED. Overrides salvagedQty stored on items. */
  salvageItems?: Array<{ itemId: string; salvagedQty: number }>;
}

export interface BuildListQuery {
  projectId?: string;
  status?: BuildStatus;
}

// ---------------------------------------------------------------------------
// Analytics and backup
// ---------------------------------------------------------------------------

export interface AnnualAnalyticsQuery {
  year: number;
}

export interface ShareItem {
  key: string;
  amount: number;
  ratio: number;
}

export interface MonthlySpendItem {
  month: number;
  componentSpend: number;
  pcbSpend: number;
  total: number;
}

export interface ProjectTrialCostDto {
  projectId: string;
  projectName: string;
  totalProjectCost: number;
  trialCostTotal: number;
  scrapBuildCost: number;
  unassembledScrapPcbCost: number;
  byRevision: Array<{
    revision: string;
    pcbCost: number;
    bomCost: number;
    trialCost: number;
  }>;
}

export interface AnnualAnalyticsDto {
  year: number;
  totalSpend: number;
  componentSpend: number;
  pcbSpend: number;
  scrapLossTotal: number;
  byChannel: ShareItem[];
  byCategory: ShareItem[];
  monthlySpend: MonthlySpendItem[];
  topTrialCostProjects: ProjectTrialCostDto[];
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
}

export interface RestoreBackupResult {
  restored: Record<string, number>;
}
