import { handle, ok, parseQuery } from '@/server/http';
import { annualQuerySchema } from '@/server/schemas';
import { getAnnualAnalytics } from '@/server/services/analyticsService';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  return handle(async () => {
    const query = parseQuery(request, annualQuerySchema);
    return ok(await getAnnualAnalytics(query.year ?? new Date().getUTCFullYear()));
  });
}
