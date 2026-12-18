import type { BomLineItem, Component } from '@prisma/client';
import {
  calculateShortages,
  generateAssemblyPickList,
  matchBomLines,
  serializeLcscShortageCsv,
} from '@/lib/matcher';
import { inferComponentCategory, normalizePassiveSpec, parseBomFile } from '@/lib/parsers';
import type {
  BomLineMatchResult,
  MatcherBomLineInput,
  PickListResult,
} from '@/types/contracts';
import {
  PASSIVE_CATEGORIES,
  type BomExportQuery,
  type BomLineMatchDto,
  type BomMatchStatus,
  type BomSourceFormat,
  type BomUploadDto,
  type MatchBomResult,
  type MatchCandidateDto,
  type UpdateSelectionsRequest,
  type UploadBomRequest,
  type UploadBomResult,
} from '@/types/domain';
import { getDb, type Db, type Tx } from '../db';
import { badRequest, decodeContent, notFound } from '../http';
import { splitDesignators, toBomDto, toMatcherRecord } from '../mappers';

const bomInclude = { project: true, items: true } as const;

function toMatcherLine(item: BomLineItem): MatcherBomLineInput {
  const isPassive = PASSIVE_CATEGORIES.includes(item.category);
  const specText = [item.rawValue, item.rawDescription ?? ''].filter(Boolean).join(' ');
  return {
    id: item.id,
    designators: splitDesignators(item.designators),
    qtyPerBoard: item.qtyPerBoard,
    rawValue: item.rawValue,
    rawFootprint: item.rawFootprint,
    rawLcscPart: item.rawLcscPart,
    category: item.category,
    selectedComponentId: item.selectedComponentId,
    requiredSpec: isPassive
      ? normalizePassiveSpec(specText, item.category, item.rawFootprint)
      : null,
  };
}

export async function listBoms(projectId?: string): Promise<BomUploadDto[]> {
  const rows = await getDb().bomUpload.findMany({
    where: projectId ? { projectId } : undefined,
    include: { project: true, _count: { select: { items: true } } },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => toBomDto(r, false));
}

export async function getBomById(id: string): Promise<BomUploadDto> {
  const row = await getDb().bomUpload.findUnique({ where: { id }, include: bomInclude });
  if (!row) throw notFound('BOM not found');
  return toBomDto(row, true);
}

export function previewBomFile(input: {
  content: string;
  encoding?: 'text' | 'base64';
  fileName?: string;
  formatHint?: BomSourceFormat;
}) {
  try {
    const parsed = parseBomFile(decodeContent(input.content, input.encoding), input.fileName, input.formatHint);
    if (!parsed.lines.length) throw new Error(parsed.warnings[0] ?? 'BOM has no lines');
    for (const line of parsed.lines) {
      if (!Number.isInteger(line.qtyPerBoard) || line.qtyPerBoard <= 0 || line.qtyPerBoard > 2147483647) {
        throw new Error(`Invalid BOM quantity on line ${line.lineNumber}`);
      }
    }
    return parsed;
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'BOM file could not be parsed');
  }
}

export async function uploadBom(input: UploadBomRequest): Promise<UploadBomResult> {
  const db = getDb();
  const project = await db.project.findUnique({ where: { id: input.projectId } });
  if (!project) throw notFound('Project not found');

  const warnings: string[] = [];
  let format: BomSourceFormat = 'GENERIC';
  const lines: Array<{
    designators: string[];
    qtyPerBoard: number;
    rawValue: string;
    rawFootprint: string | null;
    rawLcscPart: string | null;
    rawDescription: string | null;
    category: BomLineItem['category'];
  }> = [];

  if (input.content !== undefined) {
    const parsed = previewBomFile({ ...input, content: input.content });
    format = parsed.format;
    warnings.push(...parsed.warnings);
    for (const l of parsed.lines) {
      lines.push({
        designators: l.designators,
        qtyPerBoard: l.qtyPerBoard,
        rawValue: l.rawValue,
        rawFootprint: l.rawFootprint,
        rawLcscPart: l.rawLcscPart,
        rawDescription: l.rawDescription,
        category: l.category,
      });
    }
  } else if (input.lines) {
    format = input.formatHint ?? 'GENERIC';
    for (const l of input.lines) {
      lines.push({
        designators: l.designators,
        qtyPerBoard: l.qtyPerBoard ?? l.designators.length,
        rawValue: l.rawValue,
        rawFootprint: l.rawFootprint ?? null,
        rawLcscPart: l.rawLcscPart ?? null,
        rawDescription: l.rawDescription ?? null,
        category:
          l.category ??
          inferComponentCategory(`${l.rawValue} ${l.rawFootprint ?? ''}`, l.designators),
      });
    }
  }
  if (lines.length === 0) throw badRequest('BOM has no lines');

  const id = await db.$transaction(async (tx) => {
    const bom = await tx.bomUpload.create({
      data: {
        projectId: input.projectId,
        name: input.name,
        revision: input.revision ?? null,
        sourceFormat: format,
        fileName: input.fileName ?? null,
      },
    });
    await tx.bomLineItem.createMany({
      data: lines.map((l, idx) => ({
        bomUploadId: bom.id,
        lineNumber: idx + 1,
        designators: l.designators.join(','),
        qtyPerBoard: l.qtyPerBoard,
        rawValue: l.rawValue,
        rawFootprint: l.rawFootprint,
        rawLcscPart: l.rawLcscPart,
        rawDescription: l.rawDescription,
        category: l.category,
      })),
    });
    return bom.id;
  });

  return { bom: await getBomById(id), warnings };
}

