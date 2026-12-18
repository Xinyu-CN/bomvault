import { handle, ok, readJson } from '@/server/http';
import { updateBuildItemsSchema } from '@/server/schemas';
import { updateBuildItems } from '@/server/services/buildService';

export const dynamic = 'force-dynamic';

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = updateBuildItemsSchema.parse(await readJson(request));
    return ok(await updateBuildItems(id, body));
  });
}
