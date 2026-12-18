import type { Prisma } from '@prisma/client';
import { parseJlcPcbFile } from '@/lib/parsers';
import type {
  CreatePcbBatchRequest,
  CreateProjectRequest,
  ImportJlcPcbRequest,
  PcbBatchDto,
  PcbListQuery,
  ProjectDto,
  UpdatePcbBatchRequest,
} from '@/types/domain';
import { getDb } from '../db';
import { badRequest, conflict, decodeContent, notFound } from '../http';
import { createPcbBatchSchema } from '../schemas';
import { toPcbDto } from '../mappers';

const countInclude = {
  _count: { select: { pcbBatches: true, bomUploads: true, buildRecords: true } },
} satisfies Prisma.ProjectInclude;

type ProjectRow = Prisma.ProjectGetPayload<{ include: typeof countInclude }>;

function toProjectDto(p: ProjectRow): ProjectDto {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    createdAt: p.createdAt.toISOString(),
    pcbBatchCount: p._count.pcbBatches,
    bomCount: p._count.bomUploads,
    buildCount: p._count.buildRecords,
  };
}

export async function listProjects(): Promise<ProjectDto[]> {
  const rows = await getDb().project.findMany({ include: countInclude, orderBy: { name: 'asc' } });
  return rows.map(toProjectDto);
}

export async function createProject(input: CreateProjectRequest): Promise<ProjectDto> {
  const db = getDb();
  const dup = await db.project.findUnique({ where: { name: input.name } });
  if (dup) throw conflict('Project name already exists');
  const row = await db.project.create({
    data: { name: input.name, description: input.description ?? null },
    include: countInclude,
  });
  return toProjectDto(row);
}

export async function listPcbBatches(query: PcbListQuery = {}): Promise<PcbBatchDto[]> {
  const where: Prisma.PcbBatchWhereInput = {};
  if (query.projectId) where.projectId = query.projectId;
  if (query.hasUnassembled) where.unassembledQty = { gt: 0 };
  const rows = await getDb().pcbBatch.findMany({
    where,
    include: { project: true },
    orderBy: [{ orderDate: 'desc' }, { createdAt: 'desc' }],
  });
  return rows.map(toPcbDto);
}

export async function getPcbBatch(id: string): Promise<PcbBatchDto> {
  const row = await getDb().pcbBatch.findUnique({ where: { id }, include: { project: true } });
  if (!row) throw notFound('PCB batch not found');
  return toPcbDto(row);
}

function unitCostOf(totalCost: number, totalQty: number): number {
  return Number((totalCost / totalQty).toFixed(6));
}

export async function createPcbBatch(input: CreatePcbBatchRequest): Promise<PcbBatchDto> {
  const db = getDb();
  const project = await db.project.findUnique({ where: { id: input.projectId } });
  if (!project) throw notFound('Project not found');
  const row = await db.pcbBatch.create({
    data: {
      projectId: input.projectId,
      revision: input.revision,
      sourceChannel: input.sourceChannel ?? 'JLC',
      orderNumber: input.orderNumber ?? null,
      orderDate: input.orderDate ? new Date(input.orderDate) : new Date(),
      lengthMm: input.lengthMm,
      widthMm: input.widthMm,
      layers: input.layers ?? 2,
      thicknessMm: input.thicknessMm ?? 1.6,
      solderMaskColor: input.solderMaskColor ?? 'Green',
      surfaceFinish: input.surfaceFinish ?? 'HASL',
      totalQty: input.totalQty,
      totalCost: input.totalCost,
      unitCost: unitCostOf(input.totalCost, input.totalQty),
      storageLocation: input.storageLocation ?? null,
      unassembledQty: input.totalQty,
      notes: input.notes ?? null,
    },
    include: { project: true },
  });
  return toPcbDto(row);
}

export async function importJlcPcbBatches(
  input: ImportJlcPcbRequest,
): Promise<{ batches: PcbBatchDto[]; warnings: string[] }> {
  const db = getDb();
  const project = await db.project.findUnique({ where: { id: input.projectId } });
  if (!project) throw notFound('Project not found');

  let parsed;
  try {
    parsed = parseJlcPcbFile(decodeContent(input.content, input.encoding), input.fileName);
  } catch (error) {
    throw badRequest(error instanceof Error ? error.message : 'PCB file could not be parsed');
  }

  const warnings = parsed.flatMap((p) => p.warnings);
  const batches: PcbBatchDto[] = [];
  await db.$transaction(async (tx) => {
    for (const p of parsed) {
      const revision = p.revision ?? input.revision;
      if (!revision) throw badRequest('Revision is required');
      createPcbBatchSchema.parse({
        ...p, projectId: input.projectId, revision,
        orderNumber: p.orderNumber ?? undefined, orderDate: p.orderDate ?? undefined,
      });
      const row = await tx.pcbBatch.create({
        data: {
          projectId: input.projectId,
          revision,
          sourceChannel: 'JLC',
          orderNumber: p.orderNumber,
          orderDate: p.orderDate ? new Date(p.orderDate) : new Date(),
          lengthMm: p.lengthMm,
          widthMm: p.widthMm,
          layers: p.layers,
          thicknessMm: p.thicknessMm,
          solderMaskColor: p.solderMaskColor,
          surfaceFinish: p.surfaceFinish,
          totalQty: p.totalQty,
          totalCost: p.totalCost,
          unitCost: unitCostOf(p.totalCost, p.totalQty),
          storageLocation: input.storageLocation ?? null,
          unassembledQty: p.totalQty,
        },
        include: { project: true },
      });
      batches.push(toPcbDto(row));
    }
  });
  return { batches, warnings };
}

export async function updatePcbBatch(id: string, input: UpdatePcbBatchRequest): Promise<PcbBatchDto> {
  return getDb().$transaction(async (tx) => {
    const batch = await tx.pcbBatch.findUnique({ where: { id } });
    if (!batch) throw notFound('PCB batch not found');
    const data: Prisma.PcbBatchUpdateInput = {};
    if (input.revision !== undefined) data.revision = input.revision;
    if (input.storageLocation !== undefined) data.storageLocation = input.storageLocation || null;
    if (input.notes !== undefined) data.notes = input.notes || null;
    if (input.scrapUnassembledQty !== undefined) {
      if (input.scrapUnassembledQty > batch.unassembledQty) {
        throw conflict('Scrap quantity exceeds unassembled boards');
      }
      data.unassembledQty = batch.unassembledQty - input.scrapUnassembledQty;
      data.unassembledScrappedQty = batch.unassembledScrappedQty + input.scrapUnassembledQty;
    }
    const row = await tx.pcbBatch.update({ where: { id }, data, include: { project: true } });
    return toPcbDto(row);
  });
}
