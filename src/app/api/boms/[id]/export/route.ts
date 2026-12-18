import { handle, ok, parseQuery } from '@/server/http';
import { bomExportQuerySchema } from '@/server/schemas';
import { exportBom } from '@/server/services/bomService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await params;
    const query = parseQuery(request, bomExportQuerySchema);
    const result = await exportBom(id, query);
    if (result.type === 'shortage-csv') {
      return new Response(result.csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${result.fileName}"`,
        },
      });
    }
    return ok(result.pickList);
  });
}
