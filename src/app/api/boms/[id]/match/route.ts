import { badRequest, handle, ok } from '@/server/http';
import { matchRequestSchema } from '@/server/schemas';
import { matchBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const text = await request.text();
    let raw: unknown = {};
    if (text.trim().length > 0) {
      try {
        raw = JSON.parse(text);
      } catch {
        throw badRequest('Invalid JSON body');
      }
    }
    const body = matchRequestSchema.parse(raw);
    return ok(await matchBom(id, body.boardQty ?? 1));
  });
}
