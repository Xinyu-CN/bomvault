import type { ApiResponse } from '@/types/domain';

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    cache: 'no-store',
  });
  let payload: ApiResponse<T> | null = null;
  try {
    payload = (await response.json()) as ApiResponse<T>;
  } catch {
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    throw new Error('响应数据解析失败');
  }
  if (!response.ok || !payload || !payload.ok) {
    const message = payload && !payload.ok ? payload.error.message : `HTTP ${response.status}`;
    throw new Error(message);
  }
  return payload.data;
}

export async function readFileForUpload(file: File): Promise<{
  content: string;
  encoding: 'text' | 'base64';
  fileName: string;
}> {
  const lower = file.name.toLowerCase();
  const isBinary = lower.endsWith('.xlsx') || lower.endsWith('.xls');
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
