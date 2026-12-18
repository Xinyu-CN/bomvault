import { badRequest, created, handle, ok, readJsonOrForm } from '@/server/http';
import { uploadBomSchema } from '@/server/schemas';
import { listBoms, previewBomFile, uploadBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => {
    const projectId = new URL(request.url).searchParams.get('projectId') ?? undefined;
    return ok(await listBoms(projectId));
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const preview = new URL(request.url).searchParams.get('preview') === 'true';
    const raw = await readJsonOrForm(request);
    if (preview) {
      if (typeof raw.content !== 'string' || raw.content.length === 0) {
        throw badRequest('File content is required');
      }
      const encoding = raw.encoding === 'base64' ? 'base64' : 'text';
      const fileName = typeof raw.fileName === 'string' ? raw.fileName : undefined;
      const formatHint =
        raw.formatHint === 'LCEDA' || raw.formatHint === 'KICAD' || raw.formatHint === 'GENERIC'
          ? raw.formatHint
          : undefined;
      return ok(previewBomFile({ content: raw.content, encoding, fileName, formatHint }));
    }
    const body = uploadBomSchema.parse(raw);
    return created(await uploadBom(body));
  });
}
