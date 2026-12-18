'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { inputQuantity } from '@/components/inputs';
import { apiFetch, fetchAllPages } from '@/components/api';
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
import {
  evaluatePassiveSelection,
  type PassiveSpecCheckResult,
} from '@/components/passiveSpec';
import type { PickListResult } from '@/types/contracts';
import type {
  BomLineMatchDto,
  BomUploadDto,
  ComponentDto,
  MatchBomResult,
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

  const [detail, setBomDetail] = useState<BomUploadDto | null>(null);
  const [matchResult, setMatchResult] = useState<MatchBomResult | null>(null);
  const [pickList, setPickList] = useState<PickListResult | null>(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [savingLineId, setSavingLineId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const boardQty = inputQuantity(boardQtyInput);
  const bomDetail = detail?.id === selectedBomId && matchResult?.boardQty === boardQty ? detail : null;
  const listRequest = useRef(0);
  const [refresh, setRefresh] = useState(0);

  const inventoryById = useMemo(
    () => new Map(inventory.map((c) => [c.id, c])),
    [inventory],
  );

  const loadBase = useCallback(async (preferBomId?: string) => {
    const request = ++listRequest.current;
    setLoadingList(true);
    setError(null);
    try {
      const [bomList, projList, pcbList, compRes] = await Promise.all([
        apiFetch<BomUploadDto[]>('/api/boms'),
        apiFetch<ProjectDto[]>('/api/projects'),
        apiFetch<PcbBatchDto[]>('/api/pcbs'),
        fetchAllPages<ComponentDto>('/api/components'),
      ]);
      if (request !== listRequest.current) return;
      setBoms(bomList);
      setProjects(projList);
      setPcbBatches(pcbList);
      setInventory(compRes);
      setSelectedBomId((prev) => {
        if (preferBomId && bomList.some((b) => b.id === preferBomId)) return preferBomId;
        if (prev && bomList.some((b) => b.id === prev)) return prev;
        return bomList[0]?.id ?? '';
      });
    } catch (err) {
      if (request === listRequest.current) setError(err instanceof Error ? err.message : '加载 BOM 列表失败');
    } finally {
      if (request === listRequest.current) setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    setBomDetail(null);
    setMatchResult(null);
    setPickList(null);
    if (!selectedBomId || !(boardQty > 0)) {
      setLoadingDetail(false);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const path = `/api/boms/${selectedBomId}`;
    setLoadingDetail(true);
    setError(null);
    Promise.all([
      apiFetch<MatchBomResult>(`${path}/match?preview=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ boardQty }),
        signal,
      }),
      apiFetch<BomUploadDto>(path, { signal }),
      apiFetch<PickListResult>(`${path}/export?type=pick-list&boardQty=${boardQty}`, { signal }),
    ]).then(([matched, bom, pick]) => {
      if (signal.aborted) return;
      setMatchResult(matched);
      setBomDetail(bom);
      setPickList(pick);
    }).catch((err) => {
      if (!signal.aborted) setError(err instanceof Error ? err.message : '匹配 BOM 失败');
    }).finally(() => {
      if (!signal.aborted) setLoadingDetail(false);
    });
    return () => controller.abort();
  }, [selectedBomId, boardQty, boms, refresh]);

  async function handleSelectionChange(lineId: string, value: string) {
    if (!bomDetail || savingLineId) return;
    const componentId = value === CLEAR_VALUE ? null : value;
    setSavingLineId(lineId);
    setError(null);
    try {
      await apiFetch<BomUploadDto>(`/api/boms/${selectedBomId}/selections`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ selections: [{ lineId, componentId }] }),
      });
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存选型失败');
    } finally {
      setSavingLineId(null);
    }
  }

  const matchByLineId = useMemo(() => {
    const map = new Map<string, BomLineMatchDto & { sharedShortage?: boolean }>();
    for (const line of matchResult?.lines ?? []) map.set(line.lineId, line);
    // The matcher checks individual lines. The pick list aggregates demand for a shared SKU.
    for (const item of pickList?.items ?? []) {
      if (item.lineIds.length < 2 || !item.shortageQty) continue;
      for (const id of item.lineIds) {
        const line = map.get(id);
        if (line) map.set(id, { ...line, matchStatus: 'SHORTAGE', shortageQty: item.shortageQty, sharedShortage: true });
      }
    }
    return map;
  }, [matchResult, pickList]);

  const lines = Array.from(matchByLineId.values());
  const totalLines = lines.length;
  const substituteCount = lines.filter((line) => line.recommendedIsSubstitute).length;
  const shortageCount = lines.filter((line) => line.shortageQty > 0).length;
  const satisfiedCount = totalLines - shortageCount;

  const specCheckByLineId = useMemo(() => {
    const map = new Map<string, PassiveSpecCheckResult>();
    for (const line of bomDetail?.items ?? []) {
      const m = matchByLineId.get(line.id);
      const selectedId = line.selectedComponentId ?? m?.recommendedComponentId;
      const selectedComp = selectedId ? inventoryById.get(selectedId) : undefined;
      map.set(line.id, evaluatePassiveSelection(line, selectedComp));
    }
    return map;
  }, [bomDetail, matchByLineId, inventoryById]);

  const specChecks = Array.from(specCheckByLineId.values());
  const specErrorCount = specChecks.filter((c) => c.hasError).length;
  const specWarnCount = specChecks.filter((c) => !c.hasError && c.hasWarning).length;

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
              disabled={!boms.length || loadingList || !!savingLineId}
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
              disabled={!!savingLineId}
              value={boardQtyInput}
              onChange={(e) => setBoardQtyInput(e.target.value)}
            />
          </Flex>

          {!(boardQty > 0) ? <Text color="red" size="2">核算板数必须为正整数</Text> : null}
          <Button
            size="2"
            variant="outline"
            color="gray"
            onClick={() => void loadBase(selectedBomId)}
            disabled={loadingList || loadingDetail || !!savingLineId}
          >
            <ReloadIcon />
            重新匹配库存
          </Button>
          {bomDetail && !savingLineId && !loadingList ? (
            <Flex align="center" gap="2" wrap="wrap" style={{ marginLeft: 'auto' }}>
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

        {(loadingList || loadingDetail) && !bomDetail ? (
          <Flex align="center" gap="2" py="5">
            <Spinner />
            <Text size="2" color="gray">
              正在加载 BOM...
            </Text>
          </Flex>
        ) : null}

        {!loadingList && !error && boms.length === 0 ? (
          <Card size="2">
            <Text size="2" color="gray">
              尚未上传任何 BOM。点击右上角“上传新 BOM”导入立创 EDA 或 KiCad 导出的物料清单。
            </Text>
          </Card>
        ) : null}

        {bomDetail ? (
          <>
            <Card size="2">
              <Grid columns={{ initial: '2', sm: '3', md: '6' }} gap="3">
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
                  <Heading size="5" className="tabular-nums">
                    {satisfiedCount}
                  </Heading>
                </Box>
                <Box>
                  <Text as="div" size="1" color="gray">
                    使用相似料替代
                  </Text>
                  <Heading size="5" className="tabular-nums">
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
                    电气参数核验
                  </Text>
                  <Heading
                    size="5"
                    color={specErrorCount > 0 ? 'red' : specWarnCount > 0 ? 'amber' : undefined}
                    className="tabular-nums"
                  >
                    {specErrorCount > 0
                      ? `${specErrorCount} 冲突`
                      : specWarnCount > 0
                        ? `${specWarnCount} 待核对`
                        : '全部合规'}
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

            {specErrorCount > 0 ? (
              <Callout.Root color="red" size="1">
                <Callout.Icon>
                  <ExclamationTriangleIcon />
                </Callout.Icon>
                <Callout.Text>
                  当前选型存在 {specErrorCount} 项阻容感电气参数冲突（耐压不足、精度偏低、介质或封装不符），请先核对修正后再发起焊接任务。
                </Callout.Text>
              </Callout.Root>
            ) : null}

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
                    const selectedId = line.selectedComponentId ?? m?.recommendedComponentId;
                    const selectedComp = selectedId ? inventoryById.get(selectedId) : undefined;

                    const candidateIds = new Set((m?.candidates ?? []).map((c) => c.componentId));
                    const fallbackSameCategory = inventory.filter(
                      (c) => !candidateIds.has(c.id) && (c.category === line.category || c.id === selectedId),
                    );
                    const selectValue = line.selectedComponentId && (selectedComp || candidateIds.has(line.selectedComponentId))
                      ? line.selectedComponentId : CLEAR_VALUE;
                    const requiredQty = line.qtyPerBoard * boardQty;
                    const specCheck = specCheckByLineId.get(line.id);
                    const req = specCheck?.required;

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
                          <Flex gap="1" align="center" wrap="wrap" mt="1">
                            <Code size="1" variant="ghost">
                              {line.rawFootprint ?? '-'}
                            </Code>
                            {line.rawLcscPart ? (
                              <Code size="1" variant="soft" color="gray">
                                {line.rawLcscPart}
                              </Code>
                            ) : null}
                            {req?.voltageRatingV !== null && req?.voltageRatingV !== undefined ? (
                              <Badge size="1" variant="surface" color="gray">
                                耐压 ≥{req.voltageRatingV}V
                              </Badge>
                            ) : null}
                            {req?.tolerancePct !== null && req?.tolerancePct !== undefined ? (
                              <Badge size="1" variant="surface" color="gray">
                                精度 ≤±{req.tolerancePct}%
                              </Badge>
                            ) : null}
                            {req?.dielectric ? (
                              <Badge size="1" variant="surface" color="gray">
                                介质 {req.dielectric}
                              </Badge>
                            ) : null}
                          </Flex>
                        </Table.Cell>
                        <Table.Cell>
                          <Flex direction="column" gap="1" align="start">
                            <Badge
                              size="1"
                              variant={status === 'SIMILAR' ? 'outline' : 'soft'}
                              color={statusMeta.color}
                              highContrast={status === 'SIMILAR'}
                            >
                              {statusMeta.label}
                            </Badge>
                            {m && m.shortageQty > 0 ? (
                              <Text size="1" color="red" className="tabular-nums">
                                {m.sharedShortage ? '同料合计缺' : '缺'} {m.shortageQty}
                              </Text>
                            ) : null}
                          </Flex>
                        </Table.Cell>
                        <Table.Cell>
                          <Flex direction="column" gap="1">
                            <Select.Root
                              size="1"
                              value={selectValue}
                              disabled={!!savingLineId || loadingDetail || loadingList}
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
                                      <Select.Label>同分类其他库存物料（人工指定，请核对耐压/精度/封装）</Select.Label>
                                      {fallbackSameCategory.map((c) => {
                                        const check = evaluatePassiveSelection(line, c);
                                        const spec = formatComponentSpecSummary(c);
                                        const riskPrefix = check.shortTag ? `[${check.shortTag}] ` : '';
                                        return (
                                          <Select.Item key={c.id} value={c.id}>
                                            {riskPrefix}
                                            {c.brand ?? '通用'} · {c.sku} · {spec} · {c.footprint ?? '-'} · 余量{' '}
                                            {c.stockQty} · {c.storageLocation ?? '无库位'} ·{' '}
                                            {formatUnitCost(c.avgUnitCost)}
                                          </Select.Item>
                                        );
                                      })}
                                    </Select.Group>
                                  </>
                                ) : null}

                                <Select.Separator />
                                <Select.Item value={CLEAR_VALUE}>
                                  {line.selectedComponentId ? '恢复自动匹配' : selectedComp
                                    ? `自动匹配 · ${selectedComp.sku} · ${selectedComp.name} · 余量 ${selectedComp.stockQty}`
                                    : '未匹配'}
                                </Select.Item>
                              </Select.Content>
                            </Select.Root>

                            <Flex align="center" gap="1" wrap="wrap">
                              {m?.recommendedIsSubstitute && selectedComp ? (
                                <Badge size="1" color="gray" variant="outline" highContrast>
                                  已选替代料：{selectedComp.brand ?? '通用'} {selectedComp.sku}
                                </Badge>
                              ) : null}
                              {specCheck?.isPassive && selectedComp ? (
                                <Badge size="1" color="gray" variant="surface">
                                  实测：{formatComponentSpecSummary(selectedComp)}
                                  {selectedComp.footprint ? ` · ${selectedComp.footprint}` : ''}
                                </Badge>
                              ) : null}
                              {(m?.candidates.length ?? 0) > 1 ? (
                                <Text size="1" color="gray" className="tabular-nums">
                                  共 {m!.candidates.length} 个合规候选
                                </Text>
                              ) : null}
                            </Flex>

                            {specCheck && specCheck.issues.length > 0 ? (
                              <Flex direction="column" gap="1" align="start">
                                {specCheck.issues.map((issue, idx) => (
                                  <Badge
                                    key={`${issue.code}-${idx}`}
                                    size="1"
                                    variant="soft"
                                    color={issue.level === 'error' ? 'red' : 'amber'}
                                  >
                                    {issue.label}
                                  </Badge>
                                ))}
                              </Flex>
                            ) : null}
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
