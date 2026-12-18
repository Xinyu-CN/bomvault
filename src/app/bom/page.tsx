'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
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
  PickListDialog,
  ShortageExportDialog,
  StartBuildFromBomDialog,
  UploadBomDialog,
} from '@/components/bom/BomDialogs';
import {
  formatComponentSpecSummary,
  formatDate,
  formatMoney,
  formatUnitCost,
  MATCH_STATUS_META,
} from '@/components/format';
import { PageHeader } from '@/components/PageHeader';
import type { PickListResult } from '@/types/contracts';
import type {
  BomLineMatchDto,
  BomUploadDto,
  ComponentDto,
  MatchBomResult,
  Paginated,
  PcbBatchDto,
  ProjectDto,
} from '@/types/domain';

const CLEAR_VALUE = '__CLEAR__';

export default function BomPage() {
  const router = useRouter();
  const [boms, setBoms] = useState<BomUploadDto[]>([]);
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [pcbBatches, setPcbBatches] = useState<PcbBatchDto[]>([]);
  const [inventory, setInventory] = useState<ComponentDto[]>([]);
  const [selectedBomId, setSelectedBomId] = useState<string>('');
  const [boardQtyInput, setBoardQtyInput] = useState<string>('1');

  const [bomDetail, setBomDetail] = useState<BomUploadDto | null>(null);
  const [matchResult, setMatchResult] = useState<MatchBomResult | null>(null);
  const [pickList, setPickList] = useState<PickListResult | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const boardQty = Math.max(1, Number.parseInt(boardQtyInput, 10) || 1);

  const inventoryById = useMemo(
    () => new Map(inventory.map((c) => [c.id, c])),
    [inventory],
  );

  const loadBase = useCallback(async (preferBomId?: string) => {
    setLoadingList(true);
    setError(null);
    try {
      const [bomList, projList, pcbList, compRes] = await Promise.all([
        apiFetch<BomUploadDto[]>('/api/boms'),
        apiFetch<ProjectDto[]>('/api/projects'),
        apiFetch<PcbBatchDto[]>('/api/pcbs'),
        apiFetch<Paginated<ComponentDto>>('/api/components?pageSize=1000'),
      ]);
      setBoms(bomList);
      setProjects(projList);
      setPcbBatches(pcbList);
      setInventory(compRes.items);
      setSelectedBomId((prev) => {
        if (preferBomId && bomList.some((b) => b.id === preferBomId)) return preferBomId;
        if (prev && bomList.some((b) => b.id === prev)) return prev;
        return bomList[0]?.id ?? '';
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载 BOM 列表失败');
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadBomWorkspace = useCallback(async (bomId: string, qty: number) => {
    if (!bomId) {
      setBomDetail(null);
      setMatchResult(null);
      setPickList(null);
      return;
    }
    setLoadingDetail(true);
    setError(null);
    try {
      // Run match first so persisted statuses/recommendations reflect current inventory.
      const matched = await apiFetch<MatchBomResult>(`/api/boms/${bomId}/match`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardQty: qty }),
      });
      const [detail, pick] = await Promise.all([
        apiFetch<BomUploadDto>(`/api/boms/${bomId}`),
        apiFetch<PickListResult>(`/api/boms/${bomId}/export?type=pick-list&boardQty=${qty}`),
      ]);
      setMatchResult(matched);
      setBomDetail(detail);
      setPickList(pick);
    } catch (err) {
      setError(err instanceof Error ? err.message : '匹配 BOM 失败');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    if (selectedBomId) {
      void loadBomWorkspace(selectedBomId, boardQty);
    }
  }, [selectedBomId, boardQty, loadBomWorkspace]);

  async function handleSelectionChange(lineId: string, value: string) {
    if (!selectedBomId) return;
    const componentId = value === CLEAR_VALUE ? null : value;
    setSavingLineId(lineId);
    setError(null);
    try {
      await apiFetch<BomUploadDto>(`/api/boms/${selectedBomId}/selections`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selections: [{ lineId, componentId }] }),
      });
      await loadBomWorkspace(selectedBomId, boardQty);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存选型失败');
    } finally {
      setSavingLineId(null);
    }
  }

  const matchByLineId = useMemo(() => {
    const map = new Map<string, BomLineMatchDto>();
    for (const line of matchResult?.lines ?? []) {
      map.set(line.lineId, line);
    }
    return map;
  }, [matchResult]);

  const totalLines = bomDetail?.items?.length ?? 0;
  const satisfiedCount = (matchResult?.summary.EXACT ?? 0) + (matchResult?.summary.SIMILAR ?? 0);
  const substituteCount =
    bomDetail?.items?.filter((i) => i.isSubstitute && i.selectedComponentId).length ?? 0;
  const shortageCount = (matchResult?.summary.SHORTAGE ?? 0) + (matchResult?.summary.UNMATCHED ?? 0);

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="BOM 选型与缺料分析台"
        subtitle={bomDetail ? `${bomDetail.projectName} · ${bomDetail.name}` : '导入 BOM 并执行库存匹配'}
        actions={
          <>
            <UploadBomDialog
              projects={projects}
              onUploaded={(bom) => {
                void loadBase(bom.id);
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

        <Flex align="center" gap="3" wrap="wrap">
          <Flex align="center" gap="2">
            <Text size="2" color="gray">
              选择 BOM
            </Text>
            <Select.Root
              size="2"
              value={selectedBomId}
              onValueChange={setSelectedBomId}
              disabled={boms.length === 0}
            >
              <Select.Trigger placeholder="暂无 BOM" style={{ minWidth: 260 }} />
              <Select.Content>
                {boms.map((b) => (
                  <Select.Item key={b.id} value={b.id}>
                    {b.projectName} / {b.name} ({b.lineCount} 行 · {formatDate(b.createdAt)})
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex align="center" gap="2">
            <Text size="2" color="gray">
              核算板数
            </Text>
            <TextField.Root
              size="2"
              type="number"
              min="1"
              style={{ width: 72 }}
              value={boardQtyInput}
              onChange={(e) => setBoardQtyInput(e.target.value)}
            />
          </Flex>

          {bomDetail ? (
            <Flex align="center" gap="2" wrap="wrap" style={{ marginLeft: 'auto' }}>
              <Button
                size="2"
                variant="soft"
                color="gray"
                onClick={() => void loadBomWorkspace(bomDetail.id, boardQty)}
                disabled={loadingDetail}
              >
                <ReloadIcon />
                重新匹配库存
              </Button>
              <ShortageExportDialog
                bomId={bomDetail.id}
                bomName={bomDetail.name}
                defaultBoardQty={boardQty}
              />
              <PickListDialog bomName={bomDetail.name} pickList={pickList} />
              <StartBuildFromBomDialog
                bom={bomDetail}
                defaultBoardQty={boardQty}
                pcbBatches={pcbBatches}
                onStarted={(build) => router.push(`/builds?buildId=${build.id}`)}
              />
            </Flex>
          ) : null}
        </Flex>

        {loadingList && !bomDetail ? (
          <Flex align="center" gap="2" py="5">
            <Spinner />
            <Text size="2" color="gray">
              正在加载 BOM...
            </Text>
          </Flex>
        ) : null}

        {!loadingList && boms.length === 0 ? (
          <Card size="2">
            <Text size="2" color="gray">
              尚未上传任何 BOM。点击右上角“上传新 BOM”导入立创 EDA 或 KiCad 导出的物料清单。
            </Text>
          </Card>
        ) : null}

        {bomDetail ? (
          <>
            <Card size="2">
              <Grid columns={{ initial: '2', sm: '3', md: '5' }} gap="3">
                <Box>
                  <Text as="div" size="1" color="gray">
                    总行项数
                  </Text>
                  <Heading size="5" className="tabular-nums">
                    {totalLines}
                  </Heading>
                </Box>
                <Box>
                  <Text as="div" size="1" color="gray">
                    库存已满足
                  </Text>
                  <Heading size="5" color="green" className="tabular-nums">
                    {satisfiedCount}
                  </Heading>
                </Box>
                <Box>
                  <Text as="div" size="1" color="gray">
                    使用相似料替代
                  </Text>
                  <Heading size="5" color="blue" className="tabular-nums">
                    {substituteCount}
                  </Heading>
                </Box>
                <Box>
                  <Text as="div" size="1" color="gray">
                    缺料 / 不足项
                  </Text>
                  <Heading
                    size="5"
                    color={shortageCount > 0 ? 'red' : undefined}
                    className="tabular-nums"
                  >
                    {shortageCount}
                  </Heading>
                </Box>
                <Box>
                  <Text as="div" size="1" color="gray">
                    预估单板 BOM 成本
                  </Text>
                  <Heading size="5" className="tabular-nums">
                    {formatMoney(pickList?.estimatedBomCostPerBoard ?? 0, 4)}
                  </Heading>
                </Box>
              </Grid>
            </Card>

            <Box style={{ overflowX: 'auto' }}>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>#</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>位号</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>
                      单板用量
                    </Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>
                      BOM 原始型号 / 封装 / 立创编号
                    </Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>匹配状态</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>
                      选定库存料号（含相似替代候选）
                    </Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>库位</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>
                      均价
                    </Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {(bomDetail.items ?? []).map((line) => {
                    const m = matchByLineId.get(line.id);
                    const status = m?.matchStatus ?? line.matchStatus;
                    const statusMeta = MATCH_STATUS_META[status];
                    const selectedComp = line.selectedComponentId
                      ? inventoryById.get(line.selectedComponentId) ?? null
                      : null;

                    const candidateIds = new Set((m?.candidates ?? []).map((c) => c.componentId));
                    const fallbackSameCategory = inventory.filter(
                      (c) => !candidateIds.has(c.id) && c.category === line.category,
                    );
                    const selectValue = line.selectedComponentId ?? CLEAR_VALUE;
                    const requiredQty = line.qtyPerBoard * boardQty;

                    return (
                      <Table.Row key={line.id}>
                        <Table.Cell className="tabular-nums">{line.lineNumber}</Table.Cell>
                        <Table.Cell>
                          <Code size="1" variant="ghost">
                            {line.designators.join(', ')}
                          </Code>
                        </Table.Cell>
                        <Table.Cell align="right" className="tabular-nums">
                          <Text weight="medium">{line.qtyPerBoard}</Text>
                          {boardQty > 1 ? (
                            <Text as="div" size="1" color="gray">
                              总 {requiredQty}
                            </Text>
                          ) : null}
                        </Table.Cell>
                        <Table.Cell>
                          <Text as="div" size="2" weight="medium">
                            {line.rawValue}
                          </Text>
                          <Flex gap="2" align="center" wrap="wrap" mt="1">
                            <Code size="1" variant="ghost">
                              {line.rawFootprint ?? '-'}
                            </Code>
                            {line.rawLcscPart ? (
                              <Code size="1" variant="soft" color="gray">
                                {line.rawLcscPart}
                              </Code>
                            ) : null}
                          </Flex>
                        </Table.Cell>
                        <Table.Cell>
                          <Flex direction="column" gap="1" align="start">
                            <Badge size="1" variant="soft" color={statusMeta.color}>
                              {statusMeta.label}
                            </Badge>
                            {m && m.shortageQty > 0 ? (
                              <Text size="1" color="red" className="tabular-nums">
                                缺 {m.shortageQty}
                              </Text>
                            ) : null}
                          </Flex>
                        </Table.Cell>
                        <Table.Cell>
                          <Flex direction="column" gap="1">
                            <Select.Root
                              size="1"
                              value={selectValue}
                              disabled={savingLineId === line.id || loadingDetail}
                              onValueChange={(v) => void handleSelectionChange(line.id, v)}
                            >
                              <Select.Trigger
                                style={{ minWidth: 320, maxWidth: 440 }}
                                placeholder="选择库存料号"
                              />
                              <Select.Content>
                                {(m?.candidates.length ?? 0) > 0 ? (
                                  <Select.Group>
                                    <Select.Label>匹配候选（精确 / 相似替代）</Select.Label>
                                    {m!.candidates.map((cand) => {
                                      const full = inventoryById.get(cand.componentId);
                                      const spec = full
                                        ? formatComponentSpecSummary(full)
                                        : cand.name;
                                      const tag = cand.isSubstitute ? '[相似替代]' : '[精确]';
                                      return (
                                        <Select.Item key={cand.componentId} value={cand.componentId}>
                                          {tag} {cand.brand ?? '通用'} · {cand.sku} · {spec} · 余量{' '}
                                          {cand.stockQty} · {cand.storageLocation ?? '无库位'} ·{' '}
                                          {formatUnitCost(cand.avgUnitCost)}
                                        </Select.Item>
                                      );
                                    })}
                                  </Select.Group>
                                ) : null}

                                {fallbackSameCategory.length > 0 ? (
                                  <>
                                    {(m?.candidates.length ?? 0) > 0 ? <Select.Separator /> : null}
                                    <Select.Group>
                                      <Select.Label>同分类其他库存物料</Select.Label>
                                      {fallbackSameCategory.map((c) => (
                                        <Select.Item key={c.id} value={c.id}>
                                          {c.brand ?? '通用'} · {c.sku} · {c.name} · 余量{' '}
                                          {c.stockQty} · {c.storageLocation ?? '无库位'} ·{' '}
                                          {formatUnitCost(c.avgUnitCost)}
                                        </Select.Item>
                                      ))}
                                    </Select.Group>
                                  </>
                                ) : null}

                                <Select.Separator />
                                <Select.Item value={CLEAR_VALUE}>不选定（计入缺料）</Select.Item>
                              </Select.Content>
                            </Select.Root>

                            <Flex align="center" gap="2" wrap="wrap">
                              {line.isSubstitute && selectedComp ? (
                                <Badge size="1" color="blue" variant="outline">
                                  已选异品牌替代料：{selectedComp.brand ?? '通用'} {selectedComp.sku}
                                </Badge>
                              ) : null}
                              {(m?.candidates.length ?? 0) > 1 ? (
                                <Text size="1" color="gray" className="tabular-nums">
                                  共 {m!.candidates.length} 个匹配候选可切换
                                </Text>
                              ) : null}
                            </Flex>
                          </Flex>
                        </Table.Cell>
                        <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                          <Code variant="ghost">{selectedComp?.storageLocation ?? '-'}</Code>
                        </Table.Cell>
                        <Table.Cell align="right" className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                          {selectedComp ? formatUnitCost(selectedComp.avgUnitCost) : '-'}
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            </Box>

            <Separator size="4" />
            <Flex justify="between" align="center" wrap="wrap" gap="2">
              <Text size="1" color="gray">
                源文件：{bomDetail.fileName ?? '手动录入'} · 格式：{bomDetail.sourceFormat}
              </Text>
              <Text size="1" color="gray" className="tabular-nums">
                {boardQty} 板预估总 BOM 成本：{formatMoney(pickList?.estimatedTotalBomCost ?? 0, 4)}
              </Text>
            </Flex>
          </>
        ) : null}
      </Flex>
    </Flex>
  );
}
