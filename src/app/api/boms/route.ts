import { created, handle, ok, readJsonOrForm } from '@/server/http';
import { uploadBomSchema } from '@/server/schemas';
import { listBoms, uploadBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => {
    const projectId = new URL(request.url).searchParams.get('projectId') ?? undefined;
    return ok(await listBoms(projectId));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = uploadBomSchema.parse(await readJsonOrForm(request));
    return created(await uploadBom(body));
  });
}
