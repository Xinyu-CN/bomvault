import { created, handle, readJsonOrForm } from '@/server/http';
import { importJlcOrderSchema } from '@/server/schemas';
import { importLcscOrder } from '@/server/services/orderService';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  return handle(async () => {
    const body = importJlcOrderSchema.parse(await readJsonOrForm(request));
    return created(await importLcscOrder(body));
  });
}
