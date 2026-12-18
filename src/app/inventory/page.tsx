'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Flex,
  IconButton,
  Select,
  Spinner,
  Switch,
  Table,
  Tabs,
  Text,
  TextField,
  Tooltip,
} from '@radix-ui/themes';
import {
  CounterClockwiseClockIcon,
  ExclamationTriangleIcon,
  MagnifyingGlassIcon,
  MixerHorizontalIcon,
  Pencil1Icon,
  ReloadIcon,
} from '@radix-ui/react-icons';
import { fetchAllPages } from '@/components/api';
import {
  CATEGORY_LABELS,
  CHANNEL_COLORS,
  CHANNEL_LABELS,
  formatComponentSpecSummary,
  formatDate,
  formatMoney,
  formatUnitCost,
} from '@/components/format';
import {
  AdjustStockDialog,
  EditComponentDialog,
  OrderDetailDialog,
  TransactionsDialog,
} from '@/components/inventory/ComponentRowDialogs';
import { LcscImportDialog, ManualOrderDialog } from '@/components/inventory/OrderDialogs';
import { PageHeader } from '@/components/PageHeader';
import {
  COMPONENT_CATEGORIES,
  ORDER_CHANNELS,
  type ComponentDto,
  type OrderChannel,
  type PurchaseOrderDto,
} from '@/types/domain';

