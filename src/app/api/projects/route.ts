import { created, handle, ok, readJson } from '@/server/http';
import { createProjectSchema } from '@/server/schemas';
import { createProject, listProjects } from '@/server/services/projectPcbService';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => ok(await listProjects()));
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = createProjectSchema.parse(await readJson(request));
    return created(await createProject(body));
  });
}
