'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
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
  Table,
  Tabs,
  Text,
  TextField,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon, PlusIcon, UploadIcon } from '@radix-ui/react-icons';
import { inputNumber, inputQuantity, localDate } from '@/components/inputs';
import { apiFetch, readFileForUpload } from '@/components/api';
import {
  BUILD_STATUS_META,
  formatDate,
  formatMoney,
} from '@/components/format';
import type { BuildRecordDto, PcbBatchDto, ProjectDto } from '@/types/domain';

const SOLDER_MASK_OPTIONS = ['Green', 'Matte Black', 'Blue', 'Red', 'White', 'Yellow', 'Purple'];
const SURFACE_FINISH_OPTIONS = ['HASL', 'Lead-free HASL', 'ENIG', 'OSP'];

export function CreateProjectDialog({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit() {
    if (!name.trim()) {
      setError('请填写项目名称');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await apiFetch<ProjectDto>('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
        }),
      });
      setOpen(false);
      setName('');
      setDescription('');
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建项目失败');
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
        if (!next) {
          setName('');
          setDescription('');
          setError(null);
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" variant="outline" color="gray">
          <PlusIcon />
          新建项目
        </Button>
      </Dialog.Trigger>
      <Dialog.Content maxWidth="420px">
        <Dialog.Title size="4">新建硬件项目</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          用于归集多版本 PCB 批次、BOM 与焊接试错成本。
        </Dialog.Description>
        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              项目名称
            </Text>
            <TextField.Root
              size="2"
              placeholder="例如 CAN-Servo-V2"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              说明（可选）
            </Text>
            <TextField.Root
              size="2"
              placeholder="硬件架构或用途简述"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </Flex>
          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleSubmit()} disabled={submitting}>
              {submitting ? '创建中...' : '确认创建'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function CreatePcbBatchDialog({
  projects,
  defaultProjectId,
  triggerLabel = '入库 PCB 批次',
  triggerSize = '2',
  triggerVariant = 'solid',
  onCreated,
}: {
  projects: ProjectDto[];
  defaultProjectId?: string;
  triggerLabel?: string;
  triggerSize?: '1' | '2';
  triggerVariant?: 'solid' | 'soft' | 'outline';
  onCreated: (warnings?: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'manual' | 'jlc'>('manual');
  const [projectId, setProjectId] = useState('');
  const [revision, setRevision] = useState('v1.0');
  const [sourceChannel, setSourceChannel] = useState('JLC');
  const [orderNumber, setOrderNumber] = useState('');
  const [orderDate, setOrderDate] = useState(localDate);
  const [lengthMm, setLengthMm] = useState('50');
  const [widthMm, setWidthMm] = useState('40');
  const [layers, setLayers] = useState('4');
  const [thicknessMm, setThicknessMm] = useState('1.6');
  const [solderMaskColor, setSolderMaskColor] = useState('Green');
  const [surfaceFinish, setSurfaceFinish] = useState('HASL');
  const [totalQty, setTotalQty] = useState('5');
  const [totalCost, setTotalCost] = useState('25');
  const [storageLocation, setStorageLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [jlcFile, setJlcFile] = useState<{
    content: string;
    encoding: 'text' | 'base64';
    fileName: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const project = projects.find((p) => p.id === projectId)
    ?? projects.find((p) => p.id === defaultProjectId) ?? projects[0];

  const parsedQty = inputQuantity(totalQty);
  const parsedCost = inputNumber(totalCost);
  const previewUnitCost =
    parsedQty > 0 && parsedCost >= 0 ? parsedCost / parsedQty : null;

  async function handleFileChange(file: File | null) {
    setJlcFile(null);
    setError(null);
    if (!file) return;
    setSubmitting(true);
    try {
      setJlcFile(await readFileForUpload(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取文件失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit() {
    const pid = project?.id;
    if (!pid) {
      setError('请先创建硬件项目');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      let warnings: string[] = [];
      if (mode === 'jlc') {
        if (!jlcFile) {
          setError('请上传嘉立创打板订单 CSV / XLSX 文件');
          return;
        }
        const result = await apiFetch<{ batches: PcbBatchDto[]; warnings: string[] }>('/api/pcbs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: pid,
            revision: revision.trim() || undefined,
            content: jlcFile.content,
            encoding: jlcFile.encoding,
            fileName: jlcFile.fileName,
            storageLocation: storageLocation.trim() || undefined,
          }),
        });
        warnings = result.warnings;
      } else {
        if (!revision.trim()) {
          setError('请填写版本号');
          return;
        }
        const length = inputNumber(lengthMm);
        const width = inputNumber(widthMm);
        const layerCount = inputQuantity(layers);
        const thickness = inputNumber(thicknessMm);
        if (!(length > 0 && width > 0 && thickness > 0)) throw new Error('板长、板宽和板厚必须为正数');
        if (!(layerCount > 0 && parsedQty > 0)) throw new Error('层数和打板总数必须为正整数');
        if (!(parsedCost >= 0)) throw new Error('含运费总价必须为非负数');
        if (orderDate && Number.isNaN(Date.parse(orderDate))) throw new Error('下单日期无效');
        await apiFetch<PcbBatchDto>('/api/pcbs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            projectId: pid,
            revision: revision.trim(),
            sourceChannel: sourceChannel.trim() || 'JLC',
            orderNumber: orderNumber.trim() || undefined,
            orderDate: orderDate || undefined,
            lengthMm: length,
            widthMm: width,
            layers: layerCount,
            thicknessMm: thickness,
            solderMaskColor,
            surfaceFinish,
            totalQty: parsedQty,
            totalCost: parsedCost,
            storageLocation: storageLocation.trim() || undefined,
            notes: notes.trim() || undefined,
          }),
        });
      }
      setOpen(false);
      setJlcFile(null);
      onCreated(warnings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PCB 入库失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => {
      if (submitting) return;
      if (next) {
        setProjectId(defaultProjectId ?? '');
        setError(null);
      } else {
        setJlcFile(null);
      }
      setOpen(next);
    }}>
      <Dialog.Trigger>
        <Button
          size={triggerSize}
          variant={triggerVariant}
          color={triggerVariant === 'solid' ? undefined : 'gray'}
          highContrast={triggerVariant === 'solid'}
          disabled={projects.length === 0}
        >
          <PlusIcon />
          {triggerLabel}
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="580px">
        <Dialog.Title size="4">入库 PCB 批次</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          记录空板工艺参数与含运费总价，初始数量全部进入“未焊归档”台账。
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

          <Tabs.Root value={mode} onValueChange={(v) => {
            if (submitting) return;
            setError(null);
            setJlcFile(null);
            setMode(v as 'manual' | 'jlc');
          }}>
            <Tabs.List highContrast>
              <Tabs.Trigger value="manual">手动录入规格</Tabs.Trigger>
              <Tabs.Trigger value="jlc">嘉立创订单文件导入</Tabs.Trigger>
            </Tabs.List>

            <Box pt="3">
              <Grid columns="2" gap="2" mb="3">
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
                    <Select.Trigger />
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
                    版本号 (Revision)
                  </Text>
                  <TextField.Root
                    size="2"
                    placeholder="v1.0"
                    value={revision}
                    onChange={(e) => setRevision(e.target.value)}
                  />
                </Flex>
              </Grid>

              <Tabs.Content value="manual">
                <Grid columns={{ initial: '2', sm: '3' }} gap="2">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      打板渠道
                    </Text>
                    <TextField.Root
                      size="2"
                      value={sourceChannel}
                      onChange={(e) => setSourceChannel(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      打板订单号
                    </Text>
                    <TextField.Root
                      size="2"
                      placeholder="JLC-..."
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      下单日期
                    </Text>
                    <TextField.Root
                      size="2"
                      type="date"
                      value={orderDate}
                      onChange={(e) => setOrderDate(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      长 (mm)
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      step="0.1"
                      value={lengthMm}
                      onChange={(e) => setLengthMm(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      宽 (mm)
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      step="0.1"
                      value={widthMm}
                      onChange={(e) => setWidthMm(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      层数
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      min="1"
                      value={layers}
                      onChange={(e) => setLayers(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      板厚 (mm)
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      step="0.1"
                      value={thicknessMm}
                      onChange={(e) => setThicknessMm(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      阻焊颜色
                    </Text>
                    <Select.Root size="2" value={solderMaskColor} onValueChange={setSolderMaskColor}>
                      <Select.Trigger />
                      <Select.Content>
                        {SOLDER_MASK_OPTIONS.map((c) => (
                          <Select.Item key={c} value={c}>
                            {c}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      表面工艺
                    </Text>
                    <Select.Root size="2" value={surfaceFinish} onValueChange={setSurfaceFinish}>
                      <Select.Trigger />
                      <Select.Content>
                        {SURFACE_FINISH_OPTIONS.map((f) => (
                          <Select.Item key={f} value={f}>
                            {f}
                          </Select.Item>
                        ))}
                      </Select.Content>
                    </Select.Root>
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      打板总数 (片)
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      min="1"
                      value={totalQty}
                      onChange={(e) => setTotalQty(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      含运费总价 (元)
                    </Text>
                    <TextField.Root
                      size="2"
                      type="number"
                      step="0.01"
                      min="0"
                      value={totalCost}
                      onChange={(e) => setTotalCost(e.target.value)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      存放位置
                    </Text>
                    <TextField.Root
                      size="2"
                      placeholder="PCB-A1"
                      value={storageLocation}
                      onChange={(e) => setStorageLocation(e.target.value)}
                    />
                  </Flex>
                </Grid>
                <Flex justify="between" align="center" mt="3" className="tabular-nums">
                  <Text size="1" color="gray">
                    计算单片成本：{formatMoney(previewUnitCost, 4)} / 片
                  </Text>
                </Flex>
                <Box mt="2">
                  <TextField.Root
                    size="2"
                    placeholder="工艺备注（可选）"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                </Box>
              </Tabs.Content>

              <Tabs.Content value="jlc">
                <Flex direction="column" gap="3">
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      嘉立创 PCB 订单文件 (CSV / XLSX)
                    </Text>
                    <input
                      type="file"
                      accept=".csv,.xlsx"
                      disabled={submitting}
                      onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
                    />
                  </Flex>
                  <Flex direction="column" gap="1">
                    <Text size="1" weight="medium">
                      默认存放位置（可选）
                    </Text>
                    <TextField.Root
                      size="2"
                      placeholder="PCB-A1"
                      value={storageLocation}
                      onChange={(e) => setStorageLocation(e.target.value)}
                    />
                  </Flex>
                </Flex>
              </Tabs.Content>
            </Box>
          </Tabs.Root>

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleSubmit()} disabled={submitting}>
              {mode === 'jlc' ? <UploadIcon /> : <PlusIcon />}
              {submitting ? '入库中...' : '确认入库'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function ScrapUnassembledDialog({
  batch,
  onClose,
  onUpdated,
}: {
  batch: PcbBatchDto | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const [qty, setQty] = useState('1');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!batch) return;
    setQty('1');
    setNotes(batch.notes ?? '');
    setError(null);
  }, [batch]);

  async function handleConfirm() {
    if (!batch) return;
    const n = inputQuantity(qty);
    if (!Number.isInteger(n) || n <= 0 || n > batch.unassembledQty) {
      setError(`报废片数必须在 1 至 ${batch.unassembledQty} 之间`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch<PcbBatchDto>(`/api/pcbs/${batch.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scrapUnassembledQty: n,
          notes: notes.trim() || null,
        }),
      });
      onClose();
      onUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog.Root open={Boolean(batch)} onOpenChange={(o) => !o && !saving && onClose()}>
      <Dialog.Content maxWidth="400px">
        <Dialog.Title size="4">标记未焊空板直接报废</Dialog.Title>
        {batch ? (
          <Dialog.Description size="2" color="gray" mb="3">
            {batch.projectName} · <Code variant="ghost">{batch.revision}</Code>（当前未焊归档{' '}
            <span className="tabular-nums">{batch.unassembledQty}</span> 片，单片{' '}
            <span className="tabular-nums">{formatMoney(batch.unitCost)}</span>）
          </Dialog.Description>
        ) : null}

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              直接报废数量 (片)
            </Text>
            <TextField.Root
              size="2"
              type="number"
              min="1"
              max={String(batch?.unassembledQty ?? 1)}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </Flex>
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              原因备注（例如 画错封装直接迭代新版本）
            </Text>
            <TextField.Root size="2" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Flex>
          <Flex justify="end" gap="2" mt="2">
            <Button variant="soft" color="gray" size="2" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button size="2" color="red" onClick={() => void handleConfirm()} disabled={saving}>
              {saving ? '提交中...' : '确认报废'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function RelatedBuildsDialog({
  batch,
  builds,
  onClose,
}: {
  batch: PcbBatchDto | null;
  builds: BuildRecordDto[];
  onClose: () => void;
}) {
  const related = batch ? builds.filter((b) => b.pcbBatchId === batch.id) : [];

  return (
    <Dialog.Root open={Boolean(batch)} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Content maxWidth="660px">
        <Dialog.Title size="4">关联焊接记录</Dialog.Title>
        {batch ? (
          <Dialog.Description size="2" color="gray" mb="3">
            {batch.projectName} · <Code variant="ghost">{batch.revision}</Code>
          </Dialog.Description>
        ) : null}

        {related.length === 0 ? (
          <Text size="2" color="gray">
            该 PCB 批次暂无关联的焊接记录。
          </Text>
        ) : (
          <Box style={{ maxHeight: 360, overflow: 'auto' }}>
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>创建日期</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>状态</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">板数</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>固件</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">结算总成本</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">操作</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {related.map((b) => (
                  <Table.Row key={b.id}>
                    <Table.Cell className="tabular-nums">{formatDate(b.createdAt)}</Table.Cell>
                    <Table.Cell>
                      <Badge size="1" variant="soft" color={BUILD_STATUS_META[b.status].color}>
                        {BUILD_STATUS_META[b.status].label}
                      </Badge>
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {b.boardQty}
                    </Table.Cell>
                    <Table.Cell>
                      <Code variant="ghost">{b.firmwareVersion ?? '-'}</Code>
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {b.settledTotalCost !== null ? formatMoney(b.settledTotalCost) : '-'}
                    </Table.Cell>
                    <Table.Cell align="right">
                      <Button asChild size="1" variant="outline" color="gray">
                        <Link href={`/builds?buildId=${b.id}`}>查看</Link>
                      </Button>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </Box>
        )}

        <Flex justify="end" mt="3">
          <Button variant="soft" color="gray" size="2" onClick={onClose}>
            关闭
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
