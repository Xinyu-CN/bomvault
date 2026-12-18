import { created, handle, ok, readJsonOrForm } from '@/server/http';
import { importJlcOrderSchema } from '@/server/schemas';
import { importLcscOrder, previewLcscOrder } from '@/server/services/orderService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handle(async () => {
    const preview = new URL(request.url).searchParams.get('preview') === 'true';
    const body = importJlcOrderSchema.parse(await readJsonOrForm(request));
    if (preview) {
      return ok(previewLcscOrder(body));
    }
    return created(await importLcscOrder(body));
  });
}
