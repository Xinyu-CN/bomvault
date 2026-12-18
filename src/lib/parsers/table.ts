import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import type { FileInput } from '@/types/contracts';

export type Row = string[];
export type Aliases = readonly string[];

export function key(text: string): string {
  return text.normalize('NFKC').toLowerCase()
    .replace(/\((?:元|人民币|cny|rmb|usd|mm|毫米|pcs)\)/g, '')
    .replace(/[\s\p{P}\p{Sc}]+/gu, '');
}

export class Columns {
  private readonly index = new Map<string, number>();

  constructor(header: Row) {
    header.forEach((field, i) => {
      const name = key(field);
      if (name && !this.index.has(name)) this.index.set(name, i);
    });
  }

  has(names: Aliases): boolean {
    return names.some(name => this.index.has(key(name)));
  }

  get(row: Row, names: Aliases, pattern?: RegExp): string | null {
    for (const name of names) {
      const column = this.index.get(key(name));
      if (column === undefined) continue;
      const text = row[column];
      if (text && (!pattern || pattern.test(text))) return text;
    }
    return null;
  }
}

interface Table {
  columns: Columns;
  metadata: Row[];
  records: { row: Row; line: number }[];
}

function findTable(rows: Row[], isHeader: (columns: Columns) => boolean): Table | null {
  for (const [index, header] of rows.entries()) {
    const columns = new Columns(header);
    if (isHeader(columns)) {
      const records = rows.slice(index + 1)
        .map((row, offset) => ({ row, line: index + offset + 2 }))
        .filter(({ row }) => row.some(Boolean));
      return { columns, metadata: rows.slice(0, index), records };
    }
  }
  return null;
}

export function readTable(
  input: FileInput,
  fileName: string | undefined,
  isHeader: (columns: Columns) => boolean,
): Table | null {
  if (typeof input !== 'string' &&
    (/\.xlsx$/i.test(fileName ?? '') || (input[0] === 0x50 && input[1] === 0x4b))) {
    try {
      const workbook = XLSX.read(input, { type: 'array' });
      for (const name of workbook.SheetNames) {
        const rows = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], {
          header: 1, raw: true, blankrows: true, defval: '', range: 0,
        });
        const table = findTable(rows.map(row => row.map(cell => String(cell ?? '').trim())), isHeader);
        if (table) return table;
      }
    } catch {
      return null;
    }
    return null;
  }
  const text = (typeof input === 'string' ? input : new TextDecoder().decode(input)).replace(/^\uFEFF/, '');
  // Metadata and totals can have different widths. Require a recognized header
  // instead of relying on a delimiter guess based on the first few records.
  const delimiters = /\.tsv$/i.test(fileName ?? '') ? ['\t', ',', ';'] : [',', '\t', ';'];
  for (const delimiter of delimiters) {
    if (delimiter !== ',' && !text.includes(delimiter)) continue;
    const { data } = Papa.parse<Row>(text, { delimiter, transform: cell => cell.trim() });
    const table = findTable(data, isHeader);
    if (table) return table;
  }
  return null;
}

export function numeric(text: string | null): number | null {
  if (!text) return null;
  const match = text.normalize('NFKC').replace(/[,¥$\s]/g, '').match(/[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) ? number : null;
}

export function isoDate(text: string | null): string | null {
  if (!text) return null;
  const clean = text.normalize('NFKC');
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const serial = XLSX.SSF.parse_date_code(Number(clean));
    if (!serial) return null;
    return isoDate(`${serial.y}-${serial.m}-${serial.d}`);
  }
  const match = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})(?:日|\s|T|$)/.exec(clean);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.getUTCMonth() + 1 !== Number(month) || date.getUTCDate() !== Number(day)) return null;
  return date.toISOString().slice(0, 10);
}

export function roundPrice(value: number): number {
  return Number(value.toFixed(4));
}
