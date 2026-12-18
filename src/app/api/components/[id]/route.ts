import { handle, ok, readJson } from '@/server/http';
import { updateComponentSchema } from '@/server/schemas';
import { getComponentById, updateComponent } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    return ok(await getComponentById(id));
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = updateComponentSchema.parse(await readJson(request));
    return ok(await updateComponent(id, body));
  });
}
