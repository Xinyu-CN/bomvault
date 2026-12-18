'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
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
  Spinner,
  Table,
  Text,
  Tooltip,
} from '@radix-ui/themes';
import {
  ArrowRightIcon,
  DownloadIcon,
  ExclamationTriangleIcon,
  ReloadIcon,
} from '@radix-ui/react-icons';
import { apiFetch, downloadTextFile } from '@/components/api';
import {
  BUILD_STATUS_META,
  CHANNEL_COLORS,
  CHANNEL_LABELS,
  csvCell,
  formatDate,
  formatMoney,
} from '@/components/format';
import { PageHeader } from '@/components/PageHeader';
import type {
  AnnualAnalyticsDto,
  BuildRecordDto,
  ComponentDto,
  LowStockItem,
  Paginated,
  PurchaseOrderDto,
} from '@/types/domain';

interface DashboardData {
  year: number;
  analytics: AnnualAnalyticsDto;
  componentTotal: number;
  lowStock: LowStockItem[];
  inProgressBuilds: BuildRecordDto[];
  recentOrders: PurchaseOrderDto[];
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const year = new Date().getUTCFullYear();
    try {
      const [analytics, components, lowStock, inProgressBuilds, orders] = await Promise.all([
        apiFetch<AnnualAnalyticsDto>(`/api/analytics/annual?year=${year}`),
        apiFetch<Paginated<ComponentDto>>('/api/components?pageSize=1'),
        apiFetch<LowStockItem[]>('/api/components/low-stock'),
        apiFetch<BuildRecordDto[]>('/api/builds?status=IN_PROGRESS'),
        apiFetch<Paginated<PurchaseOrderDto>>('/api/orders?pageSize=8'),
      ]);
      setData({
        year,
        analytics,
        componentTotal: components.total,
        lowStock,
        inProgressBuilds,
        recentOrders: orders.items,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载工作台数据失败');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function handleExportRestockCsv() {
    if (!data || data.lowStock.length === 0) return;
    const header = 'Comment,SKU,LCSC Part #,Footprint,Current Stock,Min Alert,Suggested Order Qty,Storage Location';
    const rows = data.lowStock.map((item) =>
      [
        csvCell(item.component.name),
        csvCell(item.component.sku),
        csvCell(item.component.lcscPart ?? ''),
        csvCell(item.component.footprint ?? ''),
        csvCell(item.component.stockQty),
        csvCell(item.component.minStockAlert),
        csvCell(item.suggestedOrderQty),
        csvCell(item.component.storageLocation ?? ''),
      ].join(','),
    );
    const stamp = new Date().toISOString().slice(0, 10);
    downloadTextFile(`${header}\r\n${rows.join('\r\n')}\r\n`, `benchstock-restock-${stamp}.csv`);
  }

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="工作台"
        subtitle={data ? `${data.year} 年度台账` : '库存与作业状态'}
        actions={
          <>
            <Tooltip content="刷新">
              <IconButton
                size="2"
                variant="outline"
                color="gray"
                aria-label="刷新"
                onClick={() => void load()}
                disabled={loading}
              >
                <ReloadIcon />
              </IconButton>
            </Tooltip>
            <Button asChild size="2" variant="outline" color="gray">
              <Link href="/inventory">入库采购单</Link>
            </Button>
            <Button asChild size="2" highContrast>
              <Link href="/bom">BOM 选型</Link>
            </Button>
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

        {loading && !data ? (
          <Flex align="center" gap="2" py="6">
            <Spinner />
            <Text size="2" color="gray">
              正在读取台账数据...
            </Text>
          </Flex>
        ) : null}

        {data ? (
          <>
            <Grid columns={{ initial: '2', md: '4' }} gap="3">
              <Card size="2">
                <Text as="div" size="1" color="gray">
                  {data.year} 年累计花销
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {formatMoney(data.analytics.totalSpend)}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1" className="tabular-nums">
                  元器件 {formatMoney(data.analytics.componentSpend)} / PCB {formatMoney(data.analytics.pcbSpend)}
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  在库元器件 SKU 总数
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {data.componentTotal}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1">
                  主档物料编码总数
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  低库存预警件数
                </Text>
                <Heading
                  size="6"
                  mt="1"
                  color={data.lowStock.length > 0 ? 'amber' : undefined}
                  className="tabular-nums"
                >
                  {data.lowStock.length}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1">
                  余量低于预警阈值
                </Text>
              </Card>

              <Card size="2">
                <Text as="div" size="1" color="gray">
                  进行中焊接任务
                </Text>
                <Heading size="6" mt="1" className="tabular-nums">
                  {data.inProgressBuilds.length}
                </Heading>
                <Text as="div" size="1" color="gray" mt="1">
                  待配料 / 待结算任务
                </Text>
              </Card>
            </Grid>

            <Grid columns={{ initial: '1', lg: '2' }} gap="4" align="start">
              <Flex direction="column" gap="4" style={{ minWidth: 0 }}>
                <Card size="2">
                  <Flex align="center" justify="between" mb="3">
                    <Heading size="3">进行中的焊接任务</Heading>
                    <Button asChild size="1" variant="ghost">
                      <Link href="/builds">
                        全部任务
                        <ArrowRightIcon />
                      </Link>
                    </Button>
                  </Flex>

                  {data.inProgressBuilds.length === 0 ? (
                    <Flex align="center" justify="between" py="2">
                      <Text size="2" color="gray">
                        当前无进行中的焊接任务。
                      </Text>
                      <Button asChild size="1" variant="outline" color="gray">
                        <Link href="/builds">新建任务</Link>
                      </Button>
                    </Flex>
                  ) : (
                    <Box style={{ overflowX: 'auto' }}>
                      <Table.Root variant="surface" size="1">
                        <Table.Header>
                          <Table.Row>
                            <Table.ColumnHeaderCell>项目</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>PCB 版本</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell align="right">板数</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell align="right">操作</Table.ColumnHeaderCell>
                          </Table.Row>
                        </Table.Header>
                        <Table.Body>
                          {data.inProgressBuilds.map((b) => {
                            const status = BUILD_STATUS_META[b.status];
                            return (
                              <Table.Row key={b.id}>
                                <Table.RowHeaderCell>
                                  <Text size="2" weight="medium">
                                    {b.projectName}
                                  </Text>
                                </Table.RowHeaderCell>
                                <Table.Cell>
                                  <Code variant="ghost">{b.pcbRevision}</Code>
                                </Table.Cell>
                                <Table.Cell align="right" className="tabular-nums">
                                  {b.boardQty}
                                </Table.Cell>
                                <Table.Cell>
                                  <Badge size="1" color={status.color} variant="soft">
                                    {status.label}
                                  </Badge>
                                </Table.Cell>
                                <Table.Cell align="right">
                                  <Button asChild size="1" variant="outline" color="gray">
                                    <Link href={`/builds?buildId=${b.id}`}>配料核对</Link>
                                  </Button>
                                </Table.Cell>
                              </Table.Row>
                            );
                          })}
                        </Table.Body>
                      </Table.Root>
                    </Box>
                  )}
                </Card>

                <Card size="2">
                  <Flex align="center" justify="between" mb="3">
                    <Heading size="3">最近采购入库订单</Heading>
                    <Button asChild size="1" variant="ghost">
                      <Link href="/inventory?tab=orders">
                        全部订单
                        <ArrowRightIcon />
                      </Link>
                    </Button>
                  </Flex>

                  {data.recentOrders.length === 0 ? (
                    <Text size="2" color="gray">
                      暂无采购入库记录。
                    </Text>
                  ) : (
                    <Box style={{ overflowX: 'auto' }}>
                      <Table.Root variant="surface" size="1">
                        <Table.Header>
                          <Table.Row>
                            <Table.ColumnHeaderCell>渠道</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>订单号</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell>日期</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell align="right">行数</Table.ColumnHeaderCell>
                            <Table.ColumnHeaderCell align="right">实付总额</Table.ColumnHeaderCell>
                          </Table.Row>
                        </Table.Header>
                        <Table.Body>
                          {data.recentOrders.map((order) => (
                            <Table.Row key={order.id}>
                              <Table.Cell>
                                <Badge size="1" color={CHANNEL_COLORS[order.channel]} variant="outline">
                                  {CHANNEL_LABELS[order.channel]}
                                </Badge>
                              </Table.Cell>
                              <Table.Cell>
                                <Code variant="ghost">{order.orderNumber}</Code>
                              </Table.Cell>
                              <Table.Cell className="tabular-nums">
                                {formatDate(order.orderDate)}
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {order.items.length}
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {formatMoney(order.totalPaid, 3)}
                              </Table.Cell>
                            </Table.Row>
                          ))}
                        </Table.Body>
                      </Table.Root>
                    </Box>
                  )}
                </Card>
              </Flex>

              <Card size="2" style={{ minWidth: 0 }}>
                <Flex align="center" justify="between" gap="2" mb="3" wrap="wrap">
                  <Flex align="center" gap="2">
                    <Heading size="3">低库存预警列表</Heading>
                    <Badge size="1" color={data.lowStock.length > 0 ? 'amber' : 'gray'} variant="soft">
                      {data.lowStock.length} 项
                    </Badge>
                  </Flex>
                  <Button
                    size="1"
                    variant="outline"
                    color="gray"
                    onClick={handleExportRestockCsv}
                    disabled={data.lowStock.length === 0}
                  >
                    <DownloadIcon />
                    导出补货清单 CSV
                  </Button>
                </Flex>

                {data.lowStock.length === 0 ? (
                  <Text size="2" color="gray">
                    所有已设置预警阈值的物料库存均正常。
                  </Text>
                ) : (
                  <Box style={{ overflowX: 'auto' }}>
                    <Table.Root variant="surface" size="1">
                      <Table.Header>
                        <Table.Row>
                          <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>编码</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>型号 / 名称</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>封装</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>
                            余量 / 阈值
                          </Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>库位</Table.ColumnHeaderCell>
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {data.lowStock.map((item) => (
                          <Table.Row key={item.component.id}>
                            <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                              <Code variant="ghost">{item.component.sku}</Code>
                            </Table.Cell>
                            <Table.Cell>
                              <Text size="2">{item.component.name}</Text>
                            </Table.Cell>
                            <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                              <Code variant="ghost">{item.component.footprint ?? '-'}</Code>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                              <Badge
                                size="1"
                                color={item.component.stockQty === 0 ? 'red' : 'amber'}
                                variant="soft"
                              >
                                {item.component.stockQty} / {item.component.minStockAlert}
                              </Badge>
                            </Table.Cell>
                            <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                              <Code variant="ghost">{item.component.storageLocation ?? '-'}</Code>
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Root>
                  </Box>
                )}
              </Card>
            </Grid>
          </>
        ) : null}
      </Flex>
    </Flex>
  );
}
