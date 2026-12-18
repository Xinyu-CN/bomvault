import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { ZodError, type ZodType } from 'zod';
import type { ApiErrorResponse, ApiSuccessResponse } from '@/types/domain';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);
export const notFound = (message: string) => new AppError(404, 'NOT_FOUND', message);
export const conflict = (message: string) => new AppError(409, 'CONFLICT', message);

export function ok<T>(data: T, status = 200): NextResponse<ApiSuccessResponse<T>> {
  return NextResponse.json({ ok: true, data }, { status });
}

export function created<T>(data: T): NextResponse<ApiSuccessResponse<T>> {
  return ok(data, 201);
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): NextResponse<ApiErrorResponse> {
  const error = details === undefined ? { code, message } : { code, message, details };
  return NextResponse.json({ ok: false, error }, { status });
}

export function toErrorResponse(error: unknown): NextResponse<ApiErrorResponse> {
  if (error instanceof AppError) {
    return errorResponse(error.status, error.code, error.message, error.details);
  }
  if (error instanceof ZodError) {
    const issues = error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    const first = issues[0];
    const message = first ? `${first.path || 'body'}: ${first.message}` : 'Invalid input';
    return errorResponse(400, 'VALIDATION_ERROR', message, issues);
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return errorResponse(409, 'CONFLICT', 'Duplicate value violates a unique constraint', error.meta);
    }
    if (error.code === 'P2025') {
      return errorResponse(404, 'NOT_FOUND', 'Record not found');
    }
    if (error.code === 'P2003') {
      return errorResponse(409, 'CONFLICT', 'Record is referenced by other records');
    }
  }
  console.error(error);
  return errorResponse(500, 'INTERNAL_ERROR', 'Internal server error');
}

/** Wraps a route handler body so every failure becomes the standard error envelope. */
export async function handle(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (error) {
    return toErrorResponse(error);
  }
}

export function parseQuery<T>(request: Request, schema: ZodType<T>): T {
  const url = new URL(request.url);
  const raw: Record<string, string> = {};
  url.searchParams.forEach((value, key) => {
    if (key === 'preview' && Object.hasOwn(raw, key)) throw badRequest('Duplicate preview parameter');
    raw[key] = value;
  });
  return schema.parse(raw);
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    throw badRequest('Invalid JSON body');
  }
}

/**
 * Reads a JSON body or a multipart form. In a form, the `file` field becomes
 * `content` (base64) with `fileName` and `encoding`; other fields stay strings.
 */
export async function readJsonOrForm(request: Request): Promise<Record<string, unknown>> {
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => {
      throw badRequest('Invalid multipart form');
    });
    const result: Record<string, unknown> = {};
    for (const [key, value] of form.entries()) {
      if (typeof value === 'string') {
        if (value !== '') result[key] = value;
      } else if (key === 'file') {
        const buffer = Buffer.from(await value.arrayBuffer());
        result.content = buffer.toString('base64');
        result.encoding = 'base64';
        result.fileName = value.name;
      }
    }
    return result;
  }
  const body = await readJson(request);
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw badRequest('Body must be an object');
  }
  return body as Record<string, unknown>;
}

export function decodeContent(content: string, encoding: 'text' | 'base64' | undefined): Buffer | string {
  if (encoding !== 'base64') return content;
  const encoded = content.replace(/\s/g, '');
  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.toString('base64').replace(/=+$/, '') !== encoded.replace(/={1,2}$/, '')) {
    throw badRequest('Invalid base64 content');
  }
  return bytes;
}
