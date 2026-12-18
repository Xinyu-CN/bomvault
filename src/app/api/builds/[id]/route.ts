import { handle, ok } from '@/server/http';
import { getBuildById } from '@/server/services/buildService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    return ok(await getBuildById(id));
  });
}