function InventoryContent() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'orders' ? 'orders' : 'components';

  const [activeTab, setActiveTab] = useState<'components' | 'orders'>(initialTab);
  const [components, setComponents] = useState<ComponentDto[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters for components
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [footprintFilter, setFootprintFilter] = useState<string>('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  // Filters for orders
  const [channelFilter, setChannelFilter] = useState<string>('ALL');

  // Row dialogs
  const [editingComponent, setEditingComponent] = useState<ComponentDto | null>(null);
  const [adjustingComponent, setAdjustingComponent] = useState<ComponentDto | null>(null);
  const [historyComponent, setHistoryComponent] = useState<ComponentDto | null>(null);
  const [detailOrder, setDetailOrder] = useState<PurchaseOrderDto | null>(null);

  const requestId = useRef(0);
  const loadAll = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const [compRes, orderRes] = await Promise.all([
        fetchAllPages<ComponentDto>('/api/components'),
        fetchAllPages<PurchaseOrderDto>('/api/orders'),
      ]);
      if (requestId.current !== id) return;
      setComponents(compRes);
      setOrders(orderRes);
    } catch (err) {
      if (requestId.current !== id) return;
      setError(err instanceof Error ? err.message : '加载元器件与订单数据失败');
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const footprints = useMemo(() => {
    const set = new Set<string>();
    for (const c of components) {
      if (c.footprint) set.add(c.footprint);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [components]);

  const activeFootprint = footprints.some((fp) => 'fp:' + fp === footprintFilter) ? footprintFilter : 'ALL';
  const filteredComponents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return components.filter((c) => {
      if (categoryFilter !== 'ALL' && c.category !== categoryFilter) return false;
      if (activeFootprint !== 'ALL' && 'fp:' + c.footprint !== activeFootprint) return false;
      if (lowStockOnly && !(c.minStockAlert > 0 && c.stockQty < c.minStockAlert)) return false;
      if (q) {
        const hay = [
          c.sku,
          c.lcscPart ?? '',
          c.name,
          c.brand ?? '',
          c.footprint ?? '',
          c.storageLocation ?? '',
          c.specText ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [components, search, categoryFilter, activeFootprint, lowStockOnly]);

  const filteredOrders = useMemo(() => {
    if (channelFilter === 'ALL') return orders;
    return orders.filter((o) => o.channel === (channelFilter as OrderChannel));
  }, [orders, channelFilter]);

  const existingSkus = useMemo(() => components.map((c) => c.sku), [components]);

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="元器件库与采购订单"
        subtitle={`${components.length} SKU / ${orders.length} 笔订单`}
        actions={
          <>
            <Tooltip content="刷新">
              <IconButton
                size="2"
                variant="outline"
                color="gray"
                aria-label="刷新"
                onClick={() => void loadAll()}
                disabled={loading}
              >
                <ReloadIcon />
              </IconButton>
            </Tooltip>
            <LcscImportDialog onImported={() => void loadAll()} />
            <ManualOrderDialog disabled={loading || !!error} existingSkus={existingSkus} onCreated={() => void loadAll()} />
          </>
        }
      />

      <Flex direction="column" gap="3" p="4">
        {error ? (
          <Callout.Root color="red" size="1">
            <Callout.Icon>
              <ExclamationTriangleIcon />
            </Callout.Icon>
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        ) : null}

        <Tabs.Root
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as 'components' | 'orders')}
        >
          <Tabs.List highContrast>
            <Tabs.Trigger value="components">元器件主档库 ({components.length})</Tabs.Trigger>
            <Tabs.Trigger value="orders">采购订单记录 ({orders.length})</Tabs.Trigger>
          </Tabs.List>

          <Tabs.Content value="components">
            <Flex direction="column" gap="3" pt="3">
              <Flex align="center" gap="2" wrap="wrap">
                <TextField.Root
                  size="2"
                  placeholder="搜索编码、型号、品牌、库位..."
                  style={{ width: 260 }}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                >
                  <TextField.Slot>
                    <MagnifyingGlassIcon />
                  </TextField.Slot>
                </TextField.Root>

                <Select.Root value={categoryFilter} onValueChange={setCategoryFilter} size="2">
                  <Select.Trigger placeholder="分类" />
                  <Select.Content>
                    <Select.Item value="ALL">全部分类</Select.Item>
                    {COMPONENT_CATEGORIES.map((cat) => (
                      <Select.Item key={cat} value={cat}>
                        {cat} · {CATEGORY_LABELS[cat]}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>

                <Select.Root value={activeFootprint} onValueChange={setFootprintFilter} size="2">
                  <Select.Trigger placeholder="封装" />
                  <Select.Content>
                    <Select.Item value="ALL">全部封装</Select.Item>
                    {footprints.map((fp) => (
                      <Select.Item key={fp} value={`fp:${fp}`}>
                        {fp}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>

                <Flex align="center" gap="2" px="2">
                  <Switch size="1" highContrast checked={lowStockOnly} onCheckedChange={setLowStockOnly} />
                  <Text size="2">仅看低库存</Text>
                </Flex>

                <Text size="1" color="gray" style={{ marginLeft: 'auto' }} className="tabular-nums">
                  显示 {filteredComponents.length} / {components.length} 条
                </Text>
              </Flex>

              {loading && components.length === 0 ? (
                <Flex align="center" gap="2" py="5">
                  <Spinner />
                  <Text size="2" color="gray">
                    加载元件库...
                  </Text>
                </Flex>
              ) : (
                <Box style={{ overflowX: 'auto' }}>
                  <Table.Root variant="surface" size="1">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeaderCell>编码 (SKU / 立创)</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>型号 / 归一化参数</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>分类</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>品牌</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell>物理库位</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right">当前库存</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right">加权均价</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right">操作</Table.ColumnHeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {filteredComponents.length === 0 ? (
                        <Table.Row>
                          <Table.Cell colSpan={9}>
                            <Text size="2" color="gray">
                              没有符合筛选条件的元器件。
                            </Text>
                          </Table.Cell>
                        </Table.Row>
                      ) : (
                        filteredComponents.map((c) => {
                          const isLow = c.minStockAlert > 0 && c.stockQty < c.minStockAlert;
                          const isZero = c.stockQty === 0;
                          return (
                            <Table.Row key={c.id}>
                              <Table.RowHeaderCell style={{ whiteSpace: 'nowrap' }}>
                                <Flex direction="column" gap="1">
                                  <Code variant="ghost">{c.sku}</Code>
                                  {c.lcscPart && c.lcscPart !== c.sku ? (
                                    <Code size="1" variant="ghost" color="gray">
                                      {c.lcscPart}
                                    </Code>
                                  ) : null}
                                </Flex>
                              </Table.RowHeaderCell>
                              <Table.Cell>
                                <Text as="div" size="2" weight="medium">
                                  {c.name}
                                </Text>
                                <Text as="div" size="1" color="gray">
                                  {formatComponentSpecSummary(c)}
                                </Text>
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Badge size="1" variant="soft" color="gray">
                                  {c.category}
                                </Badge>
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Code variant="ghost">{c.footprint ?? '-'}</Code>
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Text size="2" color="gray">
                                  {c.brand ?? '-'}
                                </Text>
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Code variant="ghost">{c.storageLocation ?? '-'}</Code>
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                                <Flex justify="end" align="center" gap="1">
                                  {isZero || isLow ? (
                                    <Badge size="1" variant="soft" color={isZero ? 'red' : 'amber'}>
                                      {c.stockQty}
                                    </Badge>
                                  ) : (
                                    <Text size="2" weight="medium">
                                      {c.stockQty}
                                    </Text>
                                  )}
                                  {c.minStockAlert > 0 ? (
                                    <Text size="1" color="gray">
                                      / {c.minStockAlert}
                                    </Text>
                                  ) : null}
                                </Flex>
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {formatUnitCost(c.avgUnitCost)}
                              </Table.Cell>
                              <Table.Cell align="right">
                                <Flex justify="end" gap="1">
                                  <Tooltip content="编辑库位与预警阈值">
                                    <IconButton
                                      size="1"
                                      variant="ghost"
                                      color="gray"
                                      onClick={() => setEditingComponent(c)}
                                      aria-label="编辑元器件"
                                    >
                                      <Pencil1Icon />
                                    </IconButton>
                                  </Tooltip>
                                  <Tooltip content="手动盘点调整库存">
                                    <IconButton
                                      size="1"
                                      variant="ghost"
                                      color="gray"
                                      onClick={() => setAdjustingComponent(c)}
                                      aria-label="盘点库存"
                                    >
                                      <MixerHorizontalIcon />
                                    </IconButton>
                                  </Tooltip>
                                  <Tooltip content="查看库存追溯流水">
                                    <IconButton
                                      size="1"
                                      variant="ghost"
                                      color="gray"
                                      onClick={() => setHistoryComponent(c)}
                                      aria-label="查看流水"
                                    >
                                      <CounterClockwiseClockIcon />
                                    </IconButton>
                                  </Tooltip>
                                </Flex>
                              </Table.Cell>
                            </Table.Row>
                          );
                        })
                      )}
                    </Table.Body>
                  </Table.Root>
                </Box>
              )}
            </Flex>
          </Tabs.Content>

          <Tabs.Content value="orders">
            <Flex direction="column" gap="3" pt="3">
              <Flex align="center" gap="2">
                <Select.Root value={channelFilter} onValueChange={setChannelFilter} size="2">
                  <Select.Trigger />
                  <Select.Content>
                    <Select.Item value="ALL">全部渠道</Select.Item>
                    {ORDER_CHANNELS.map((ch) => (
                      <Select.Item key={ch} value={ch}>
                        {CHANNEL_LABELS[ch]}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
                <Text size="1" color="gray" style={{ marginLeft: 'auto' }} className="tabular-nums">
                  共 {filteredOrders.length} 笔订单
                </Text>
              </Flex>

              <Box style={{ overflowX: 'auto' }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>渠道</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>订单号</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>订单日期</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">货品小计</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">运费</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">优惠 / 满减</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">实付总额</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">明细行数</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">操作</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {filteredOrders.length === 0 ? (
                      <Table.Row>
                        <Table.Cell colSpan={9}>
                          <Text size="2" color="gray">
                            {loading ? '正在加载采购订单...' : '暂无采购订单记录。'}
                          </Text>
                        </Table.Cell>
                      </Table.Row>
                    ) : (
                      filteredOrders.map((order) => (
                        <Table.Row key={order.id}>
                          <Table.Cell>
                            <Badge size="1" variant="outline" color={CHANNEL_COLORS[order.channel]}>
                              {CHANNEL_LABELS[order.channel]}
                            </Badge>
                          </Table.Cell>
                          <Table.Cell>
                            <Code variant="ghost">{order.orderNumber}</Code>
                          </Table.Cell>
                          <Table.Cell className="tabular-nums">{formatDate(order.orderDate)}</Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {formatMoney(order.subtotal, 3)}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {formatMoney(order.shippingFee)}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            -{formatMoney(order.discountAmount)}
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            <Text weight="medium">{formatMoney(order.totalPaid, 3)}</Text>
                          </Table.Cell>
                          <Table.Cell align="right" className="tabular-nums">
                            {order.items.length}
                          </Table.Cell>
                          <Table.Cell align="right">
                            <Button
                              size="1"
                              variant="outline"
                              color="gray"
                              onClick={() => setDetailOrder(order)}
                            >
                              摊销明细
                            </Button>
                          </Table.Cell>
                        </Table.Row>
                      ))
                    )}
                  </Table.Body>
                </Table.Root>
              </Box>
            </Flex>
          </Tabs.Content>
        </Tabs.Root>
      </Flex>

      <EditComponentDialog
        component={editingComponent}
        onClose={() => setEditingComponent(null)}
        onSaved={() => void loadAll()}
      />
      <AdjustStockDialog
        component={adjustingComponent}
        onClose={() => setAdjustingComponent(null)}
        onSaved={() => void loadAll()}
      />
      <TransactionsDialog
        component={historyComponent}
        onClose={() => setHistoryComponent(null)}
      />
      <OrderDetailDialog order={detailOrder} onClose={() => setDetailOrder(null)} />
    </Flex>
  );
}

export default function InventoryPage() {
  return (
    <Suspense
      fallback={
        <Flex align="center" gap="2" p="5">
          <Spinner />
          <Text size="2" color="gray">
            加载中...
          </Text>
        </Flex>
      }
    >
      <InventoryContent />
    </Suspense>
  );
}
