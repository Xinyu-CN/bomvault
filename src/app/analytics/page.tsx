'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  Flex,
  Grid,
  Heading,
  IconButton,
  Select,
  Spinner,
  Table,
  Text,
  Tooltip,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon, ReloadIcon } from '@radix-ui/react-icons';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '@/components/api';
import { CATEGORY_LABELS, CHANNEL_LABELS, formatMoney } from '@/components/format';
import { PageHeader } from '@/components/PageHeader';
import type {
  AnnualAnalyticsDto,
  BuildRecordDto,
  ComponentCategory,
  OrderChannel,
  PcbBatchDto,
  ProjectDto,
} from '@/types/domain';

interface ProjectCostRow {
  projectId: string;
  projectName: string;
  revisionCount: number;
  totalPcbSpend: number;
  totalBomSpend: number;
  totalInvested: number;
  scrapLoss: number;
  successBoards: number;
  scrappedBoards: number;
  scrapRatePct: number | null;
  averageSettledCost: number | null;
  effectiveUnitCost: number | null;
}

const CHANNEL_CHART_COLORS: Record<string, string> = {
  LCSC: 'var(--gray-12)',
  JLC_PCB: 'var(--gray-10)',
  TAOBAO: 'var(--gray-8)',
  OTHER: 'var(--gray-6)',
};

const TOOLTIP_STYLE = {
  backgroundColor: 'var(--color-panel-solid)',
  border: '1px solid var(--gray-a6)',
  borderRadius: 'var(--radius-2)',
  color: 'var(--gray-12)',
  fontSize: 12,
};

