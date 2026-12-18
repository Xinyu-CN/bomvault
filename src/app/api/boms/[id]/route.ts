import { recordIdSchema } from '@/server/schemas';
import { handle, ok } from '@/server/http';
import { getBomById } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = recordIdSchema.parse(await params);
    return ok(await getBomById(id));
  });
}
