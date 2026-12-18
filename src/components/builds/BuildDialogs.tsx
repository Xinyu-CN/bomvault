'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Checkbox,
  Code,
  Dialog,
  Flex,
  Select,
  Separator,
  Table,
  Text,
  TextArea,
  TextField,
} from '@radix-ui/themes';
import { CheckIcon, Cross2Icon, ExclamationTriangleIcon, PlusIcon } from '@radix-ui/react-icons';
import { inputQuantity } from '@/components/inputs';
import { apiFetch } from '@/components/api';
import { formatMoney, formatUnitCost } from '@/components/format';
import type {
  BomUploadDto,
  BuildRecordDto,
  PcbBatchDto,
  ProjectDto,
} from '@/types/domain';

export function CreateBuildDialog({
  projects,
  pcbBatches,
  boms,
  onCreated,
}: {
  projects: ProjectDto[];
  pcbBatches: PcbBatchDto[];
  boms: BomUploadDto[];
  onCreated: (build: BuildRecordDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [pcbBatchId, setPcbBatchId] = useState('');
  const [bomUploadId, setBomUploadId] = useState('');
  const [boardQty, setBoardQty] = useState('1');
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const effectiveProjectId = projects.find((p) => p.id === projectId)?.id ?? projects[0]?.id ?? '';
  const projectPcbs = pcbBatches.filter(
    (p) => p.projectId === effectiveProjectId && p.unassembledQty > 0,
  );
  const projectBoms = boms.filter((b) => b.projectId === effectiveProjectId);

  const pcb = projectPcbs.find((p) => p.id === pcbBatchId) ?? projectPcbs[0];
  const bom = projectBoms.find((b) => b.id === bomUploadId) ?? projectBoms[0];

  async function handleSubmit() {
    if (!effectiveProjectId || !pcb || !bom) {
      setError('请选择项目、可用未焊 PCB 批次及 BOM');
      return;
    }
    const qty = inputQuantity(boardQty);
    if (!(qty > 0 && qty <= pcb.unassembledQty)) {
      setError(`焊接板数必须是 1 至 ${pcb.unassembledQty} 之间的整数`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const created = await apiFetch<BuildRecordDto>('/api/builds', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: effectiveProjectId,
          pcbBatchId: pcb.id,
          bomUploadId: bom.id,
          boardQty: qty,
          firmwareVersion: firmwareVersion.trim() || undefined,
        }),
      });
      setOpen(false);
      onCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建焊接任务失败');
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
          setProjectId((prev) => prev || projects[0]?.id || '');
          setBoardQty('1');
          setFirmwareVersion('');
          setError(null);
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" highContrast>
          <PlusIcon />
          新建焊接任务
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="460px">
        <Dialog.Title size="4">新建焊接任务</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          绑定项目、未焊接 PCB 批次与已选型 BOM，生成交互式配料清单。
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

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              硬件项目
            </Text>
            <Select.Root size="2" value={effectiveProjectId} disabled={!projects.length} onValueChange={setProjectId}>
              <Select.Trigger placeholder={projects.length ? '选择项目' : '请先创建项目'} />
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
              未焊接 PCB 批次
            </Text>
            <Select.Root
              size="2"
              value={pcb?.id ?? ''}
              onValueChange={setPcbBatchId}
              disabled={projectPcbs.length === 0}
            >
              <Select.Trigger placeholder="该项目暂无可用 PCB" />
              <Select.Content>
                {projectPcbs.map((p) => (
                  <Select.Item key={p.id} value={p.id}>
                    {p.revision} · 余 {p.unassembledQty} 片 · 单片 {formatMoney(p.unitCost)}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              已选型 BOM
            </Text>
            <Select.Root
              size="2"
              value={bom?.id ?? ''}
              onValueChange={setBomUploadId}
              disabled={projectBoms.length === 0}
            >
              <Select.Trigger placeholder="该项目暂无 BOM" />
              <Select.Content>
                {projectBoms.map((b) => (
                  <Select.Item key={b.id} value={b.id}>
                    {b.name} ({b.lineCount} 行)
                  </Select.Item>
                ))}
              </Select.Content>
            </Select.Root>
          </Flex>

          <Flex gap="2">
            <Flex direction="column" gap="1" style={{ width: 120 }}>
              <Text size="1" weight="medium">
                焊接板数
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="1"
                max={pcb?.unassembledQty}
                value={boardQty}
                onChange={(e) => setBoardQty(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1" style={{ flex: 1 }}>
              <Text size="1" weight="medium">
                初始固件版本（可选）
              </Text>
              <TextField.Root
                size="2"
                placeholder="v0.1.0"
                value={firmwareVersion}
                onChange={(e) => setFirmwareVersion(e.target.value)}
              />
            </Flex>
          </Flex>

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button
              size="2"
              highContrast
              onClick={() => void handleSubmit()}
              disabled={submitting || !pcb || !bom}
            >
              {submitting ? '创建中...' : '创建任务'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function SettleSuccessDialog({
  build,
  disabled,
  onSettled,
}: {
  build: BuildRecordDto;
  disabled: boolean;
  onSettled: (updated: BuildRecordDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [firmwareVersion, setFirmwareVersion] = useState('');
  const [testNotes, setTestNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const items = build.items ?? [];
  const estBomCost = items.reduce((sum, i) => sum + i.actualQty * i.unitCostSnapshot, 0);

  async function handleConfirm() {
    setSubmitting(true);
    setError(null);
    try {
      const updated = await apiFetch<BuildRecordDto>(`/api/builds/${build.id}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outcome: 'COMPLETED_SUCCESS',
          firmwareVersion: firmwareVersion.trim() || undefined,
          testNotes: testNotes.trim() || undefined,
        }),
      });
      setOpen(false);
      onSettled(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '结算失败');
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
          setFirmwareVersion(build.firmwareVersion ?? '');
          setTestNotes(build.testNotes ?? '');
          setError(null);
        }
      }}
    >
      <Dialog.Trigger>
        <Button size="2" highContrast disabled={disabled}>
          <CheckIcon />
          焊接成功（产出成品）
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="460px">
        <Dialog.Title size="4">确认焊接成功并结算库存</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          事务扣减 {items.length} 种物料的实际消耗库存，并将 {build.boardQty} 片 PCB（{build.pcbRevision}）由未焊归档转为成品。
        </Dialog.Description>

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          <Flex justify="between" className="tabular-nums">
            <Text size="2" color="gray">
              预计扣减 BOM 成本合计
            </Text>
            <Text size="2" weight="bold">
              {formatMoney(estBomCost, 4)}
            </Text>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              烧录固件版本（留空保留原值）
            </Text>
            <TextField.Root
              size="2"
              placeholder="例如 foc-fw-v1.0.2"
              value={firmwareVersion}
              onChange={(e) => setFirmwareVersion(e.target.value)}
            />
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              测试备注 / 成品编号（留空保留原值）
            </Text>
            <TextArea
              size="2"
              rows={3}
              placeholder="例如 SN-001，上电 24V 空载电流 32mA，CAN 通信正常"
              value={testNotes}
              onChange={(e) => setTestNotes(e.target.value)}
            />
          </Flex>

          <Flex justify="end" gap="2" mt="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleConfirm()} disabled={submitting}>
              {submitting ? '结算中...' : '确认产出成品'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function SettleScrapDialog({
  build,
  disabled,
  onSettled,
}: {
  build: BuildRecordDto;
  disabled: boolean;
  onSettled: (updated: BuildRecordDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [scrapReason, setScrapReason] = useState('');
  const [testNotes, setTestNotes] = useState('');
  const [salvageMap, setSalvageMap] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sort high-value items first so expensive ICs appear at the top for quick salvage.
  const sortedItems = [...(build.items ?? [])].sort(
    (a, b) => b.unitCostSnapshot - a.unitCostSnapshot || a.sku.localeCompare(b.sku),
  );

  useEffect(() => {
    if (!open) return;
    const init: Record<string, string> = {};
    for (const item of build.items ?? []) {
      init[item.id] = String(item.salvagedQty);
    }
    setSalvageMap(init);
    setScrapReason('');
    setTestNotes(build.testNotes ?? '');
    setError(null);
  }, [open, build]);

  const salvageQty = (item: (typeof sortedItems)[number]) =>
    inputQuantity(salvageMap[item.id] ?? String(item.salvagedQty));
  const invalidItem = sortedItems.find((item) => !(salvageQty(item) <= item.actualQty));
  const grossBomCost = sortedItems.reduce((s, i) => s + i.actualQty * i.unitCostSnapshot, 0);
  const salvagedValue = invalidItem ? NaN : sortedItems.reduce(
    (s, i) => s + salvageQty(i) * i.unitCostSnapshot,
    0,
  );
  const netBomScrap = Math.max(0, grossBomCost - salvagedValue);

  async function handleConfirm() {
    if (invalidItem) {
      setError(`${invalidItem.sku} 回收数必须是 0 至 ${invalidItem.actualQty} 之间的整数`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const salvageItems = sortedItems.map((i) => ({
        itemId: i.id,
        salvagedQty: salvageQty(i),
      }));
      const updated = await apiFetch<BuildRecordDto>(`/api/builds/${build.id}/settle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outcome: 'COMPLETED_SCRAPPED',
          scrapReason: scrapReason.trim() || undefined,
          testNotes: testNotes.trim() || undefined,
          salvageItems,
        }),
      });
      setOpen(false);
      onSettled(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : '报废结算失败');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !submitting && setOpen(next)}>
      <Dialog.Trigger>
        <Button size="2" variant="outline" color="red" disabled={disabled}>
          <Cross2Icon />
          焊接报废（连带报废 / 拆件回收）
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="720px">
        <Dialog.Title size="4">焊接报废结算与高价件拆件回收</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          填写报废原因，并对可风枪拆下复用的高价芯片/模块勾选拆件回收数量；未回收物料与 {build.boardQty} 片 PCB 将计入报废损耗。
        </Dialog.Description>

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              报废原因
            </Text>
            <TextField.Root
              size="2"
              placeholder="例如 电源芯片反焊烧毁 / 过孔连锡无法修复"
              value={scrapReason}
              onChange={(e) => setScrapReason(e.target.value)}
            />
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              拆件回收清单（按单价降序排列）
            </Text>
            <Box style={{ maxHeight: 260, overflow: 'auto' }}>
              <Table.Root variant="surface" size="1">
                <Table.Header>
                  <Table.Row>
                    <Table.ColumnHeaderCell>回收</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>编码</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell>名称</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell align="right">实际消耗</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell align="right">单价</Table.ColumnHeaderCell>
                    <Table.ColumnHeaderCell align="right">拆下回收数</Table.ColumnHeaderCell>
                  </Table.Row>
                </Table.Header>
                <Table.Body>
                  {sortedItems.map((item) => {
                    const qty = salvageMap[item.id] ?? String(item.salvagedQty);
                    return (
                      <Table.Row key={item.id}>
                        <Table.Cell>
                          <Checkbox
                            highContrast
                            checked={inputQuantity(qty) > 0}
                            disabled={!item.actualQty}
                            onCheckedChange={(checked) => {
                              setSalvageMap((prev) => ({
                                ...prev,
                                [item.id]: checked ? String(item.actualQty) : '0',
                              }));
                            }}
                          />
                        </Table.Cell>
                        <Table.Cell>
                          <Code variant="ghost">{item.sku}</Code>
                        </Table.Cell>
                        <Table.Cell>{item.name}</Table.Cell>
                        <Table.Cell align="right" className="tabular-nums">
                          {item.actualQty}
                        </Table.Cell>
                        <Table.Cell align="right" className="tabular-nums">
                          {formatUnitCost(item.unitCostSnapshot)}
                        </Table.Cell>
                        <Table.Cell align="right">
                          <TextField.Root
                            size="1"
                            type="number"
                            min="0"
                            max={String(item.actualQty)}
                            style={{ width: 72, marginLeft: 'auto' }}
                            value={qty}
                            onChange={(e) => {
                              const value = e.target.value;
                              setSalvageMap((prev) => ({ ...prev, [item.id]: value }));
                            }}
                          />
                        </Table.Cell>
                      </Table.Row>
                    );
                  })}
                </Table.Body>
              </Table.Root>
            </Box>
          </Flex>

          <Separator size="4" />
          <Flex justify="between" align="center" wrap="wrap" gap="2" className="tabular-nums">
            <Flex gap="4" wrap="wrap">
              <Text size="2" color="gray">
                总耗料：{formatMoney(grossBomCost, 4)}
              </Text>
              <Text size="2" weight="medium">
                拆件回收：-{formatMoney(salvagedValue, 4)}
              </Text>
              <Badge size="2" color="red" variant="soft">
                净报废 BOM：{formatMoney(netBomScrap, 4)}
              </Badge>
            </Flex>
          </Flex>

          <TextField.Root
            size="2"
            placeholder="补充排查记录（可选）"
            value={testNotes}
            onChange={(e) => setTestNotes(e.target.value)}
          />

          <Flex justify="end" gap="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" color="red" onClick={() => void handleConfirm()} disabled={submitting}>
              {submitting ? '结算中...' : '确认报废结算'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
