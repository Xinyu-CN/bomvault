import { handle, ok, readJson } from '@/server/http';
import { updateSelectionsSchema } from '@/server/schemas';
import { updateBomSelections } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = updateSelectionsSchema.parse(await readJson(request));
    return ok(await updateBomSelections(id, body));
  });
}
