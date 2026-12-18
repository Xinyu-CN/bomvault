'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Checkbox,
  Code,
  DataList,
  Flex,
  Heading,
  Progress,
  SegmentedControl,
  Select,
  Separator,
  Spinner,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon, ReloadIcon } from '@radix-ui/react-icons';
import { apiFetch } from '@/components/api';
import {
  CreateBuildDialog,
  SettleScrapDialog,
  SettleSuccessDialog,
} from '@/components/builds/BuildDialogs';
import {
  BUILD_STATUS_META,
  formatDateTime,
  formatMoney,
  formatUnitCost,
  naturalCompare,
} from '@/components/format';
import { PageHeader } from '@/components/PageHeader';
import type {
  BomUploadDto,
  BuildConsumptionItemDto,
  BuildRecordDto,
  PcbBatchDto,
  ProjectDto,
} from '@/types/domain';

function BuildsContent() {
  const searchParams = useSearchParams();
  const queryBuildId = searchParams.get('buildId');

  const [builds, setBuilds] = useState<BuildRecordDto[]>([]);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [pcbBatches, setPcbBatches] = useState<PcbBatchDto[]>([]);
  const [boms, setBoms] = useState<BomUploadDto[]>([]);
  const [selectedBuildId, setSelectedBuildId] = useState<string>('');
  const [buildDetail, setBuildDetail] = useState<BuildRecordDto | null>(null);
  const [sortMode, setSortMode] = useState<'location' | 'footprint'>('location');
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [savingItemId, setSavingItemId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(
    async (preferId?: string) => {
      setLoadingList(true);
      setError(null);
      try {
        const [buildRows, projRows, pcbRows, bomRows] = await Promise.all([
          apiFetch<BuildRecordDto[]>('/api/builds'),
          apiFetch<ProjectDto[]>('/api/projects'),
          apiFetch<PcbBatchDto[]>('/api/pcbs'),
          apiFetch<BomUploadDto[]>('/api/boms'),
        ]);
        setBuilds(buildRows);
        setProjects(projRows);
        setPcbBatches(pcbRows);
        setBoms(bomRows);
        setSelectedBuildId((prev) => {
          const target = preferId ?? queryBuildId ?? prev;
          if (target && buildRows.some((b) => b.id === target)) return target;
          return buildRows[0]?.id ?? '';
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : '加载焊接任务列表失败');
      } finally {
        setLoadingList(false);
      }
    },
    [queryBuildId],
  );

  const loadDetail = useCallback(async (id: string) => {
    if (!id) {
      setBuildDetail(null);
      return;
    }
    setLoadingDetail(true);
    setError(null);
    try {
      const detail = await apiFetch<BuildRecordDto>(`/api/builds/${id}`);
      setBuildDetail(detail);
      const drafts: Record<string, string> = {};
      for (const item of detail.items ?? []) {
        drafts[item.id] = String(item.actualQty);
      }
      setQtyDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载焊接配料明细失败');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedBuildId) {
      void loadDetail(selectedBuildId);
    }
  }, [selectedBuildId, loadDetail]);

  async function patchItem(
    itemId: string,
    patch: { actualQty?: number; isPicked?: boolean; isSoldered?: boolean },
  ) {
    if (!buildDetail || buildDetail.status !== 'IN_PROGRESS') return;
    setSavingItemId(itemId);
    setError(null);
    try {
      const updated = await apiFetch<BuildRecordDto>(`/api/builds/${buildDetail.id}/items`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: [{ itemId, ...patch }] }),
      });
      setBuildDetail(updated);
      const drafts: Record<string, string> = {};
      for (const item of updated.items ?? []) {
        drafts[item.id] = String(item.actualQty);
      }
      setQtyDrafts(drafts);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存配料修改失败');
    } finally {
      setSavingItemId(null);
    }
  }

  const groupedItems = useMemo(() => {
    const items = [...(buildDetail?.items ?? [])];
    items.sort((a, b) => {
      if (sortMode === 'location') {
        const cmp = naturalCompare(a.storageLocation, b.storageLocation);
        if (cmp !== 0) return cmp;
      } else {
        const cmp = naturalCompare(a.footprint, b.footprint);
        if (cmp !== 0) return cmp;
      }
      return a.sku.localeCompare(b.sku);
    });

    const groups: Array<{ groupLabel: string; items: BuildConsumptionItemDto[] }> = [];
    for (const item of items) {
      const label =
        sortMode === 'location'
          ? item.storageLocation || '未分配库位'
          : item.footprint || '未标注封装';
      const last = groups[groups.length - 1];
      if (last && last.groupLabel === label) {
        last.items.push(item);
      } else {
        groups.push({ groupLabel: label, items: [item] });
      }
    }
    return groups;
  }, [buildDetail, sortMode]);

  const allItems = buildDetail?.items ?? [];
  const totalCount = allItems.length;
  const pickedCount = allItems.filter((i) => i.isPicked).length;
  const solderedCount = allItems.filter((i) => i.isSoldered).length;
  const progressPct = totalCount > 0 ? Math.round((solderedCount / totalCount) * 100) : 0;
  const isEditable = buildDetail?.status === 'IN_PROGRESS';

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="焊接任务与交互式配料台"
        subtitle={
          buildDetail
            ? `${buildDetail.projectName} · ${buildDetail.pcbRevision} × ${buildDetail.boardQty} 片`
            : '配料核对、实际耗料微调与报废拆件结算'
        }
        actions={
          <>
            <Button
              size="2"
              variant="soft"
              color="gray"
              onClick={() => void loadList(selectedBuildId)}
              disabled={loadingList || loadingDetail}
            >
              <ReloadIcon />
              刷新
            </Button>
            <CreateBuildDialog
              projects={projects}
              pcbBatches={pcbBatches}
              boms={boms}
              onCreated={(created) => {
                void loadList(created.id);
              }}
            />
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

        <Flex align="center" justify="between" gap="3" wrap="wrap">
          <Flex align="center" gap="2">
            <Text size="2" color="gray">
              焊接任务
            </Text>
            <Select.Root
              size="2"
              value={selectedBuildId}
              onValueChange={setSelectedBuildId}
              disabled={builds.length === 0}
            >
              <Select.Trigger placeholder="暂无焊接任务" style={{ minWidth: 320 }} />
              <Select.Content>
                {builds.map((b) => (
                  <Select.Item key={b.id} value={b.id}>
                    [{BUILD_STATUS_META[b.status].label}] {b.projectName} · {b.pcbRevision} ×{' '}
                    {b.boardQty} 片 ({b.createdAt.slice(0, 10)})
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </Flex>

          <SegmentedControl.Root
            size="2"
            value={sortMode}
            onValueChange={(v) => setSortMode(v as 'location' | 'footprint')}
          >
            <SegmentedControl.Item value="location">按物理库位排序</SegmentedControl.Item>
            <SegmentedControl.Item value="footprint">按封装排序</SegmentedControl.Item>
          </SegmentedControl.Root>
        </Flex>

        {loadingList && !buildDetail ? (
          <Flex align="center" gap="2" py="5">
            <Spinner />
            <Text size="2" color="gray">
              加载焊接任务...
            </Text>
          </Flex>
        ) : null}

        {!loadingList && builds.length === 0 ? (
          <Card size="2">
            <Text size="2" color="gray">
              当前没有焊接任务记录。点击右上角“新建焊接任务”或从“BOM 选型台”发起。
            </Text>
          </Card>
        ) : null}

        {buildDetail ? (
          <>
            <Card size="2">
              <Flex direction="column" gap="3">
                <Flex align="center" justify="between" gap="3" wrap="wrap">
                  <Flex align="center" gap="3" wrap="wrap">
                    <Heading size="4">{buildDetail.projectName}</Heading>
                    <Code variant="soft">{buildDetail.pcbRevision}</Code>
                    <Badge size="2" variant="soft" color={BUILD_STATUS_META[buildDetail.status].color}>
                      {BUILD_STATUS_META[buildDetail.status].label}
                    </Badge>
                    <Text size="2" className="tabular-nums">
                      板数：{buildDetail.boardQty} 片
                    </Text>
                    {buildDetail.firmwareVersion ? (
                      <Text size="2" color="gray">
                        固件：<Code variant="ghost">{buildDetail.firmwareVersion}</Code>
                      </Text>
                    ) : null}
                  </Flex>

                  {isEditable ? (
                    <Flex align="center" gap="2" wrap="wrap">
                      <SettleSuccessDialog
                        build={buildDetail}
                        onSettled={(updated) => {
                          setBuildDetail(updated);
                          void loadList(updated.id);
                        }}
                      />
                      <SettleScrapDialog
                        build={buildDetail}
                        onSettled={(updated) => {
                          setBuildDetail(updated);
                          void loadList(updated.id);
                        }}
                      />
                    </Flex>
                  ) : null}
                </Flex>

                <Flex direction="column" gap="1">
                  <Flex justify="between" align="center" className="tabular-nums">
                    <Text size="1" color="gray">
                      焊接进度：已焊 {solderedCount} / {totalCount} 项（已配料 {pickedCount} /{' '}
                      {totalCount} 项）
                    </Text>
                    <Text size="1" weight="medium">
                      {progressPct}%
                    </Text>
                  </Flex>
                  <Progress value={progressPct} size="2" />
                </Flex>

                {!isEditable ? (
                  <>
                    <Separator size="4" />
                    <DataList.Root orientation="horizontal" size="1">
                      <DataList.Item>
                        <DataList.Label>结算时间</DataList.Label>
                        <DataList.Value className="tabular-nums">
                          {formatDateTime(buildDetail.settledAt)}
                        </DataList.Value>
                      </DataList.Item>
                      <DataList.Item>
                        <DataList.Label>单板真实 BOM 成本</DataList.Label>
                        <DataList.Value className="tabular-nums">
                          {formatMoney(buildDetail.settledBomCostPerBoard, 4)}
                        </DataList.Value>
                      </DataList.Item>
                      <DataList.Item>
                        <DataList.Label>单片 PCB 成本</DataList.Label>
                        <DataList.Value className="tabular-nums">
                          {formatMoney(buildDetail.settledPcbCostPerBoard, 4)}
                        </DataList.Value>
                      </DataList.Item>
                      <DataList.Item>
                        <DataList.Label>本次结算总成本</DataList.Label>
                        <DataList.Value className="tabular-nums">
                          <Text weight="bold">{formatMoney(buildDetail.settledTotalCost, 4)}</Text>
                        </DataList.Value>
                      </DataList.Item>
                      {buildDetail.scrapReason ? (
                        <DataList.Item>
                          <DataList.Label>报废原因</DataList.Label>
                          <DataList.Value>
                            <Text color="red">{buildDetail.scrapReason}</Text>
                          </DataList.Value>
                        </DataList.Item>
                      ) : null}
                      {buildDetail.testNotes ? (
                        <DataList.Item>
                          <DataList.Label>测试 / 备注</DataList.Label>
                          <DataList.Value>{buildDetail.testNotes}</DataList.Value>
                        </DataList.Item>
                      ) : null}
                    </DataList.Root>
                  </>
                ) : null}
              </Flex>
            </Card>

            <Flex direction="column" gap="3">
              {groupedItems.map((group) => (
                <Box key={group.groupLabel}>
                  <Flex align="center" gap="2" mb="2">
                    <Badge size="1" variant="soft" color="gray">
                      {sortMode === 'location' ? '库位' : '封装'}：{group.groupLabel}
                    </Badge>
                    <Text size="1" color="gray" className="tabular-nums">
                      {group.items.length} 项
                    </Text>
                  </Flex>

                  <Box style={{ overflowX: 'auto' }}>
                    <Table.Root variant="surface" size="1">
                      <Table.Header>
                        <Table.Row>
                          <Table.ColumnHeaderCell style={{ width: 64 }}>已配料</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell style={{ width: 64 }}>已焊接</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>库位</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>编码 / 物料</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell>位号</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell align="right">计划用量</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell align="right">实际消耗</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell align="right">当前库存</Table.ColumnHeaderCell>
                          <Table.ColumnHeaderCell align="right">单价快照</Table.ColumnHeaderCell>
                          {buildDetail.status === 'COMPLETED_SCRAPPED' ? (
                            <Table.ColumnHeaderCell align="right">拆件回收</Table.ColumnHeaderCell>
                          ) : null}
                        </Table.Row>
                      </Table.Header>
                      <Table.Body>
                        {group.items.map((item) => {
                          const draft = qtyDrafts[item.id] ?? String(item.actualQty);
                          const insufficient = isEditable && item.actualQty > item.currentStockQty;
                          return (
                            <Table.Row key={item.id}>
                              <Table.Cell>
                                <Checkbox
                                  checked={item.isPicked}
                                  disabled={!isEditable || savingItemId === item.id}
                                  onCheckedChange={(checked) =>
                                    void patchItem(item.id, { isPicked: Boolean(checked) })
                                  }
                                />
                              </Table.Cell>
                              <Table.Cell>
                                <Checkbox
                                  checked={item.isSoldered}
                                  disabled={!isEditable || savingItemId === item.id}
                                  onCheckedChange={(checked) =>
                                    void patchItem(item.id, { isSoldered: Boolean(checked) })
                                  }
                                />
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Code variant="ghost">{item.storageLocation ?? '-'}</Code>
                              </Table.Cell>
                              <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                                <Code variant="ghost">{item.footprint ?? '-'}</Code>
                              </Table.Cell>
                              <Table.Cell>
                                <Flex direction="column">
                                  <Code size="1" variant="ghost">
                                    {item.sku}
                                  </Code>
                                  <Text size="2">{item.name}</Text>
                                </Flex>
                              </Table.Cell>
                              <Table.Cell>
                                <Code size="1" variant="ghost">
                                  {item.designators ?? '-'}
                                </Code>
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {item.plannedQty}
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {isEditable ? (
                                  <TextField.Root
                                    size="1"
                                    type="number"
                                    min="0"
                                    style={{ width: 72, marginLeft: 'auto' }}
                                    value={draft}
                                    disabled={savingItemId === item.id}
                                    onChange={(e) =>
                                      setQtyDrafts((prev) => ({
                                        ...prev,
                                        [item.id]: e.target.value,
                                      }))
                                    }
                                    onBlur={() => {
                                      const parsed = Number.parseInt(draft, 10);
                                      if (!Number.isNaN(parsed) && parsed >= 0 && parsed !== item.actualQty) {
                                        void patchItem(item.id, { actualQty: parsed });
                                      }
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        const parsed = Number.parseInt(draft, 10);
                                        if (!Number.isNaN(parsed) && parsed >= 0 && parsed !== item.actualQty) {
                                          void patchItem(item.id, { actualQty: parsed });
                                        }
                                      }
                                    }}
                                  />
                                ) : (
                                  <Text weight={item.actualQty !== item.plannedQty ? 'bold' : undefined}>
                                    {item.actualQty}
                                  </Text>
                                )}
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                <Text color={insufficient ? 'red' : undefined} weight={insufficient ? 'bold' : undefined}>
                                  {item.currentStockQty}
                                </Text>
                              </Table.Cell>
                              <Table.Cell align="right" className="tabular-nums">
                                {formatUnitCost(item.unitCostSnapshot)}
                              </Table.Cell>
                              {buildDetail.status === 'COMPLETED_SCRAPPED' ? (
                                <Table.Cell align="right" className="tabular-nums">
                                  {item.salvagedQty > 0 ? (
                                    <Badge size="1" color="cyan" variant="soft">
                                      +{item.salvagedQty}
                                    </Badge>
                                  ) : (
                                    '0'
                                  )}
                                </Table.Cell>
                              ) : null}
                            </Table.Row>
                          );
                        })}
                      </Table.Body>
                    </Table.Root>
                  </Box>
                </Box>
              ))}
            </Flex>
          </>
        ) : null}
      </Flex>
    </Flex>
  );
}

export default function BuildsPage() {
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
      <BuildsContent />
    </Suspense>
  );
}
