import { handle, ok, readJson } from '@/server/http';
import { adjustStockSchema } from '@/server/schemas';
import { adjustComponentStock } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const body = adjustStockSchema.parse(await readJson(request));
    return ok(await adjustComponentStock(id, body));
  });
}
