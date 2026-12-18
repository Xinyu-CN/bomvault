import { created, handle, ok, parseQuery, readJson } from '@/server/http';
import { buildListQuerySchema, createBuildSchema } from '@/server/schemas';
import { createBuild, listBuilds } from '@/server/services/buildService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => ok(await listBuilds(parseQuery(request, buildListQuerySchema))));
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = createBuildSchema.parse(await readJson(request));
    return created(await createBuild(body));
  });
}
