'use client';

import { useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Code,
  Dialog,
  Flex,
  Grid,
  Spinner,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon } from '@radix-ui/react-icons';
import { inputNumber, inputQuantity } from '@/components/inputs';
import { apiFetch } from '@/components/api';
import {
  formatDateTime,
  formatMoney,
  formatUnitCost,
  TX_TYPE_META,
} from '@/components/format';
import {
  PASSIVE_CATEGORIES,
  type AdjustStockResult,
  type ComponentDto,
  type InventoryTransactionDto,
  type PurchaseOrderDto,
} from '@/types/domain';

export function EditComponentDialog({
  component,
  onClose,
  onSaved,
}: {
  component: ComponentDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState('');
  const [brand, setBrand] = useState('');
  const [footprint, setFootprint] = useState('');
  const [tolerancePct, setTolerancePct] = useState('');
  const [voltageRatingV, setVoltageRatingV] = useState('');
  const [dielectric, setDielectric] = useState('');
  const [storageLocation, setStorageLocation] = useState('');
  const [minStockAlert, setMinStockAlert] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!component) return;
    setName(component.name);
    setBrand(component.brand ?? '');
    setFootprint(component.footprint ?? '');
    setTolerancePct(component.tolerancePct !== null ? String(component.tolerancePct) : '');
    setVoltageRatingV(component.voltageRatingV !== null ? String(component.voltageRatingV) : '');
    setDielectric(component.dielectric ?? '');
    setStorageLocation(component.storageLocation ?? '');
    setMinStockAlert(String(component.minStockAlert));
    setNotes(component.notes ?? '');
    setError(null);
  }, [component]);

  const isPassive = component ? PASSIVE_CATEGORIES.includes(component.category) : false;

  async function handleSave() {
    if (!component) return;
    const threshold = inputQuantity(minStockAlert);
    if (!name.trim()) return setError('请填写元器件名称');
    if (Number.isNaN(threshold)) return setError('预警阈值必须为非负整数');

    let parsedTolerance: number | null | undefined;
    let parsedVoltage: number | null | undefined;
    if (isPassive) {
      if (tolerancePct.trim() === '') {
        parsedTolerance = null;
      } else {
        const v = inputNumber(tolerancePct);
        if (!(v > 0) || v > 100) return setError('精度必须为 0 到 100 之间的正数');
        parsedTolerance = v;
      }
      if (voltageRatingV.trim() === '') {
        parsedVoltage = null;
      } else {
        const v = inputNumber(voltageRatingV);
        if (!(v > 0) || v > 100000) return setError('耐压必须为正数 (V)');
        parsedVoltage = v;
      }
    }

    setSaving(true);
    setError(null);
    try {
      await apiFetch<ComponentDto>(`/api/components/${component.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          brand: brand.trim() || null,
          footprint: footprint.trim() || null,
          ...(isPassive
            ? {
                tolerancePct: parsedTolerance,
                voltageRatingV: parsedVoltage,
                dielectric: dielectric.trim() || null,
              }
            : {}),
          storageLocation: storageLocation.trim() || null,
          minStockAlert: threshold,
          notes: notes.trim() || null,
        }),
      });
      onClose();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog.Root open={Boolean(component)} onOpenChange={(o) => !o && !saving && onClose()}>
      <Dialog.Content maxWidth="440px">
        <Dialog.Title size="4">编辑元器件信息</Dialog.Title>
        {component ? (
          <Dialog.Description size="2" color="gray" mb="3">
            <Code variant="ghost">{component.sku}</Code>
          </Dialog.Description>
        ) : null}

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
              名称 / 型号
            </Text>
            <TextField.Root size="2" value={name} onChange={(e) => setName(e.target.value)} />
          </Flex>
          <Flex gap="2">
            <Flex direction="column" gap="1" style={{ flex: 1 }}>
              <Text size="1" weight="medium">
                品牌
              </Text>
              <TextField.Root size="2" value={brand} onChange={(e) => setBrand(e.target.value)} />
            </Flex>
            <Flex direction="column" gap="1" style={{ width: 130 }}>
              <Text size="1" weight="medium">
                封装
              </Text>
              <TextField.Root
                size="2"
                placeholder="例如 0603"
                value={footprint}
                onChange={(e) => setFootprint(e.target.value)}
              />
            </Flex>
          </Flex>
          {isPassive ? (
            <Grid columns="3" gap="2">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  精度 (±%)
                </Text>
                <TextField.Root
                  size="2"
                  type="number"
                  step="0.1"
                  min="0"
                  placeholder="1"
                  value={tolerancePct}
                  onChange={(e) => setTolerancePct(e.target.value)}
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  耐压 (V)
                </Text>
                <TextField.Root
                  size="2"
                  type="number"
                  step="0.1"
                  min="0"
                  placeholder="16"
                  value={voltageRatingV}
                  onChange={(e) => setVoltageRatingV(e.target.value)}
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  介质材质
                </Text>
                <TextField.Root
                  size="2"
                  placeholder="X7R / C0G"
                  value={dielectric}
                  onChange={(e) => setDielectric(e.target.value)}
                />
              </Flex>
            </Grid>
          ) : null}
          <Flex gap="2">
            <Flex direction="column" gap="1" style={{ flex: 1 }}>
              <Text size="1" weight="medium">
                物理库位
              </Text>
              <TextField.Root
                size="2"
                placeholder="例如 A1-01"
                value={storageLocation}
                onChange={(e) => setStorageLocation(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1" style={{ width: 140 }}>
              <Text size="1" weight="medium">
                低库存预警阈值
              </Text>
              <TextField.Root
                size="2"
                type="number"
                min="0"
                value={minStockAlert}
                onChange={(e) => setMinStockAlert(e.target.value)}
              />
            </Flex>
          </Flex>
          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              备注
            </Text>
            <TextField.Root size="2" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Flex>

          <Flex justify="end" gap="2" mt="2">
            <Button variant="outline" color="gray" size="2" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button size="2" highContrast onClick={() => void handleSave()} disabled={saving}>
              {saving ? '保存中...' : '保存'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function AdjustStockDialog({
  component,
  onClose,
  onSaved,
}: {
  component: ComponentDto | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [newQty, setNewQty] = useState('0');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!component) return;
    setNewQty(String(component.stockQty));
    setNotes('');
    setError(null);
  }, [component]);

  const parsedQty = inputQuantity(newQty);
  const delta = component && !Number.isNaN(parsedQty) ? parsedQty - component.stockQty : 0;

  async function handleSubmit() {
    if (!component) return;
    if (!Number.isInteger(parsedQty) || parsedQty < 0) {
      setError('盘点后库存必须为非负整数');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await apiFetch<AdjustStockResult>(`/api/components/${component.id}/adjust`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          newQty: parsedQty,
          notes: notes.trim() || undefined,
        }),
      });
      onClose();
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : '盘点失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog.Root open={Boolean(component)} onOpenChange={(o) => !o && !saving && onClose()}>
      <Dialog.Content maxWidth="400px">
        <Dialog.Title size="4">手动盘点调整库存</Dialog.Title>
        {component ? (
          <Dialog.Description size="2" color="gray" mb="3">
            <Code variant="ghost">{component.sku}</Code> · {component.name}
          </Dialog.Description>
        ) : null}

        <Flex direction="column" gap="3">
          {error ? (
            <Callout.Root color="red" size="1">
              <Callout.Icon>
                <ExclamationTriangleIcon />
              </Callout.Icon>
              <Callout.Text>{error}</Callout.Text>
            </Callout.Root>
          ) : null}

          <Flex justify="between" align="center" className="tabular-nums">
            <Text size="2" color="gray">
              当前账面库存
            </Text>
            <Code variant="soft">{component?.stockQty ?? 0}</Code>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              盘点后实际库存
            </Text>
            <TextField.Root
              size="2"
              type="number"
              min="0"
              value={newQty}
              onChange={(e) => setNewQty(e.target.value)}
            />
          </Flex>

          <Flex justify="between" align="center" className="tabular-nums">
            <Text size="2" color="gray">
              本次调整差值
            </Text>
            <Badge
              size="1"
              variant="soft"
              color={delta > 0 ? 'green' : delta < 0 ? 'red' : 'gray'}
            >
              {delta > 0 ? `+${delta}` : delta}
            </Badge>
          </Flex>

          <Flex direction="column" gap="1">
            <Text size="1" weight="medium">
              盘点原因 / 备注
            </Text>
            <TextField.Root
              size="2"
              placeholder="例如 料盘实物清点盘亏"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Flex>

          <Flex justify="end" gap="2" mt="2">
            <Button variant="outline" color="gray" size="2" onClick={onClose} disabled={saving}>
              取消
            </Button>
            <Button size="2" highContrast onClick={() => void handleSubmit()} disabled={saving}>
              {saving ? '提交中...' : '确认调整'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

export function TransactionsDialog({
  component,
  onClose,
}: {
  component: ComponentDto | null;
  onClose: () => void;
}) {
  const [txs, setTxs] = useState<InventoryTransactionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!component) return;
    let active = true;
    setTxs([]);
    setLoading(true);
    setError(null);
    apiFetch<InventoryTransactionDto[]>(`/api/components/${component.id}/transactions`)
      .then((rows) => {
        if (active) setTxs(rows);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : '加载流水失败');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [component]);

  return (
    <Dialog.Root open={Boolean(component)} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Content maxWidth="680px">
        <Dialog.Title size="4">库存追溯流水</Dialog.Title>
        {component ? (
          <Dialog.Description size="2" color="gray" mb="3">
            <Code variant="ghost">{component.sku}</Code> · {component.name}（当前库存{' '}
            <span className="tabular-nums">{component.stockQty}</span>）
          </Dialog.Description>
        ) : null}

        {error ? (
          <Callout.Root color="red" size="1" mb="3">
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        ) : null}

        {loading ? (
          <Flex align="center" gap="2" py="4">
            <Spinner />
            <Text size="2" color="gray">
              加载中...
            </Text>
          </Flex>
        ) : error ? null : txs.length === 0 ? (
          <Text size="2" color="gray">
            暂无库存变动流水。
          </Text>
        ) : (
          <Box style={{ maxHeight: 360, overflow: 'auto' }}>
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>时间</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>类型</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">数量变化</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">单价快照</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>关联单据 / 备注</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {txs.map((tx) => {
                  const meta = TX_TYPE_META[tx.type];
                  return (
                    <Table.Row key={tx.id}>
                      <Table.Cell className="tabular-nums">{formatDateTime(tx.createdAt)}</Table.Cell>
                      <Table.Cell>
                        <Badge size="1" variant="soft" color={meta.color}>
                          {meta.label}
                        </Badge>
                      </Table.Cell>
                      <Table.Cell align="right" className="tabular-nums">
                        <Text color={tx.quantityDelta > 0 ? 'green' : 'red'} weight="medium">
                          {tx.quantityDelta > 0 ? `+${tx.quantityDelta}` : tx.quantityDelta}
                        </Text>
                      </Table.Cell>
                      <Table.Cell align="right" className="tabular-nums">
                        {formatUnitCost(tx.unitCostSnapshot)}
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="1" color="gray">
                          {tx.notes || tx.referenceType || '-'}
                        </Text>
                      </Table.Cell>
                    </Table.Row>
                  );
                })}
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

export function OrderDetailDialog({
  order,
  onClose,
}: {
  order: PurchaseOrderDto | null;
  onClose: () => void;
}) {
  return (
    <Dialog.Root open={Boolean(order)} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Content maxWidth="780px">
        <Dialog.Title size="4">订单成本摊销明细</Dialog.Title>
        {order ? (
          <Dialog.Description size="2" color="gray" mb="3">
            订单号 <Code variant="ghost">{order.orderNumber}</Code> · 货品小计{' '}
            <span className="tabular-nums">{formatMoney(order.subtotal, 3)}</span> · 运费{' '}
            <span className="tabular-nums">{formatMoney(order.shippingFee)}</span> · 优惠{' '}
            <span className="tabular-nums">-{formatMoney(order.discountAmount)}</span> · 实付{' '}
            <span className="tabular-nums">{formatMoney(order.totalPaid, 3)}</span>
          </Dialog.Description>
        ) : null}

        {order ? (
          <Box style={{ maxHeight: 380, overflow: 'auto' }}>
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>编码</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>物料名称</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">数量</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">摊销前单价</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">摊销后单价</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">原始小计</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell align="right">摊销后小计</Table.ColumnHeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {order.items.map((item) => (
                  <Table.Row key={item.id}>
                    <Table.Cell>
                      <Code variant="ghost">{item.sku}</Code>
                    </Table.Cell>
                    <Table.Cell>{item.name}</Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {item.quantity}
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {formatUnitCost(item.rawUnitPrice)}
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      <Text weight="medium">{formatUnitCost(item.allocatedUnitCost)}</Text>
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {formatMoney(item.rawLineTotal, 3)}
                    </Table.Cell>
                    <Table.Cell align="right" className="tabular-nums">
                      {formatMoney(item.allocatedLineTotal, 3)}
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </Box>
        ) : null}

        <Flex justify="end" mt="3">
          <Button variant="soft" color="gray" size="2" onClick={onClose}>
            关闭
          </Button>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