async function computeMatches(db: Db | Tx, bomId: string, boardQty: number) {
  const bom = await db.bomUpload.findUnique({ where: { id: bomId }, include: { items: true } });
  if (!bom) throw notFound('BOM not found');
  const items = bom.items.slice().sort((a, b) => a.lineNumber - b.lineNumber);
  const components = await db.component.findMany();
  const results = matchBomLines(items.map(toMatcherLine), components.map(toMatcherRecord), boardQty);
  return { items, components, results };
}

function candidateDto(
  componentsById: Map<string, Component>,
  result: BomLineMatchResult,
): MatchCandidateDto[] {
  const out: MatchCandidateDto[] = [];
  for (const c of result.candidates) {
    const comp = componentsById.get(c.componentId);
    if (!comp) continue;
    out.push({
      componentId: comp.id,
      sku: comp.sku,
      lcscPart: comp.lcscPart,
      name: comp.name,
      brand: comp.brand,
      isSubstitute: c.isSubstitute,
      stockQty: c.stockQty,
      avgUnitCost: c.avgUnitCost,
      storageLocation: comp.storageLocation,
      sufficient: c.sufficient,
    });
  }
  return out;
}

export async function matchBom(
  bomId: string,
  boardQty = 1,
  { preview = false }: { preview?: boolean } = {},
): Promise<MatchBomResult> {
  const db = getDb();
  return db.$transaction(async (tx) => {
    const { items, components, results } = await computeMatches(tx, bomId, boardQty);
    const componentsById = new Map(components.map((c) => [c.id, c]));
    const resultByLine = new Map(results.map((r) => [r.lineId, r]));
    const lines: BomLineMatchDto[] = [];
    const summary: Record<BomMatchStatus, number> = { EXACT: 0, SIMILAR: 0, SHORTAGE: 0, UNMATCHED: 0 };

    for (const item of items) {
      const result = resultByLine.get(item.id);
      if (!result) continue;
      if (!preview) {
        await tx.bomLineItem.update({
          where: { id: item.id },
          data: {
            matchStatus: result.matchStatus,
            matchNote: result.note,
            isSubstitute: result.recommendedIsSubstitute,
            selectedComponentId: item.selectedComponentId ?? result.recommendedComponentId,
          },
        });
      }
      summary[result.matchStatus] += 1;
      lines.push({
        lineId: item.id,
        lineNumber: item.lineNumber,
        requiredQty: result.requiredQty,
        matchStatus: result.matchStatus,
        recommendedComponentId: result.recommendedComponentId,
        recommendedIsSubstitute: result.recommendedIsSubstitute,
        shortageQty: result.shortageQty,
        note: result.note,
        candidates: candidateDto(componentsById, result),
      });
    }
    return { bomId, boardQty, lines, summary };
  });
}

export async function updateBomSelections(
  bomId: string,
  input: UpdateSelectionsRequest,
): Promise<BomUploadDto> {
  const db = getDb();
  await db.$transaction(async (tx) => {
    const bom = await tx.bomUpload.findUnique({ where: { id: bomId }, include: { items: true } });
    if (!bom) throw notFound('BOM not found');
    const lineIds = new Set(bom.items.map((i) => i.id));
    for (const s of input.selections) {
      if (!lineIds.has(s.lineId)) throw badRequest('Line does not belong to this BOM');
      if (s.componentId) {
        const exists = await tx.component.findUnique({
          where: { id: s.componentId },
          select: { id: true },
        });
        if (!exists) throw notFound('Component not found');
      }
    }
    for (const s of input.selections) {
      await tx.bomLineItem.update({
        where: { id: s.lineId },
        data: { selectedComponentId: s.componentId },
      });
    }

    const { results } = await computeMatches(tx, bomId, 1);
    const resultByLine = new Map(results.map((r) => [r.lineId, r]));
    for (const s of input.selections) {
      const result = resultByLine.get(s.lineId);
      if (!result) continue;
      await tx.bomLineItem.update({
        where: { id: s.lineId },
        data: {
          matchStatus: result.matchStatus,
          matchNote: result.note,
          isSubstitute: result.recommendedIsSubstitute,
        },
      });
    }
  });
  return getBomById(bomId);
}

export type BomExportResult =
  | { type: 'shortage-csv'; csv: string; fileName: string }
  | { type: 'pick-list'; pickList: PickListResult };

export async function exportBom(bomId: string, query: BomExportQuery): Promise<BomExportResult> {
  const db = getDb();
  const bom = await db.bomUpload.findUnique({ where: { id: bomId }, include: { items: true } });
  if (!bom) throw notFound('BOM not found');
  const items = bom.items.slice().sort((a, b) => a.lineNumber - b.lineNumber);
  const components = await db.component.findMany();
  const lines = items.map(toMatcherLine);
  const inventory = components.map(toMatcherRecord);
  const boardQty = query.boardQty ?? 1;

  if (query.type === 'pick-list') {
    return { type: 'pick-list', pickList: generateAssemblyPickList(lines, inventory, boardQty) };
  }
  const shortages = calculateShortages(lines, inventory, {
    boardQty,
    passiveBufferRatio: query.passiveBufferRatio,
    passiveMinOrderQty: query.passiveMinOrderQty,
    minOrderQtyStep: query.minOrderQtyStep,
  });
  return {
    type: 'shortage-csv',
    csv: serializeLcscShortageCsv(shortages),
    fileName: `${bom.name.replace(/[^A-Za-z0-9._-]+/g, '_')}_shortage.csv`,
  };
}
