import { created, handle, ok, parseQuery, readJsonOrForm } from '@/server/http';
import { importJlcOrderSchema, previewQuerySchema } from '@/server/schemas';
import { importLcscOrder, previewLcscOrder } from '@/server/services/orderService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handle(async () => {
    const { preview } = parseQuery(request, previewQuerySchema);
    const body = importJlcOrderSchema.parse(await readJsonOrForm(request));
    if (preview) {
      return ok(previewLcscOrder(body));
    }
    return created(await importLcscOrder(body));
  });
}
