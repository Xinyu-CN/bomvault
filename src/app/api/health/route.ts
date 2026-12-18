import { getDb } from '@/server/db';
import { errorResponse, ok } from '@/server/http';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await getDb().$queryRaw`SELECT 1`;
    return ok({ status: 'ok' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Database check failed';
    return errorResponse(503, 'SERVICE_UNAVAILABLE', message);
  }
}
