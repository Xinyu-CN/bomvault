# BomVault

Local BOM, electronic component inventory, assembly pick-list, and PCB lifecycle management tool for hardware engineers and electronics builders.

## Features

- **Multi-channel procurement & exact cost allocation**: Import LCSC CSV/XLSX orders or record Taobao / manual purchases with automatic internal SKU generation (`TB-{CAT}-{FP}-{NNNN}`), proportional shipping/discount allocation in integer milli-yuan (0.001 CNY, zero rounding drift), weighted moving average costing, and full inventory transaction ledger.
- **Component normalization & BOM matching**: Normalize passive specs (`RES` in `OHM`, `CAP` in `PF`, `IND` in `NH`, plus tolerance, voltage rating, dielectric, and footprint). Parse LCEDA and KiCad BOMs, run two-tier matching (exact LCSC/SKU + cross-brand passive substitute ranking), export LCSC shortage CSVs with configurable buffer/MOQ, and generate storage-location-sorted assembly pick-lists.
- **Interactive assembly bench & scrap/salvage settlement**: Track picking, soldering, and actual consumption adjustments per build; settle atomically into finished boards or scrapped builds with selective high-value IC salvage returns.
- **PCB lifecycle & annual cost analytics**: Track PCB batches across four board states (unassembled, assembled success, assembled scrapped, unassembled scrapped), cross-revision project trial costs, monthly/channel spending charts, and full-database JSON backup/restore.

## Tech Stack

- Next.js (App Router, TypeScript strict)
- SQLite + Prisma ORM (`prisma@6`)
- `@radix-ui/themes`, `@radix-ui/react-icons`, `recharts`
- Zod, PapaParse, `xlsx`, Vitest

## Quick Start

```bash
npm install
cp .env.example .env
npm run db:push
npm run db:seed
npm run dev
```

Open `http://localhost:3000`.

## Docker Deployment

```bash
docker compose up -d --build
```

- Web UI and API are exposed on `http://localhost:3000` (override with `PORT=8080 docker compose up -d`).
- SQLite data persists in the named Docker volume `bomvault_data` mounted at `/data/bomvault.db`.
- On container startup, `docker-entrypoint.sh` automatically synchronizes the Prisma schema (`prisma db push --skip-generate`) before starting the Next.js standalone server.
- Health check endpoint: `GET /api/health`.
- Data export and restore are available directly in the UI under the bottom-left backup dialog (`GET/POST /api/backup`).

## Scripts

- `npm run dev` — Start local development server
- `npm run build` — Run Next.js production build
- `npm test` — Run all Vitest unit and integration tests
- `npm run typecheck` — Run TypeScript type check (`tsc --noEmit`)
- `npm run db:push` — Sync Prisma schema to SQLite
- `npm run db:seed` — Populate sample dataset
