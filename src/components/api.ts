import type { ApiResponse, Paginated } from '@/types/domain';

function responseError(response: Response, payload: unknown) {
  const message = (payload as { error?: { message?: unknown } } | null)?.error?.message;
  return new Error(typeof message === 'string' && message
    ? message
    : response.ok ? '响应格式无效' : `HTTP ${response.status}`);
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: 'no-store' });
  const payload: ApiResponse<T> | null = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true || !('data' in payload)) {
    throw responseError(response, payload);
  }
  return payload.data;
}

export async function fetchAttachment(url: string, type: 'text/csv' | 'application/json') {
  const response = await fetch(url, { cache: 'no-store' });
  const contentType = response.headers.get('content-type')?.split(';')[0].trim();
  if (!response.ok || contentType !== type || !response.headers.get('content-disposition')?.startsWith('attachment')) {
    throw responseError(response, await response.json().catch(() => null));
  }
  return response.text();
}

export async function fetchAllPages<T>(path: string): Promise<T[]> {
  const results: T[] = [];
  for (let page = 1; ; page++) {
    const { items, total } = await apiFetch<Paginated<T>>(`${path}?page=${page}&pageSize=1000`);
    results.push(...items);
    if (results.length >= total) return results;
    if (!items.length) throw new Error('分页数据不完整，请刷新');
  }
}

export async function readFileForUpload(file: File): Promise<{
  content: string;
  encoding: 'text' | 'base64';
  fileName: string;
}> {
  const lower = file.name.toLowerCase();
  if (!file.size) throw new Error('文件为空');
  if (lower.endsWith('.xls')) throw new Error('请将 XLS 文件转换为 XLSX 或 CSV');
  const isBinary = lower.endsWith('.xlsx');
  if (!isBinary) {
    return {
      content: await file.text(),
      encoding: 'text',
      fileName: file.name,
    };
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return {
    content: btoa(binary),
    encoding: 'base64',
    fileName: file.name,
  };
}

export function downloadTextFile(content: string, fileName: string, mimeType = 'text/csv;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
