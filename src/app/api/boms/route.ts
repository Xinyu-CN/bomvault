import { created, handle, ok, parseQuery, readJsonOrForm } from '@/server/http';
import { bomListQuerySchema, previewBomSchema, previewQuerySchema, uploadBomSchema } from '@/server/schemas';
import { listBoms, previewBomFile, uploadBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => {
    const { projectId } = parseQuery(request, bomListQuerySchema);
    return ok(await listBoms(projectId));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const { preview } = parseQuery(request, previewQuerySchema);
    const raw = await readJsonOrForm(request);
    if (preview) return ok(previewBomFile(previewBomSchema.parse(raw)));
    const body = uploadBomSchema.parse(raw);
    return created(await uploadBom(body));
  });
}
