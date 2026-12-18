# BenchStock 工程约束

个人硬件爱好者 BOM、元器件与 PCB 管理系统。

## 1. 技术栈

- Next.js (App Router, TypeScript strict)
- SQLite + Prisma ORM（固定 prisma@6 / @prisma/client@6）
- Zod（全部 API 输入校验）
- PapaParse + xlsx（CSV / XLSX 解析）
- Vitest（单元与集成测试）
- tsx（运行 seed 脚本）

## 2. UI 红线

- 仅允许依赖：`@radix-ui/themes`、`@radix-ui/react-icons`、`recharts`。
- 严禁安装 Tailwind CSS 及任何其他 UI 库（shadcn / MUI / AntD 等）。
- `src/app/globals.css` 仅允许：引入 `@radix-ui/themes/styles.css`、等宽数字（`tabular-nums`）、基础字体设置。禁止手写自定义组件 CSS。

## 3. 零 AI 味原则

- 界面文案与接口返回文案禁止出现 Emoji、营销语和冗余装饰字段。
- 错误信息使用简短、直接的陈述。

## 4. 目录所有权

| 范围 | 所有者 | 说明 |
| --- | --- | --- |
| `prisma/schema.prisma`、`src/types/domain.ts`、`src/types/contracts.ts` | 冻结 | Phase 0 锁定，修改需总控批准 |
| `src/server/**`、`src/app/api/**` | Lane A（主分支） | Prisma 事务服务与 REST API |
| `src/lib/parsers/**`、`src/lib/matcher/**`、`src/lib/analytics/**`、`tests/unit/**` | Lane B（`feat/algo` worktree，外部 Codex CLI） | 纯算法，不依赖 Prisma 与 Next.js |
| `tests/integration/**` | Phase 2 | 真实 SQLite 全链路测试 |

Lane B 禁止修改上述范围之外的任何文件；Lane A 禁止修改 `src/lib/{parsers,matcher,analytics}/**`。

## 5. 归一化约定

- RES 主值单位 `OHM`，CAP 主值单位 `PF`，IND 主值单位 `NH`。
- `0.1uF` 与 `100nF` 均归一化为 `100000 PF`；`4.7uH` 为 `4700 NH`；`4R7` 为 `4.7 OHM`；`1002` 为 `10000 OHM`。
- 金额以人民币元为单位，摊销按厘（0.001）整数进行，保证总和与实付零误差。

## 6. 测试与验收要求

- `npx vitest run` 全部通过。
- `npx tsc --noEmit` 零错误。
- `npm run build` 通过。
- 纯算法模块必须配套 Vitest 单元测试；服务层以真实 SQLite 测试库做集成测试。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
