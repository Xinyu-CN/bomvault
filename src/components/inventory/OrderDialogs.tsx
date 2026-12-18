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
  IconButton,
  Select,
  Separator,
  Table,
  Text,
  TextField,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon, PlusIcon, TrashIcon, UploadIcon } from '@radix-ui/react-icons';
import { generateInternalSku, normalizeFootprint } from '@/lib/parsers/components';
import { inputNumber, inputQuantity, localDate, optionalFee } from '@/components/inputs';
import { apiFetch, readFileForUpload } from '@/components/api';
import {
  CATEGORY_LABELS,
  CHANNEL_LABELS,
  formatMoney,
  formatUnitCost,
} from '@/components/format';
import {
  COMPONENT_CATEGORIES,
  ORDER_CHANNELS,
  type ComponentCategory,
  type ImportJlcOrderRequest,
  type ImportOrderResult,
  type OrderChannel,
  type PurchaseOrderDto,
} from '@/types/domain';

interface LcscPreviewResult {
  orderNumber: string | null;
  orderDate: string | null;
  shippingFee: number;
  discountAmount: number;
  subtotal: number;
  totalPaid: number;
  warnings: string[];
  items: Array<{
    lcscPart: string | null;
    name: string;
    brand: string | null;
    category: ComponentCategory;
    footprint: string | null;
    quantity: number;
    rawUnitPrice: number;
    rawLineTotal: number;
    allocatedLineTotal: number;
    allocatedUnitCost: number;
  }>;
}

