'use client';

import { useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Dialog,
  Flex,
  Grid,
  Select,
  Separator,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import {
  DownloadIcon,
  ExclamationTriangleIcon,
  PlayIcon,
  UploadIcon,
} from '@radix-ui/react-icons';
import { inputNumber, inputQuantity } from '@/components/inputs';
import { apiFetch, downloadTextFile, fetchAttachment, readFileForUpload } from '@/components/api';
import {
  CATEGORY_LABELS,
  csvCell,
  formatMoney,
  formatUnitCost,
} from '@/components/format';
import type { ParsedBomResult, PickListResult } from '@/types/contracts';
import type {
  BomSourceFormat,
  BomUploadDto,
  BuildRecordDto,
  PcbBatchDto,
  ProjectDto,
  UploadBomResult,
} from '@/types/domain';

export function UploadBomDialog({
  projects,
  onUploaded,
}: {
  projects: ProjectDto[];
  onUploaded: (bom: BomUploadDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [name, setName] = useState('');
  const [revision, setRevision] = useState('');
  const [formatHint, setFormatHint] = useState<'AUTO' | BomSourceFormat>('AUTO');
  const [fileData, setFileData] = useState<{
    content: string;
    encoding: 'text' | 'base64';
    fileName: string;
  } | null>(null);
  const [preview, setPreview] = useState<ParsedBomResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const project = projects.find((p) => p.id === projectId) ?? projects[0];

  function reset() {
    setProjectId(projects[0]?.id ?? '');
    setName('');
    setRevision('');
    setFormatHint('AUTO');
    setFileData(null);
    setPreview(null);
    setError(null);
  }

  async function previewFile(file?: File | null) {
    setError(null);
    setPreview(null);
    if (file !== undefined) setFileData(null);
    if (file === null) return;
    setLoading(true);
    try {
      const data = file ? await readFileForUpload(file) : fileData;
      if (!data) return;
      setFileData(data);
      if (file && (!name.trim() || name === fileData?.fileName.replace(/\.[^.]+$/, ''))) {
        setName(file.name.replace(/\.[^.]+$/, ''));
      }
      const parsed = await apiFetch<ParsedBomResult>('/api/boms?preview=true', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, formatHint: formatHint === 'AUTO' ? undefined : formatHint }),
      });
      setPreview(parsed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'BOM 文件解析失败');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm() {
    if (!project) {
      setError('请先在“项目与 PCB”页面创建硬件项目');
      return;
    }
    if (!name.trim()) {
      setError('请填写 BOM 名称');
      return;
    }
    if (!fileData || !preview?.lines.length) {
      setError('请先解析有效的 BOM 文件');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await apiFetch<UploadBomResult>('/api/boms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          name: name.trim(),
          revision: revision.trim() || undefined,
          content: fileData.content,
          encoding: fileData.encoding,
          fileName: fileData.fileName,
          formatHint: formatHint === 'AUTO' ? undefined : formatHint,
        }),
      });
      setOpen(false);
      reset();
      onUploaded(result.bom);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'BOM 导入失败');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (loading) return;
        setOpen(next);
        if (next) {
          setProjectId((prev) => prev || projects[0]?.id || '');
        } else {
          reset();
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" highContrast>
          <UploadIcon />
          上传新 BOM
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="840px">
        <Dialog.Title size="4">上传 BOM 文件</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          支持立创 EDA（LCEDA）与 KiCad 导出的 CSV / TSV / XLSX 文件，自动拆解合并位号并核对用量。
        </Dialog.Description>

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Icon>
                <ExclamationTriangleIcon />
              </Callout.Icon>
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          <Grid columns={{ initial: '1', sm: '2', md: '4' }} gap="2">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                所属项目
              </Text>
              <Select.Root
                size="2"
                value={project?.id ?? ''}
                disabled={!project}
                onValueChange={setProjectId}
              >
                <Select.Trigger placeholder={project ? '选择项目' : '请先创建项目'} />
                <Select.Content>
                  {projects.map((p) => (
                    <Select.Item key={p.id} value={p.id}>
                      {p.name}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                BOM 名称
              </Text>
              <TextField.Root
                size="2"
                placeholder="例如 MiniFOC v1.1 BOM"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                版本号（可选）
              </Text>
              <TextField.Root
                size="2"
                placeholder="v1.1"
                value={revision}
                onChange={(e) => setRevision(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                源格式
              </Text>
              <Select.Root
                size="2"
                value={formatHint}
                disabled={loading}
                onValueChange={(v) => {
                  setFormatHint(v as 'AUTO' | BomSourceFormat);
                  setPreview(null);
                }}
              >
                <Select.Trigger />
                <Select.Content>
                  <Select.Item value="AUTO">自动识别</Select.Item>
                  <Select.Item value="LCEDA">立创 EDA (LCEDA)</Select.Item>
                  <Select.Item value="KICAD">KiCad</Select.Item>
                  <Select.Item value="GENERIC">通用 CSV/XLSX</Select.Item>
                </Select.Content>
              </Select.Root>
            </Flex>
          </Grid>

          <Flex align="center" justify="between" gap="3" wrap="wrap">
            <input
              type="file"
              accept=".csv,.tsv,.xlsx"
              disabled={loading}
              onChange={(e) => void previewFile(e.target.files?.[0] ?? null)}
            />
            {fileData ? (
              <Button size="1" variant="soft" color="gray" onClick={() => void previewFile()} disabled={loading}>
                重新解析预览
              </Button>
            ) : null}
          </Flex>

          {preview ? (
            <>
              <Separator size="4" />
              <Flex align="center" gap="3" wrap="wrap">
                <Badge size="1" color="gray" variant="outline" highContrast>
                  识别格式：{preview.format}
                </Badge>
                <Text size="2" className="tabular-nums">
                  解析行项：{preview.lines.length} 行
                </Text>
              </Flex>

              {preview.warnings.length > 0 ? (
                <Callout.Root color="amber" size="1">
                  <Callout.Text>{preview.warnings.join('；')}</Callout.Text>
                </Callout.Root>
              ) : null}

              <Box style={{ maxHeight: 280, overflow: 'auto' }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>#</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>位号</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">用量</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>原始型号 / 值</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>立创编号</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>分类</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {preview.lines.map((line) => (
                      <Table.Row key={line.lineNumber}>
                        <Table.Cell className="tabular-nums">{line.lineNumber}</Table.Cell>
                        <Table.Cell>
                          <Code size="1" variant="ghost">
                            {line.designators.join(', ')}
                          </Code>
                        </Table.Cell>
                        <Table.Cell align="right" className="tabular-nums">
                          {line.qtyPerBoard}
                        </Table.Cell>
                        <Table.Cell>{line.rawValue}</Table.Cell>
                        <Table.Cell>
                          <Code variant="ghost">{line.rawFootprint ?? '-'}</Code>
                        </Table.Cell>
                        <Table.Cell>
                          <Code variant="ghost">{line.rawLcscPart ?? '-'}</Code>
                        </Table.Cell>
                        <Table.Cell>
                          <Badge size="1" variant="soft" color="gray">
                            {CATEGORY_LABELS[line.category]}
                          </Badge>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Root>
              </Box>
            </>
          ) : null}

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleConfirm()} disabled={loading || !project || !preview?.lines.length}>
              {loading ? '导入中...' : '确认导入 BOM'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function ShortageExportDialog({
  bomId,
  bomName,
  defaultBoardQty,
}: {
  bomId: string;
  bomName: string;
  defaultBoardQty: number;
}) {
  const [open, setOpen] = useState(false);
  const [boardQty, setBoardQty] = useState(String(defaultBoardQty));
  const [bufferPct, setBufferPct] = useState('10');
  const [minOrderQty, setMinOrderQty] = useState('20');
  const [step, setStep] = useState('10');
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setError(null);
    try {
      const qty = inputQuantity(boardQty);
      const percent = inputNumber(bufferPct);
      const minimum = inputQuantity(minOrderQty);
      const increment = inputQuantity(step);
      if (!(qty > 0)) throw new Error('计划制作板数必须为正整数');
      if (!(percent >= 0 && percent <= 1000)) throw new Error('冗余比例必须在 0% 至 1000% 之间');
      if (Number.isNaN(minimum)) throw new Error('最小起订量必须为非负整数');
      if (!(increment > 0)) throw new Error('起订量步进必须为正整数');
      const params = new URLSearchParams({
        type: 'shortage-csv',
        boardQty: String(qty),
        passiveBufferRatio: String(percent / 100),
        passiveMinOrderQty: String(minimum),
        minOrderQtyStep: String(increment),
      });
      const csv = await fetchAttachment(`/api/boms/${bomId}/export?${params}`, 'text/csv');
      downloadTextFile(csv, `${bomName.replace(/[^A-Za-z0-9._-]+/g, '_')}_shortage_lcsc.csv`);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (exporting) return;
        setOpen(next);
        if (next) {
          setBoardQty(String(defaultBoardQty));
          setError(null);
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" variant="outline" color="gray">
          <DownloadIcon />
          导出缺料采购 BOM
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="440px">
        <Dialog.Title size="4">导出立创商城缺料配单 CSV</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          仅导出当前选型后库存不足或未匹配的缺料项，阻容感支持冗余比例与起订量向上取整。
        </Dialog.Description>

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          <Grid columns="2" gap="2">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                计划制作板数
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="1"
                value={boardQty}
                onChange={(e) => setBoardQty(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                阻容感冗余比例 (%)
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="0"
                max="1000"
                step="any"
                value={bufferPct}
                onChange={(e) => setBufferPct(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                阻容感最小起订量 (MOQ)
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="0"
                value={minOrderQty}
                onChange={(e) => setMinOrderQty(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                起订量取整步进
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="1"
                value={step}
                onChange={(e) => setStep(e.target.value)}
              />
            </Flex>
          </Grid>

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleExport()} disabled={exporting}>
              <DownloadIcon />
              {exporting ? '生成中...' : '下载立创配单 CSV'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function PickListDialog({
  bomName,
  pickList,
}: {
  bomName: string;
  pickList: PickListResult | null;
}) {
  const [open, setOpen] = useState(false);

  function handleDownloadCsv() {
    if (!pickList) return;
    const header = 'Storage Location,SKU,Name,Footprint,Designators,Qty/Board,Total Qty,Stock,Unit Cost,Line Cost,Substitute';
    const rows = pickList.items.map((item) =>
      [
        csvCell(item.storageLocation ?? 'UNASSIGNED'),
        csvCell(item.sku ?? ''),
        csvCell(item.name),
        csvCell(item.footprint ?? ''),
        csvCell(item.designators.join(',')),
        csvCell(item.qtyPerBoard),
        csvCell(item.requiredQty),
        csvCell(item.stockQty),
        csvCell(item.unitCost.toFixed(4)),
        csvCell(item.lineCost.toFixed(4)),
        csvCell(item.isSubstitute ? 'YES' : 'NO'),
      ].join(','),
    );
    downloadTextFile(
      `${header}\r\n${rows.join('\r\n')}\r\n`,
      `${bomName.replace(/[^A-Za-z0-9._-]+/g, '_')}_picklist.csv`,
    );
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger>
        <Button size="2" variant="outline" color="gray" disabled={!pickList}>
          导出本次焊接选型表
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="880px">
        <Dialog.Title size="4">本次焊接选型表 (Pick-List)</Dialog.Title>
        {pickList ? (
          <Dialog.Description size="2" color="gray" mb="3">
            已按物理库位自然排序 · 板数 <span className="tabular-nums">{pickList.boardQty}</span> · 预估单板 BOM 成本{' '}
            <span className="tabular-nums">{formatMoney(pickList.estimatedBomCostPerBoard, 4)}</span> · 预估总 BOM 成本{' '}
            <span className="tabular-nums">{formatMoney(pickList.estimatedTotalBomCost, 4)}</span>
          </Dialog.Description>
        ) : null}

        {pickList ? (
          <Box style={{ maxHeight: 400, overflow: 'auto' }}>
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>物理库位</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>编码</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>物料名称</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>位号</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">总需求</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">余量</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">单价</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">行成本</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {pickList.items.map((item, idx) => (
                  <Table.Row key={`${item.componentId ?? 'unmatched'}-${idx}`}>
                    <Table.Cell>
                      <Code variant="ghost">{item.storageLocation ?? '未分配'}</Code>
                    </Table.Cell>
                    <Table.Cell>
                      <Flex align="center" gap="1">
                        <Code variant="ghost">{item.sku ?? '-'}</Code>
                        {item.isSubstitute ? (
                          <Badge size="1" color="gray" variant="outline" highContrast>
                            替代
                          </Badge>
                        ) : null}
                      </Flex>
                    </Table.Cell>
                    <Table.Cell>{item.name}</Table.Cell>
                    <Table.Cell>
                      <Code variant="ghost">{item.footprint ?? '-'}</Code>
                    </Table.Cell>
                    <Table.Cell>
                      <Code size="1" variant="ghost">
                        {item.designators.join(', ')}
                      </Code>
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {item.requiredQty}
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      <Text color={item.shortageQty > 0 ? 'red' : undefined}>{item.stockQty}</Text>
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {formatUnitCost(item.unitCost)}
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {formatMoney(item.lineCost, 4)}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </Box>
        ) : null}

        <Flex justify="end" gap="2" mt="3">
          <Button variant="outline" color="gray" size="2" onClick={() => setOpen(false)}>
            关闭
          </Button>
          <Button size="2" highContrast onClick={handleDownloadCsv} disabled={!pickList}>
            <DownloadIcon />
            下载选型表 CSV
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function StartBuildFromBomDialog({
  bom,
  defaultBoardQty,
  pcbBatches,
  onStarted,
}: {
  bom: BomUploadDto;
  defaultBoardQty: number;
  pcbBatches: PcbBatchDto[];
  onStarted: (build: BuildRecordDto) => void;
}) {
  const availablePcbs = pcbBatches.filter((p) => p.projectId === bom.projectId && p.unassembledQty > 0);
  const [open, setOpen] = useState(false);
  const [pcbBatchId, setPcbBatchId] = useState('');
  const [boardQty, setBoardQty] = useState(String(defaultBoardQty));
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedPcb = availablePcbs.find((p) => p.id === pcbBatchId) ?? availablePcbs[0];

  async function handleStart() {
    if (!selectedPcb) {
      setError('该项目下没有可用的未焊接 PCB 批次');
      return;
    }
    const qty = inputQuantity(boardQty);
    if (!(qty > 0 && qty <= selectedPcb.unassembledQty)) {
      setError(`焊接板数必须是 1 至 ${selectedPcb.unassembledQty} 之间的整数`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await apiFetch<BuildRecordDto>('/api/builds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: bom.projectId,
          pcbBatchId: selectedPcb.id,
          bomUploadId: bom.id,
          boardQty: qty,
          firmwareVersion: firmwareVersion.trim() || undefined,
        }),
      });
      setOpen(false);
      onStarted(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : '发起焊接任务失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (submitting) return;
        setOpen(next);
        if (next) {
          setPcbBatchId(availablePcbs[0]?.id ?? '');
          setBoardQty(String(defaultBoardQty));
          setFirmwareVersion('');
          setError(null);
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" highContrast>
          <PlayIcon />
          基于此选型发起焊接任务
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="440px">
        <Dialog.Title size="4">发起焊接任务</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          项目：{bom.projectName} · BOM：{bom.name}
        </Dialog.Description>

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          {availablePcbs.length === 0 ? (
            <Callout.Root color="amber" size="1">
              <Callout.Text>当前项目无可用未焊 PCB 批次，请先在“项目与 PCB”入库。</Callout.Text>
            </Callout.Root>
          ) : (
            <>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  选择未焊接 PCB 批次
                </Text>
                <Select.Root
                  size="2"
                  value={selectedPcb?.id ?? ''}
                  onValueChange={setPcbBatchId}
                >
                  <Select.Trigger />
                  <Select.Content>
                    {availablePcbs.map((p) => (
                      <Select.Item key={p.id} value={p.id}>
                        {p.revision} · 剩余未焊 {p.unassembledQty} 片 · 单片 {formatMoney(p.unitCost)}
                      </Select.Item>
                    ))}
                  </Select.Content>
                </Select.Root>
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  本次焊接板数
                </Text>
                <TextField.Root
                  size="2"
                  type="number"
                  min="1"
                  max={selectedPcb?.unassembledQty}
                  value={boardQty}
                  onChange={(e) => setBoardQty(e.target.value)}
                />
              </Flex>

              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  目标固件版本（可选）
                </Text>
                <TextField.Root
                  size="2"
                  placeholder="例如 v0.1.0"
                  value={firmwareVersion}
                  onChange={(e) => setFirmwareVersion(e.target.value)}
                />
              </Flex>
            </>
          )}

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button
              size="2"
              highContrast
              onClick={() => void handleStart()}
              disabled={submitting || availablePcbs.length === 0}
            >
              {submitting ? '创建中...' : '创建并进入配料台'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
