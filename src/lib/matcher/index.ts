/** STUB. Lane B replaces this file with the real implementation. */
import type {
  BomLineMatchResult,
  MatcherBomLineInput,
  MatcherComponentRecord,
  PickListResult,
  ShortageLineItem,
  ShortageOptions,
} from '@/types/contracts';

const NOT_IMPLEMENTED = 'NOT_IMPLEMENTED_STUB';

export function matchBomLines(
  _lines: MatcherBomLineInput[],
  _inventory: MatcherComponentRecord[],
  _boardQty?: number,
): BomLineMatchResult[] {
  throw new Error(NOT_IMPLEMENTED);
}

export function calculateShortages(
  _lines: MatcherBomLineInput[],
  _inventory: MatcherComponentRecord[],
  _options: ShortageOptions,
): ShortageLineItem[] {
  throw new Error(NOT_IMPLEMENTED);
}

export function serializeLcscShortageCsv(_shortages: ShortageLineItem[]): string {
  throw new Error(NOT_IMPLEMENTED);
}

export function generateAssemblyPickList(
  _lines: MatcherBomLineInput[],
  _inventory: MatcherComponentRecord[],
  _boardQty: number,
): PickListResult {
  throw new Error(NOT_IMPLEMENTED);
}