export function LcscImportDialog({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [fileData, setFileData] = useState<{
    content: string;
    encoding: 'text' | 'base64';
    fileName: string;
  } | null>(null);
  const [orderNumber, setOrderNumber] = useState('');
  const [orderDate, setOrderDate] = useState('');
  const [shippingFee, setShippingFee] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [preview, setPreview] = useState<LcscPreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setFileData(null);
    setOrderNumber('');
    setOrderDate('');
    setShippingFee('');
    setDiscountAmount('');
    setPreview(null);
    setError(null);
  }

  async function handleFileChange(file: File | null) {
    if (fileData) reset();
    setError(null);
    if (!file) return;
    setLoading(true);
    try {
      setFileData(await readFileForUpload(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : '读取文件失败');
    } finally {
      setLoading(false);
    }
  }

  async function submit(previewOnly: boolean) {
    if (!fileData || loading) return;
    setLoading(true);
    setError(null);
    try {
      const body: ImportJlcOrderRequest = {
        ...fileData,
        orderNumber: orderNumber.trim() || undefined,
        orderDate: orderDate || undefined,
        shippingFee: optionalFee(shippingFee, '运费'),
        discountAmount: optionalFee(discountAmount, '优惠'),
      };
      const init = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      };
      if (previewOnly) {
        setPreview(null);
        const result = await apiFetch<LcscPreviewResult>('/api/orders/import-jlc?preview=true', init);
        setPreview(result);
        setOrderNumber(result.orderNumber ?? '');
        setOrderDate(result.orderDate?.slice(0, 10) ?? '');
        setShippingFee(String(result.shippingFee));
        setDiscountAmount(String(result.discountAmount));
        return;
      }
      if (!preview) throw new Error('请先核对摊销预览');
      if (!body.orderNumber) throw new Error('请填写订单号');
      if (!body.orderDate || Number.isNaN(Date.parse(body.orderDate))) throw new Error('请填写订单日期');
      await apiFetch<ImportOrderResult>('/api/orders/import-jlc', init);
      setOpen(false);
      reset();
      onImported();
    } catch (err) {
      setError(err instanceof Error ? err.message : previewOnly ? '预览解析失败' : '订单入库失败');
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
        if (!next) reset();
      }}
    >
      <Dialog.Trigger>
        <Button size="2" variant="outline" color="gray">
          <UploadIcon />
          导入立创订单
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="820px">
        <Dialog.Title size="4">导入立创商城订单</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          先选择 CSV 或 XLSX 文件。留空的字段从文件读取，文件中有实付金额时按实付摊销。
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

          <Grid columns={{ initial: '1', sm: '2' }} gap="3">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                订单文件 (CSV / XLSX)
              </Text>
              <input
                type="file"
                accept=".csv,.xlsx"
                disabled={loading}
                onChange={(e) => void handleFileChange(e.target.files?.[0] ?? null)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                订单号
              </Text>
              <TextField.Root
                size="2"
                placeholder="例如 SO2603200001"
                disabled={loading}
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                订单日期
              </Text>
              <TextField.Root
                size="2"
                type="date"
                disabled={loading}
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
              />
            </Flex>
            <Grid columns="2" gap="2">
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  运费 (元)
                </Text>
                <TextField.Root
                  size="2"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={loading}
                  value={shippingFee}
                  onChange={(e) => { setShippingFee(e.target.value); setPreview(null); }}
                />
              </Flex>
              <Flex direction="column" gap="1">
                <Text size="1" weight="medium">
                  优惠 / 满减 (元)
                </Text>
                <TextField.Root
                  size="2"
                  type="number"
                  step="0.01"
                  min="0"
                  disabled={loading}
                  value={discountAmount}
                  onChange={(e) => { setDiscountAmount(e.target.value); setPreview(null); }}
                />
              </Flex>
            </Grid>
          </Grid>

          <Flex justify="between" align="center">
            <Text size="1" color="gray">
              修改运费或优惠后请重新点击“解析与摊销预览”核对单价。
            </Text>
            <Button size="2" variant="outline" color="gray" onClick={() => void submit(true)} disabled={loading || !fileData}>
              {loading ? '解析中...' : '解析与摊销预览'}
            </Button>
          </Flex>

          {preview ? (
            <>
              <Separator size="4" />
              {preview.warnings.length > 0 ? (
                <Callout.Root color="amber" size="1">
                  <Callout.Text>{preview.warnings.join('；')}</Callout.Text>
                </Callout.Root>
              ) : null}

              <Flex gap="4" wrap="wrap" className="tabular-nums">
                <Text size="2">明细行数：{preview.items.length}</Text>
                <Text size="2">货品小计：{formatMoney(preview.subtotal, 3)}</Text>
                <Text size="2">运费：{formatMoney(preview.shippingFee)}</Text>
                <Text size="2">优惠：-{formatMoney(preview.discountAmount)}</Text>
                <Text size="2" weight="bold">
                  摊销后实付：{formatMoney(preview.totalPaid, 3)}
                </Text>
              </Flex>

              <Box style={{ maxHeight: 280, overflow: 'auto' }}>
                <Table.Root variant="surface" size="1">
                  <Table.Header>
                    <Table.Row>
                      <Table.ColumnHeaderCell>立创编号</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>名称</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">数量</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">原始单价</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">摊销单价</Table.ColumnHeaderCell>
                      <Table.ColumnHeaderCell align="right">摊销小计</Table.ColumnHeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {preview.items.map((item, idx) => (
                      <Table.Row key={`${item.lcscPart ?? 'row'}-${idx}`}>
                        <Table.Cell>
                          <Code variant="ghost">{item.lcscPart ?? '-'}</Code>
                        </Table.Cell>
                        <Table.Cell>{item.name}</Table.Cell>
                        <Table.Cell>
                          <Code variant="ghost">{item.footprint ?? '-'}</Code>
                        </Table.Cell>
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
                          {formatMoney(item.allocatedLineTotal, 3)}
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
            <Button size="2" highContrast onClick={() => void submit(false)} disabled={loading || !preview}>
              确认入库
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}

interface ManualRow {
  key: number;
  name: string;
  brand: string;
  category: ComponentCategory;
  footprint: string;
  specText: string;
  quantity: string;
  unitPrice: string;
  storageLocation: string;
}

function emptyRow(key: number): ManualRow {
  return {
    key,
    name: '',
    brand: '',
    category: 'CONN',
    footprint: '',
    specText: '',
    quantity: '10',
    unitPrice: '1.00',
    storageLocation: '',
  };
}

export function ManualOrderDialog({
  existingSkus,
  disabled,
  onCreated,
}: {
  existingSkus: readonly string[];
  disabled: boolean;
  onCreated: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<OrderChannel>('TAOBAO');
  const [orderNumber, setOrderNumber] = useState('');
  const [orderDate, setOrderDate] = useState(localDate);
  const [skuPrefix, setSkuPrefix] = useState('TB');
  const [shippingFee, setShippingFee] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<ManualRow[]>([emptyRow(1)]);
  const [nextKey, setNextKey] = useState(2);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setChannel('TAOBAO');
    setOrderNumber('');
    setOrderDate(localDate());
    setSkuPrefix('TB');
    setShippingFee('0');
    setDiscountAmount('0');
    setNotes('');
    setRows([emptyRow(1)]);
    setNextKey(2);
    setError(null);
  }

  // Preview only. The server assigns the final SKU inside the order transaction.
  const prefix = skuPrefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TB';
  const accumulated = [...existingSkus];
  const previewSkus = rows.map((row) => {
    const sku = generateInternalSku({
      prefix,
      category: row.category,
      footprint: normalizeFootprint(row.footprint),
      existingSkus: accumulated,
    });
    accumulated.push(sku);
    return sku;
  });

  const subtotalMilli = rows.reduce(
    (sum, r) => sum + Math.round(inputQuantity(r.quantity) * inputNumber(r.unitPrice) * 1000),
    0,
  );
  const subtotal = subtotalMilli / 1000;
  const fee = inputNumber(shippingFee || '0');
  const discount = inputNumber(discountAmount || '0');
  const estimatedPaid = (subtotalMilli + Math.round((fee - discount) * 1000)) / 1000;

  function updateRow(key: number, patch: Partial<ManualRow>) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  async function handleSubmit() {
    setError(null);
    if (!orderNumber.trim()) {
      setError('请填写订单号');
      return;
    }
    if (!orderDate || Number.isNaN(Date.parse(orderDate))) return setError('请填写订单日期');
    if (!(fee >= 0 && discount >= 0)) return setError('运费和优惠必须为非负数');
    const items = rows.map((row) => ({
      name: row.name.trim(),
      brand: row.brand.trim() || undefined,
      category: row.category,
      footprint: row.footprint.trim() || undefined,
      specText: row.specText.trim() || undefined,
      quantity: inputQuantity(row.quantity),
      unitPrice: inputNumber(row.unitPrice),
      storageLocation: row.storageLocation.trim() || undefined,
    }));
    for (let i = 0; i < items.length; i++) {
      if (!items[i].name) {
        setError(`第 ${i + 1} 行缺少物料名称`);
        return;
      }
      if (!Number.isInteger(items[i].quantity) || items[i].quantity <= 0) {
        setError(`第 ${i + 1} 行数量必须为正整数`);
        return;
      }
      if (Number.isNaN(items[i].unitPrice) || items[i].unitPrice < 0) {
        setError(`第 ${i + 1} 行单价无效`);
        return;
      }
    }

    if (!Number.isSafeInteger(subtotalMilli) || !Number.isFinite(estimatedPaid)) {
      return setError('订单金额过大');
    }
    if (estimatedPaid < 0) return setError('优惠不能超过货品小计与运费之和');
    setSubmitting(true);
    try {
      await apiFetch<PurchaseOrderDto>(`/api/orders?skuPrefix=${prefix}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel,
          orderNumber: orderNumber.trim(),
          orderDate,
          shippingFee: fee,
          discountAmount: discount,
          notes: notes.trim() || undefined,
          items,
        }),
      });
      setOpen(false);
      reset();
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : '入库失败');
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
        if (!next) reset();
      }}
    >
      <Dialog.Trigger>
        <Button size="2" highContrast disabled={disabled}>
          <PlusIcon />
          淘宝 / 手动入库
        </Button>
      </Dialog.Trigger>

      <Dialog.Content maxWidth="960px">
        <Dialog.Title size="4">淘宝 / 手动采购订单入库</Dialog.Title>
        <Dialog.Description size="2" color="gray" mb="3">
          支持多行物料一次入库，自动生成内部编码并按行金额摊销运费与满减。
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

          <Grid columns={{ initial: '2', md: '6' }} gap="2">
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                渠道
              </Text>
              <Select.Root value={channel} onValueChange={(v) => setChannel(v as OrderChannel)} size="2">
                <Select.Trigger />
                <Select.Content>
                  {ORDER_CHANNELS.map((ch) => (
                    <Select.Item key={ch} value={ch}>
                      {CHANNEL_LABELS[ch]}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select.Root>
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                订单号
              </Text>
              <TextField.Root
                size="2"
                placeholder="TB20260320001"
                value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                日期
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
                自动编码前缀
              </Text>
              <TextField.Root
                size="2"
                placeholder="TB"
                value={skuPrefix}
                onChange={(e) => setSkuPrefix(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                运费 (元)
              </Text>
              <TextField.Root
                size="2"
                type="number"
                step="0.01"
                min="0"
                value={shippingFee}
                onChange={(e) => setShippingFee(e.target.value)}
              />
            </Flex>
            <Flex direction="column" gap="1">
              <Text size="1" weight="medium">
                满减 / 优惠 (元)
              </Text>
              <TextField.Root
                size="2"
                type="number"
                step="0.01"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
              />
            </Flex>
          </Grid>

          <Box style={{ overflowX: 'auto' }}>
            <Table.Root variant="surface" size="1">
              <Table.Header>
                <Table.Row>
                  <Table.ColumnHeaderCell>预览编码</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>分类</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>物料名称 / 型号</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>封装</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>规格参数</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>数量</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>单价</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell>库位</Table.ColumnHeaderCell>
                  <Table.ColumnHeaderCell />
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {rows.map((row, idx) => (
                  <Table.Row key={row.key}>
                    <Table.Cell>
                      <Code size="1" variant="soft">
                        {previewSkus[idx]}
                      </Code>
                    </Table.Cell>
                    <Table.Cell>
                      <Select.Root
                        size="1"
                        value={row.category}
                        onValueChange={(v) => updateRow(row.key, { category: v as ComponentCategory })}
                      >
                        <Select.Trigger />
                        <Select.Content>
                          {COMPONENT_CATEGORIES.map((cat) => (
                            <Select.Item key={cat} value={cat}>
                              {cat} · {CATEGORY_LABELS[cat]}
                            </Select.Item>
                          ))}
                        </Select.Content>
                      </Select.Root>
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        placeholder="JST XH2.54 4P"
                        value={row.name}
                        onChange={(e) => updateRow(row.key, { name: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        placeholder="XH2.54"
                        style={{ width: 84 }}
                        value={row.footprint}
                        onChange={(e) => updateRow(row.key, { footprint: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        placeholder="10k 1%"
                        style={{ width: 110 }}
                        value={row.specText}
                        onChange={(e) => updateRow(row.key, { specText: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        type="number"
                        min="1"
                        style={{ width: 68 }}
                        value={row.quantity}
                        onChange={(e) => updateRow(row.key, { quantity: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        type="number"
                        step="0.0001"
                        min="0"
                        style={{ width: 80 }}
                        value={row.unitPrice}
                        onChange={(e) => updateRow(row.key, { unitPrice: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <TextField.Root
                        size="1"
                        placeholder="C1-02"
                        style={{ width: 76 }}
                        value={row.storageLocation}
                        onChange={(e) => updateRow(row.key, { storageLocation: e.target.value })}
                      />
                    </Table.Cell>
                    <Table.Cell>
                      <IconButton
                        size="1"
                        variant="ghost"
                        color="red"
                        disabled={rows.length <= 1}
                        onClick={() => setRows((prev) => prev.filter((r) => r.key !== row.key))}
                        aria-label="删除行"
                      >
                        <TrashIcon />
                      </IconButton>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Root>
          </Box>

          <Flex align="center" justify="between" wrap="wrap" gap="2">
            <Button
              size="1"
              variant="soft"
              color="gray"
              onClick={() => {
                setRows((prev) => [...prev, emptyRow(nextKey)]);
                setNextKey((k) => k + 1);
              }}
            >
              <PlusIcon />
              添加物料行
            </Button>

            <Flex gap="4" align="center" className="tabular-nums">
              <Text size="2" color="gray">
                货品小计：{formatMoney(subtotal, 3)}
              </Text>
              <Badge size="2" variant="surface" color="gray" highContrast>
                预计实付：{formatMoney(estimatedPaid, 3)}
              </Badge>
            </Flex>
          </Flex>

          <TextField.Root
            size="2"
            placeholder="订单备注（可选）"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          <Flex justify="end" gap="2">
            <Dialog.Close>
              <Button variant="outline" color="gray" size="2">
                取消
              </Button>
            </Dialog.Close>
            <Button size="2" highContrast onClick={() => void handleSubmit()} disabled={submitting}>
              {submitting ? '入库中...' : '确认入库'}
            </Button>
          </Flex>
        </Flex>
      </Dialog.Content>
    </Dialog.Root>
  );
}
