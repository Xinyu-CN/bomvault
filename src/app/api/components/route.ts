import { handle, ok, parseQuery, readJson } from '@/server/http';
import { bulkUpdateComponentsSchema, componentListQuerySchema } from '@/server/schemas';
import { bulkUpdateComponents, listComponents } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => ok(await listComponents(parseQuery(request, componentListQuerySchema))));
}

export async function PATCH(request: Request) {
  return handle(async () => {
    const body = bulkUpdateComponentsSchema.parse(await readJson(request));
    return ok(await bulkUpdateComponents(body.updates));
  });
}
