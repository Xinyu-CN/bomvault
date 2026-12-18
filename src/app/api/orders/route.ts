import { created, handle, ok, parseQuery, readJson } from '@/server/http';
import { createOrderQuerySchema, createOrderSchema, orderListQuerySchema } from '@/server/schemas';
import { createOrder, listOrders } from '@/server/services/orderService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => ok(await listOrders(parseQuery(request, orderListQuerySchema))));
}

export async function POST(request: Request) {
  return handle(async () => {
    const { skuPrefix } = parseQuery(request, createOrderQuerySchema);
    const body = createOrderSchema.parse(await readJson(request));
    return created(await createOrder(body, skuPrefix));
  });
}
