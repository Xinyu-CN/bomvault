'use client';

import { useState } from 'react';
import {
  AlertDialog,
  Box,
  Button,
  Callout,
  Code,
  Dialog,
  Flex,
  Separator,
  Text,
} from '@radix-ui/themes';
import { DownloadIcon, ExclamationTriangleIcon, UploadIcon } from '@radix-ui/react-icons';
import type { BackupPayload, RestoreBackupResult } from '@/types/domain';
import { backupPayloadSchema } from '@/lib/backup';
import { apiFetch, downloadTextFile, fetchAttachment } from './api';

export function BackupDialog() {
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [pendingPayload, setPendingPayload] = useState<BackupPayload | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleExport() {
    setExporting(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const text = await fetchAttachment('/api/backup', 'application/json');
      const stamp = new Date().toISOString().slice(0, 10);
      downloadTextFile(text, `benchstock-backup-${stamp}.json`, 'application/json;charset=utf-8');
      setStatusMessage(`已导出备份文件 benchstock-backup-${stamp}.json`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(false);
    }
  }

  async function handleFileSelect(file: File | null) {
    setErrorMessage(null);
    setStatusMessage(null);
    setPendingPayload(null);
    setPendingFileName('');
    if (!file) return;
    setReading(true);
    try {
      const parsed = backupPayloadSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw new Error('备份文件格式无效或缺少数据表');
      setPendingPayload(parsed.data);
      setPendingFileName(file.name);
    } catch (err) {
      setErrorMessage(err instanceof SyntaxError ? '备份文件不是有效的 JSON' : err instanceof Error ? err.message : '读取备份失败');
    } finally {
      setReading(false);
    }
  }

  async function handleConfirmRestore() {
    if (!pendingPayload) return;
    setRestoring(true);
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      const res = await apiFetch<RestoreBackupResult>('/api/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pendingPayload),
      });
      const totalRows = Object.values(res.restored).reduce((sum, n) => sum + n, 0);
      setStatusMessage(`恢复完成，共写入 ${totalRows} 条记录。即将刷新页面数据。`);
      setPendingPayload(null);
      setPendingFileName('');
      setConfirmOpen(false);
      setTimeout(() => {
        window.location.reload();
      }, 600);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : '恢复失败');
      setConfirmOpen(false);
    } finally {
      setRestoring(false);
    }
  }

  const tableSummary = pendingPayload
    ? Object.entries(pendingPayload.tables)
        .map(([k, rows]) => `${k}: ${rows.length}`)
        .join(', ')
    : '';

  return (
    <>
      <Dialog.Root open={open} onOpenChange={(next) => {
        if (restoring || reading || exporting) return;
        setOpen(next);
        if (!next) {
          setPendingPayload(null);
          setPendingFileName('');
          setErrorMessage(null);
          setStatusMessage(null);
        }
      }}>
        <Dialog.Trigger>
          <Button
            variant="ghost"
            color="gray"
            size="2"
            style={{
              justifyContent: 'flex-start',
              width: '100%',
              boxSizing: 'border-box',
              margin: 0,
              paddingInline: 10,
              paddingBlock: 0,
              height: 32,
            }}
          >
            <DownloadIcon />
            数据备份 / 恢复
          </Button>
        </Dialog.Trigger>
        <Dialog.Content maxWidth="480px">
          <Dialog.Title size="4">数据备份与恢复</Dialog.Title>
          <Dialog.Description size="2" color="gray" mb="3">
            整库 SQLite 数据以 JSON 格式导出与事务级覆盖恢复。
          </Dialog.Description>

          <Flex direction="column" gap="3">
            {errorMessage ? (
              <Callout.Root color="red" size="1">
                <Callout.Icon>
                  <ExclamationTriangleIcon />
                </Callout.Icon>
                <Callout.Text>{errorMessage}</Callout.Text>
              </Callout.Root>
            ) : null}

            {statusMessage ? (
              <Callout.Root color="green" size="1">
                <Callout.Text>{statusMessage}</Callout.Text>
              </Callout.Root>
            ) : null}

            <Flex align="center" justify="between" gap="3">
              <Box>
                <Text as="div" size="2" weight="medium">
                  导出整库 JSON
                </Text>
                <Text as="div" size="1" color="gray">
                  包含采购单、元器件、库存流水、项目、PCB、BOM 与焊接记录
                </Text>
              </Box>
              <Button size="2" variant="soft" onClick={handleExport} disabled={exporting || restoring}>
                <DownloadIcon />
                {exporting ? '导出中...' : '下载备份'}
              </Button>
            </Flex>

            <Separator size="4" />

            <Flex direction="column" gap="2">
              <Text size="2" weight="medium">
                从备份文件恢复
              </Text>
              <Text size="1" color="gray">
                选择此前导出的 <Code variant="ghost">.json</Code> 备份文件，恢复将清空当前数据库并以事务写入。
              </Text>
              <input
                type="file"
                accept=".json,application/json"
                disabled={reading || restoring}
                onChange={(e) => handleFileSelect(e.target.files?.[0] ?? null)}
              />
              {pendingPayload ? (
                <Box p="2" style={{ border: '1px solid var(--gray-a5)', borderRadius: 'var(--radius-2)' }}>
                  <Text as="div" size="1" weight="medium">
                    已解析：{pendingFileName}（导出时间 {pendingPayload.exportedAt.slice(0, 19)}）
                  </Text>
                  <Text as="div" size="1" color="gray" mt="1">
                    {tableSummary}
                  </Text>
                </Box>
              ) : null}
              <Flex justify="end" gap="2" mt="2">
                <Dialog.Close>
                  <Button variant="soft" color="gray" size="2">
                    关闭
                  </Button>
                </Dialog.Close>
                <Button
                  color="red"
                  size="2"
                  disabled={!pendingPayload || restoring || reading || exporting}
                  onClick={() => setConfirmOpen(true)}
                >
                  <UploadIcon />
                  执行恢复
                </Button>
              </Flex>
            </Flex>
          </Flex>
        </Dialog.Content>
      </Dialog.Root>

      <AlertDialog.Root open={confirmOpen} onOpenChange={(next) => !restoring && setConfirmOpen(next)}>
        <AlertDialog.Content maxWidth="420px">
          <AlertDialog.Title size="4">确认覆盖当前数据库</AlertDialog.Title>
          <AlertDialog.Description size="2">
            此操作将清空当前所有元器件、订单、BOM、PCB 与焊接记录，并完整替换为备份文件{' '}
            <Code variant="ghost">{pendingFileName}</Code> 的数据。此操作不可撤销。
          </AlertDialog.Description>
          <Flex gap="2" mt="4" justify="end">
            <AlertDialog.Cancel>
              <Button variant="soft" color="gray" size="2">
                取消
              </Button>
            </AlertDialog.Cancel>
            <Button color="red" size="2" onClick={handleConfirmRestore} disabled={restoring}>
              {restoring ? '恢复中...' : '确认覆盖恢复'}
            </Button>
          </Flex>
        </AlertDialog.Content>
      </AlertDialog.Root>
    </>
  );
}
