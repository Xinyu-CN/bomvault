import { handle, ok, readJson } from '@/server/http';
import { updatePcbBatchSchema } from '@/server/schemas';
import { getPcbBatch, updatePcbBatch } from '@/server/services/projectPcbService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    return ok(await getPcbBatch(id));
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = updatePcbBatchSchema.parse(await readJson(request));
    return ok(await updatePcbBatch(id, body));
  });
}
