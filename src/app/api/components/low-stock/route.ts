import { handle, ok } from '@/server/http';
import { getLowStockComponents } from '@/server/services/componentService';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => ok(await getLowStockComponents()));
}
