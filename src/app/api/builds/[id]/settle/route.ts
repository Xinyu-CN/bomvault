import { handle, ok, readJson } from '@/server/http';
import { settleBuildSchema } from '@/server/schemas';
import { settleBuild } from '@/server/services/buildService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = settleBuildSchema.parse(await readJson(request));
    return ok(await settleBuild(id, body));
  });
}
