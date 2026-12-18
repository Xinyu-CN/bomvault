/** STUB. Lane B replaces this file with the real implementation. */
import type {
  FileInput,
  GenerateInternalSkuParams,
  NormalizedPassiveParams,
  ParsedBomResult,
  ParsedJlcPcbOrder,
  ParsedLcscOrder,
} from '@/types/contracts';
import type { BomSourceFormat, ComponentCategory } from '@/types/domain';

const NOT_IMPLEMENTED = 'NOT_IMPLEMENTED_STUB';

export function normalizePassiveSpec(
  _input: string,
  _hintCategory?: ComponentCategory,
  _hintFootprint?: string | null,
): NormalizedPassiveParams {
  throw new Error(NOT_IMPLEMENTED);
}

export function normalizeFootprint(_raw: string | null | undefined): string | null {
  throw new Error(NOT_IMPLEMENTED);
}

export function inferComponentCategory(_text: string, _designators?: string[]): ComponentCategory {
  throw new Error(NOT_IMPLEMENTED);
}

export function expandDesignators(_raw: string): string[] {
  throw new Error(NOT_IMPLEMENTED);
}

export function generateInternalSku(_params: GenerateInternalSkuParams): string {
  throw new Error(NOT_IMPLEMENTED);
}

export function parseLcscOrderFile(_input: FileInput, _fileName?: string): ParsedLcscOrder {
  throw new Error(NOT_IMPLEMENTED);
}

export function parseBomFile(
  _input: FileInput,
  _fileName?: string,
  _formatHint?: BomSourceFormat,
): ParsedBomResult {
  throw new Error(NOT_IMPLEMENTED);
}

export function parseJlcPcbFile(_input: FileInput, _fileName?: string): ParsedJlcPcbOrder[] {
  throw new Error(NOT_IMPLEMENTED);
}
