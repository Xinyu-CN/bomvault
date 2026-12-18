import { handle, ok, readJson } from '@/server/http';
import { exportBackup, restoreBackup } from '@/server/services/backupService';

export const dynamic = 'force-dynamic';

export async function GET() {
  return handle(async () => {
    const payload = await exportBackup();
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="benchstock-backup.json"',
      },
    });
  });
}

export async function POST(request: Request) {
  return handle(async () => ok(await restoreBackup(await readJson(request))));
}