export default function AnalyticsPage() {
  const currentYear = Math.min(2100, Math.max(2000, new Date().getUTCFullYear()));
  const years = Array.from({ length: 101 }, (_, i) => 2100 - i);

  const [year, setYear] = useState<number>(currentYear);
  const [analytics, setAnalytics] = useState<AnnualAnalyticsDto | null>(null);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [pcbs, setPcbs] = useState<PcbBatchDto[]>([]);
  const [builds, setBuilds] = useState<BuildRecordDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const requestId = useRef(0);
  const load = useCallback(async (targetYear: number) => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const [annualRes, projRows, pcbRows, buildRows] = await Promise.all([
        apiFetch<AnnualAnalyticsDto>(`/api/analytics/annual?year=${targetYear}`),
        apiFetch<ProjectDto[]>('/api/projects'),
        apiFetch<PcbBatchDto[]>('/api/pcbs'),
        apiFetch<BuildRecordDto[]>('/api/builds'),
      ]);
      if (requestId.current !== id) return;
      setAnalytics(annualRes);
      setProjects(projRows);
      setPcbs(pcbRows);
      setBuilds(buildRows);
    } catch (err) {
      if (requestId.current !== id) return;
      setError(err instanceof Error ? err.message : '加载年度统计失败');
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(year);
  }, [year, load]);

  const monthlyChartData = useMemo(() => {
    return (analytics?.monthlySpend ?? []).map((m) => ({
      name: `${m.month}月`,
      元器件: m.componentSpend,
      PCB打板: m.pcbSpend,
    }));
  }, [analytics]);

  const channelChartData = useMemo(() => {
    if (!analytics) return [];
    const items: Array<{ key: string; label: string; amount: number; color: string }> = [];
    for (const c of analytics.byChannel) {
      const label = CHANNEL_LABELS[c.key as OrderChannel] ?? c.key;
      items.push({
        key: c.key,
        label,
        amount: c.amount,
        color: CHANNEL_CHART_COLORS[c.key] ?? 'var(--gray-8)',
      });
    }
    if (analytics.pcbSpend > 0) {
      items.push({
        key: 'JLC_PCB',
        label: 'PCB 打板',
        amount: analytics.pcbSpend,
        color: CHANNEL_CHART_COLORS.JLC_PCB,
      });
    }
    return items.sort((a, b) => b.amount - a.amount);
  }, [analytics]);

  const projectRows = useMemo<ProjectCostRow[]>(() => {
    return projects
      .map((proj) => {
        const projPcbs = pcbs.filter((p) => p.projectId === proj.id);
        const projBuilds = builds.filter(
          (b) => b.projectId === proj.id && b.status !== 'IN_PROGRESS',
        );
        const totalPcbSpend = projPcbs.reduce((s, p) => s + p.totalCost, 0);
        const totalBomSpend = projBuilds.reduce(
          (s, b) => s + (b.settledBomCostPerBoard ?? 0) * b.boardQty,
          0,
        );
        const totalInvested = totalPcbSpend + totalBomSpend;

        const scrapBuildLoss = projBuilds
          .filter((b) => b.status === 'COMPLETED_SCRAPPED')
          .reduce((s, b) => s + (b.settledTotalCost ?? 0), 0);
        const unassembledScrapLoss = projPcbs.reduce(
          (s, p) => s + p.unassembledScrappedQty * p.unitCost,
          0,
        );
        const scrapLoss = scrapBuildLoss + unassembledScrapLoss;

        const successBoards = projPcbs.reduce((s, p) => s + p.assembledSuccessQty, 0);
        const scrappedBoards = projPcbs.reduce(
          (s, p) => s + p.assembledScrappedQty + p.unassembledScrappedQty,
          0,
        );
        const totalAttempted = successBoards + scrappedBoards;
        const scrapRatePct = totalAttempted > 0 ? (scrappedBoards / totalAttempted) * 100 : null;

        const successBuilds = projBuilds.filter((b) => b.status === 'COMPLETED_SUCCESS');
        let averageSettledCost: number | null = null;
        if (successBuilds.length > 0) {
          const sumCost = successBuilds.reduce((s, b) => s + (b.settledTotalCost ?? 0), 0);
          const sumQty = successBuilds.reduce((s, b) => s + b.boardQty, 0);
          averageSettledCost = sumQty > 0 ? sumCost / sumQty : null;
        }

        const effectiveUnitCost = successBoards > 0 ? totalInvested / successBoards : null;

        return {
          projectId: proj.id,
          projectName: proj.name,
          revisionCount: projPcbs.length,
          totalPcbSpend,
          totalBomSpend,
          totalInvested,
          scrapLoss,
          successBoards,
          scrappedBoards,
          scrapRatePct,
          averageSettledCost,
          effectiveUnitCost,
        };
      })
      .sort((a, b) => b.totalInvested - a.totalInvested);
  }, [projects, pcbs, builds]);

  const scrapSharePct =
    analytics && analytics.totalSpend > 0
      ? ((analytics.scrapLossTotal / analytics.totalSpend) * 100).toFixed(1)
      : '0.0';
  const componentSharePct =
    analytics && analytics.totalSpend > 0
      ? ((analytics.componentSpend / analytics.totalSpend) * 100).toFixed(1)
      : '0.0';
  const pcbSharePct =
    analytics && analytics.totalSpend > 0
      ? ((analytics.pcbSpend / analytics.totalSpend) * 100).toFixed(1)
      : '0.0';

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="年度花销与研发试错成本"
        subtitle={`${year} 年支出结构与跨版本研发损耗核算`}
        actions={
          <>
            <Select.Root
              size="2"
              value={String(year)}
              onValueChange={(v) => setYear(Number(v))}
            >
              <Select.Trigger />
              <Select.Content>
                {years.map((y) => (
                  <Select.Item key={y} value={String(y)}>
                    {y} 年
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
            <Tooltip content="刷新">
              <IconButton
                size="2"
                variant="outline"
                color="gray"
                aria-label="刷新"
                onClick={() => void load(year)}
                disabled={loading}
              >
                <ReloadIcon />
              </IconButton>
            </Tooltip>
          </>
        }
      />

      <Flex direction="column" gap="4" p="4">
        {error ? (
          <Callout.Root color="red" size="1">
            <Callout.Icon>
              <ExclamationTriangleIcon />
            </Callout.Icon>
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        ) : null}

        {loading && analytics?.year !== year ? (
          <Flex align="center" gap="2" py="5">
            <Spinner />
            <Text size="2" color="gray">
              正在汇总年度数据...
            </Text>
          </Flex>
        ) : null}

        {analytics?.year === year ? (
          <>
            <Grid columns={{ initial: '2', md: '4' }} gap="3">
              <Card size="2">
                <Text as="div" size="1" color="gray">
                  {year} 年度总支出
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {formatMoney(analytics.totalSpend)}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1">
                  元器件实付 + PCB 打板总价
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  元器件采购花费
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {formatMoney(analytics.componentSpend)}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1" className="tabular-nums">
                  占年度总支出 {componentSharePct}%
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  PCB 打板花费
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {formatMoney(analytics.pcbSpend)}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1" className="tabular-nums">
                  占年度总支出 {pcbSharePct}%
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  年度报废损耗
                </Text>
                <Heading
                  size="6"
                  mt="1"
                  color={analytics.scrapLossTotal > 0 ? 'red' : undefined}
                  className="tabular-nums"
                >
                  {formatMoney(analytics.scrapLossTotal)}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1" className="tabular-nums">
                  损耗占比 {scrapSharePct}%
                </Text>
              </Card>
            </Grid>

            <Grid columns={{ initial: '1', lg: '2' }} gap="4">
              <Card size="2">
                <Heading size="3" mb="3">
                  月度支出分布（元器件 vs PCB 打板）
                </Heading>
                <Box style={{ width: '100%', height: 260 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={monthlyChartData}
                      margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--gray-a5)" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: 'var(--gray-11)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--gray-a6)' }}
                        tickLine={false}
                      />
                      <YAxis
                        tick={{ fill: 'var(--gray-11)', fontSize: 11 }}
                        axisLine={{ stroke: 'var(--gray-a6)' }}
                        tickLine={false}
                        tickFormatter={(v) => `¥${v}`}
                      />
                      <RechartsTooltip
                        contentStyle={TOOLTIP_STYLE}
                        cursor={{ fill: 'var(--gray-a3)' }}
                        formatter={(value) => formatMoney(Number(value ?? 0))}
                      />
                      <Legend wrapperStyle={{ fontSize: 12, color: 'var(--gray-11)' }} />
                      <Bar dataKey="元器件" stackId="spend" fill="var(--gray-12)" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="PCB打板" stackId="spend" fill="var(--gray-8)" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </Box>
              </Card>

              <Card size="2">
                <Heading size="3" mb="3">
                  采购渠道支出分布
                </Heading>
                {channelChartData.length === 0 ? (
                  <Text size="2" color="gray">
                    {year} 年暂无渠道支出记录。
                  </Text>
                ) : (
                  <>
                    <Box style={{ width: '100%', height: 210 }}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={channelChartData}
                          layout="vertical"
                          margin={{ top: 4, right: 20, left: 20, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--gray-a5)" horizontal={false} />
                          <XAxis
                            type="number"
                            tick={{ fill: 'var(--gray-11)', fontSize: 11 }}
                            axisLine={{ stroke: 'var(--gray-a6)' }}
                            tickLine={false}
                            tickFormatter={(v) => `¥${v}`}
                          />
                          <YAxis
                            type="category"
                            dataKey="label"
                            width={72}
                            tick={{ fill: 'var(--gray-11)', fontSize: 12 }}
                            axisLine={{ stroke: 'var(--gray-a6)' }}
                            tickLine={false}
                          />
                          <RechartsTooltip
                            contentStyle={TOOLTIP_STYLE}
                            cursor={{ fill: 'var(--gray-a3)' }}
                            formatter={(value) => [formatMoney(Number(value ?? 0)), '支出']}
                          />
                          <Bar dataKey="amount" name="支出金额" radius={[0, 2, 2, 0]} barSize={22}>
                            {channelChartData.map((entry) => (
                              <Cell key={entry.key} fill={entry.color} />
                            ))}
                          </Bar>
                        </BarChart>
                      </ResponsiveContainer>
                    </Box>
                    <Flex gap="3" wrap="wrap" mt="2" className="tabular-nums">
                      {channelChartData.map((entry) => {
                        const pct =
                          analytics.totalSpend > 0
                            ? ((entry.amount / analytics.totalSpend) * 100).toFixed(1)
                            : '0.0';
                        return (
                          <Flex key={entry.key} align="center" gap="1">
                            <Text size="1" color="gray">
                              {entry.label}：
                            </Text>
                            <Code size="1" variant="ghost">
                              {formatMoney(entry.amount)} ({pct}%)
                            </Code>
                          </Flex>
                        );
                      })}
                    </Flex>
                  </>
                )}
              </Card>
            </Grid>

            <Card size="2">
              <Flex align="center" justify="between" mb="3" wrap="wrap" gap="2">
                <Heading size="3">项目研发试错成本明细（全部年份与版本）</Heading>
                <Text size="1" color="gray">
                  实际单板成本 = 项目全部版本 PCB 与已结算 BOM 累计投入 / 最终成品数
                </Text>
              </Flex>

              <Box style={{ overflowX: 'auto' }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>项目名称</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">PCB 批次</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">累计总投入</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">报废损耗额</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">成品数</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">报废板数</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">报废率</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">成品平均结算成本</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">含试错实际单板成本</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {projectRows.length === 0 ? (
                      <Table.Row>
                        <Table.Cell colSpan={9}>
                          <Text size="2" color="gray">
                            暂无项目数据。
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ) : (
                      projectRows.map((row) => (
                        <Table.Row key={row.projectId}>
                          <Table.RowHeaderCell>
                            <Text weight="medium">{row.projectName}</Text>
                          </Table.RowHeaderCell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.revisionCount}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {formatMoney(row.totalInvested)}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            <Text color={row.scrapLoss > 0 ? 'red' : 'gray'}>
                              {formatMoney(row.scrapLoss)}
                            </Text>
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.successBoards}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.scrappedBoards}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.scrapRatePct !== null ? (
                              <Badge
                                size="1"
                                variant="soft"
                                color={row.scrapRatePct > 20 ? 'red' : row.scrapRatePct > 0 ? 'amber' : 'green'}
                              >
                                {row.scrapRatePct.toFixed(1)}%
                              </Badge>
                            ) : (
                              <Text color="gray">-</Text>
                            )}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.averageSettledCost !== null
                              ? formatMoney(row.averageSettledCost)
                              : '-'}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {row.effectiveUnitCost !== null ? (
                              <Text weight="bold">{formatMoney(row.effectiveUnitCost)}</Text>
                            ) : (
                              <Text size="1" color="gray">
                                尚无成品
                              </Text>
                            )}
                          </Table.Cell>
                        </Table.Row>
                      ))
                    )}
                  </Table.Body>
                </Table.Root>
              </Box>
            </Card>

            {analytics.byCategory.length > 0 ? (
              <Card size="2">
                <Heading size="3" mb="3">
                  元器件分类支出占比 ({year} 年)
                </Heading>
                <Flex gap="2" wrap="wrap" className="tabular-nums">
                  {analytics.byCategory.map((item) => (
                    <Badge key={item.key} size="2" variant="soft" color="gray">
                      {CATEGORY_LABELS[item.key as ComponentCategory] ?? item.key}：
                      {formatMoney(item.amount)} ({(item.ratio * 100).toFixed(1)}%)
                    </Badge>
                  ))}
                </Flex>
              </Card>
            ) : null}
          </>
        ) : null}
      </Flex>
    </Flex>
  );
}
