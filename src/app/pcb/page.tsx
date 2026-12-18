'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  Flex,
  Heading,
  IconButton,
  Spinner,
  Table,
  Text,
  Tooltip,
} from '@radix-ui/themes';
import { ExclamationTriangleIcon, ReloadIcon } from '@radix-ui/react-icons';
import { apiFetch } from '@/components/api';
import {
  formatDate,
  formatMoney,
  solderMaskBadgeColor,
} from '@/components/format';
import { PageHeader } from '@/components/PageHeader';
import {
  CreatePcbBatchDialog,
  CreateProjectDialog,
  RelatedBuildsDialog,
  ScrapUnassembledDialog,
} from '@/components/pcb/PcbDialogs';
import type { BuildRecordDto, PcbBatchDto, ProjectDto } from '@/types/domain';

export default function PcbPage() {
  const [projects, setProjects] = useState<ProjectDto[]>([]);
  const [batches, setBatches] = useState<PcbBatchDto[]>([]);
  const [builds, setBuilds] = useState<BuildRecordDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [warnings, setWarnings] = useState<string[]>([]);
  const [scrapBatch, setScrapBatch] = useState<PcbBatchDto | null>(null);
  const [buildsBatch, setBuildsBatch] = useState<PcbBatchDto | null>(null);

  const requestId = useRef(0);
  const loadAll = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const [projRows, pcbRows, buildRows] = await Promise.all([
        apiFetch<ProjectDto[]>('/api/projects'),
        apiFetch<PcbBatchDto[]>('/api/pcbs'),
        apiFetch<BuildRecordDto[]>('/api/builds'),
      ]);
      if (id !== requestId.current) return;
      setProjects(projRows);
      setBatches(pcbRows);
      setBuilds(buildRows);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(err instanceof Error ? err.message : '加载项目与 PCB 数据失败');
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  function handleCreated(messages: string[] = []) {
    setWarnings(messages);
    void loadAll();
  }

  return (
    <Flex direction="column" style={{ flex: 1, minWidth: 0 }}>
      <PageHeader
        title="项目与 PCB 全生命周期"
        subtitle={`${projects.length} 个硬件项目 / ${batches.length} 批打板记录`}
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
            <CreateProjectDialog onCreated={handleCreated} />
            <CreatePcbBatchDialog projects={projects} onCreated={handleCreated} />
          </>
        }
      />

      <Flex direction="column" gap="4" p="4">
        {error ? (
          <Callout.Root color="red" size="1">
            <Callout.Icon>
              <ExclamationTriangleIcon />
            </Callout.Icon>
            <Callout.Text>{error}</Callout.Text>
          </Callout.Root>
        ) : null}

        {warnings.length > 0 ? (
          <Callout.Root color="amber" size="1">
            <Callout.Text>{warnings.join('；')}</Callout.Text>
          </Callout.Root>
        ) : null}

        {loading && projects.length === 0 ? (
          <Flex align="center" gap="2" py="5">
            <Spinner />
            <Text size="2" color="gray">
              加载项目台账...
            </Text>
          </Flex>
        ) : null}

        {!loading && !error && projects.length === 0 ? (
          <Card size="2">
            <Text size="2" color="gray">
              暂无硬件项目。请点击右上角“新建项目”开始管理 PCB 批次。
            </Text>
          </Card>
        ) : null}

        {projects.map((project) => {
          const projectBatches = batches.filter((b) => b.projectId === project.id);
          const totalSpend = projectBatches.reduce((sum, b) => sum + b.totalCost, 0);
          return (
            <Card key={project.id} size="2">
              <Flex align="center" justify="between" gap="3" wrap="wrap" mb="3">
                <Box>
                  <Flex align="center" gap="2" wrap="wrap">
                    <Heading size="4">{project.name}</Heading>
                    <Badge size="1" variant="surface" color="gray" className="tabular-nums">
                      {projectBatches.length} 批次
                    </Badge>
                    <Badge size="1" variant="surface" color="gray" className="tabular-nums">
                      {project.bomCount} BOM
                    </Badge>
                    <Badge size="1" variant="surface" color="gray" className="tabular-nums">
                      打板累计 {formatMoney(totalSpend)}
                    </Badge>
                  </Flex>
                  {project.description ? (
                    <Text as="div" size="1" color="gray" mt="1">
                      {project.description}
                    </Text>
                  ) : null}
                </Box>

                <CreatePcbBatchDialog
                  projects={projects}
                  defaultProjectId={project.id}
                  triggerLabel="入库新版本 PCB"
                  triggerSize="1"
                  triggerVariant="outline"
                  onCreated={handleCreated}
                />
              </Flex>

              {projectBatches.length === 0 ? (
                <Text size="2" color="gray">
                  该项目尚未入库任何 PCB 批次。
                </Text>
              ) : (
                <Box style={{ overflowX: 'auto' }}>
                  <Table.Root variant="surface" size="1">
                    <Table.Header>
                      <Table.Row>
                        <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>版本</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>尺寸与工艺规格</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>阻焊</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>渠道 / 日期</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>总入库</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>未焊归档</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>已焊成品</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>焊接报废</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>未焊报废</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>单片成本</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell style={{ whiteSpace: 'nowrap' }}>位置</Table.ColumnHeaderCell>
                        <Table.ColumnHeaderCell align="right" style={{ whiteSpace: 'nowrap' }}>操作</Table.ColumnHeaderCell>
                      </Table.Row>
                    </Table.Header>
                    <Table.Body>
                      {projectBatches.map((batch) => {
                        const batchBuildsCount = builds.filter(
                          (b) => b.pcbBatchId === batch.id,
                        ).length;
                        return (
                          <Table.Row key={batch.id}>
                            <Table.RowHeaderCell>
                              <Code variant="soft">{batch.revision}</Code>
                            </Table.RowHeaderCell>
                            <Table.Cell>
                              <Text size="2" className="tabular-nums">
                                {batch.lengthMm}×{batch.widthMm}mm · {batch.layers}L ·{' '}
                                {batch.thicknessMm}mm · {batch.surfaceFinish}
                              </Text>
                            </Table.Cell>
                            <Table.Cell>
                              <Badge
                                size="1"
                                variant="soft"
                                color={solderMaskBadgeColor(batch.solderMaskColor)}
                              >
                                {batch.solderMaskColor}
                              </Badge>
                            </Table.Cell>
                            <Table.Cell className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                              <Text size="1" color="gray">
                                {batch.sourceChannel} · {formatDate(batch.orderDate)}
                              </Text>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums">
                              {batch.totalQty}
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums">
                              <Text weight="medium" color={batch.unassembledQty > 0 ? undefined : 'gray'}>
                                {batch.unassembledQty}
                              </Text>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums">
                              <Text color={batch.assembledSuccessQty > 0 ? 'green' : 'gray'}>
                                {batch.assembledSuccessQty}
                              </Text>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums">
                              <Text color={batch.assembledScrappedQty > 0 ? 'red' : 'gray'}>
                                {batch.assembledScrappedQty}
                              </Text>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums">
                              <Text color={batch.unassembledScrappedQty > 0 ? 'amber' : 'gray'}>
                                {batch.unassembledScrappedQty}
                              </Text>
                            </Table.Cell>
                            <Table.Cell align="right" className="tabular-nums" style={{ whiteSpace: 'nowrap' }}>
                              {formatMoney(batch.unitCost)}
                            </Table.Cell>
                            <Table.Cell style={{ whiteSpace: 'nowrap' }}>
                              <Code variant="ghost">{batch.storageLocation ?? '-'}</Code>
                            </Table.Cell>
                            <Table.Cell align="right" style={{ whiteSpace: 'nowrap' }}>
                              <Flex justify="end" gap="1">
                                <Button
                                  size="1"
                                  variant="outline"
                                  color="red"
                                  disabled={batch.unassembledQty <= 0}
                                  onClick={() => setScrapBatch(batch)}
                                >
                                  未焊报废
                                </Button>
                                <Button
                                  size="1"
                                  variant="outline"
                                  color="gray"
                                  onClick={() => setBuildsBatch(batch)}
                                >
                                  焊接记录 ({batchBuildsCount})
                                </Button>
                              </Flex>
                            </Table.Cell>
                          </Table.Row>
                        );
                      })}
                    </Table.Body>
                  </Table.Root>
                </Box>
              )}
            </Card>
          );
        })}
      </Flex>

      <ScrapUnassembledDialog
        batch={scrapBatch}
        onClose={() => setScrapBatch(null)}
        onUpdated={() => void loadAll()}
      />
      <RelatedBuildsDialog
        batch={buildsBatch}
        builds={builds}
        onClose={() => setBuildsBatch(null)}
      />
    </Flex>
  );
}
