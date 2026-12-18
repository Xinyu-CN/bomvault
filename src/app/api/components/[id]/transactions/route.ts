import { recordIdSchema } from '@/server/schemas';
import { handle, ok } from '@/server/http';
import { getComponentTransactions } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = recordIdSchema.parse(await params);
    return ok(await getComponentTransactions(id));
  });
}
