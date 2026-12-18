import { created, handle, ok, parseQuery, readJson, readJsonOrForm } from '@/server/http';
import {
  collectionUpdatePcbSchema,
  createPcbBatchSchema,
  importJlcPcbSchema,
  pcbListQuerySchema,
} from '@/server/schemas';
import {
  createPcbBatch,
  importJlcPcbBatches,
  listPcbBatches,
  updatePcbBatch,
} from '@/server/services/projectPcbService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => ok(await listPcbBatches(parseQuery(request, pcbListQuerySchema))));
}

/** JSON batch fields create one batch. A `content` field (or multipart file) imports a JLC export. */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await readJsonOrForm(request);
    if (typeof body.content === 'string') {
      return created(await importJlcPcbBatches(importJlcPcbSchema.parse(body)));
    }
    return created(await createPcbBatch(createPcbBatchSchema.parse(body)));
  });
}

export async function PATCH(request: Request) {
  return handle(async () => {
    const { id, ...rest } = collectionUpdatePcbSchema.parse(await readJson(request));
    return ok(await updatePcbBatch(id, rest));
  });
}
