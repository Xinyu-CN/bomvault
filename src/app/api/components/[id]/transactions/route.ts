import { handle, ok } from '@/server/http';
import { getComponentTransactions } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    return ok(await getComponentTransactions(id));
  });
}
