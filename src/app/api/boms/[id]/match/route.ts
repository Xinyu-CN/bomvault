import { badRequest, handle, ok, parseQuery } from '@/server/http';
import { matchRequestSchema, previewQuerySchema } from '@/server/schemas';
import { matchBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const { preview } = parseQuery(request, previewQuerySchema);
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
    return ok(await matchBom(id, body.boardQty ?? 1, { preview }));
  });
}
