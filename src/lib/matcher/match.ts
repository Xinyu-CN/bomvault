import type {
  BomLineMatchResult,
  MatchCandidate,
  MatcherBomLineInput,
  MatcherComponentRecord,
  NormalizedPassiveParams,
} from '@/types/contracts';
import { PASSIVE_CATEGORIES, type ComponentCategory } from '@/types/domain';
import { normalizeDielectric, normalizeFootprint, normalizePassiveSpec } from '@/lib/parsers/components';

function identifier(value: string | null): string {
  return value?.trim().toUpperCase() ?? '';
}

function compatible(
  component: MatcherComponentRecord,
  spec: NormalizedPassiveParams,
  footprint: string | null,
): boolean {
  if (component.primaryValue === null || spec.primaryValue === null || !spec.unit || component.unit !== spec.unit) {
    return false;
  }
  const scale = Math.max(Math.abs(component.primaryValue), Math.abs(spec.primaryValue));
  if (Math.abs(component.primaryValue - spec.primaryValue) > scale * 1e-6) return false;
  if (footprint && normalizeFootprint(component.footprint) !== footprint) return false;
  if (spec.voltageRatingV !== null &&
    (component.voltageRatingV === null || component.voltageRatingV < spec.voltageRatingV)) return false;
  if (spec.tolerancePct !== null &&
    (component.tolerancePct === null || component.tolerancePct > spec.tolerancePct)) return false;
  return !spec.dielectric || normalizeDielectric(component.dielectric) === normalizeDielectric(spec.dielectric);
}

function candidate(component: MatcherComponentRecord, required: number, isSubstitute: boolean): MatchCandidate {
  const { id, stockQty, avgUnitCost } = component;
  return {
    componentId: id,
    isSubstitute,
    stockQty,
    avgUnitCost,
    sufficient: stockQty >= required && (!isSubstitute || stockQty > 0),
  };
}

function compareSubstitutes(a: MatchCandidate, b: MatchCandidate): number {
  if (a.sufficient !== b.sufficient) return a.sufficient ? -1 : 1;
  return a.sufficient
    ? a.avgUnitCost - b.avgUnitCost || b.stockQty - a.stockQty
    : b.stockQty - a.stockQty || a.avgUnitCost - b.avgUnitCost;
}

export function matchBomLines(
  lines: MatcherBomLineInput[],
  inventory: MatcherComponentRecord[],
  boardQty = 1,
): BomLineMatchResult[] {
  const byId = new Map<string, MatcherComponentRecord>();
  const byCode = new Map<string, MatcherComponentRecord>();
  const byCategory = new Map<ComponentCategory, MatcherComponentRecord[]>();
  for (const component of inventory) {
    byId.set(component.id, component);
    for (const code of [identifier(component.lcscPart), identifier(component.sku)]) {
      if (code && !byCode.has(code)) byCode.set(code, component);
    }
    if (PASSIVE_CATEGORIES.includes(component.category)) {
      const group = byCategory.get(component.category) ?? [];
      group.push(component);
      byCategory.set(component.category, group);
    }
  }

  return lines.map(line => {
    const requiredQty = line.qtyPerBoard * boardQty;
    const exact = byCode.get(identifier(line.rawLcscPart)) ?? byCode.get(identifier(line.rawValue));
    const selected = line.selectedComponentId ? byId.get(line.selectedComponentId) : undefined;
    const candidates: MatchCandidate[] = [];
    const pool = byCategory.get(line.category);
    if (pool && (!exact || exact.stockQty < requiredQty)) {
      const spec = line.requiredSpec ?? normalizePassiveSpec(line.rawValue, line.category, line.rawFootprint);
      const footprint = normalizeFootprint(spec.footprint ?? line.rawFootprint);
      if (spec.primaryValue !== null && spec.unit) {
        for (const component of pool) {
          if (component.id !== exact?.id && compatible(component, spec, footprint)) {
            candidates.push(candidate(component, requiredQty, true));
          }
        }
        candidates.sort(compareSubstitutes);
      }
    }
    const best = candidates[0];
    const automatic = best && (best.sufficient || !exact) ? byId.get(best.componentId) : exact;
    if (exact) candidates.unshift(candidate(exact, requiredQty, false));
    const recommended = selected ?? automatic;
    const isSubstitute = !!recommended && exact?.id !== recommended.id;
    const shortageQty = Math.max(0, requiredQty - (recommended?.stockQty ?? 0));
    const matchStatus = !recommended ? 'UNMATCHED'
      : shortageQty > 0 || (isSubstitute && recommended.stockQty <= 0) ? 'SHORTAGE'
      : isSubstitute ? 'SIMILAR' : 'EXACT';
    return {
      lineId: line.id,
      requiredQty,
      matchStatus,
      exactComponentId: exact?.id ?? null,
      recommendedComponentId: recommended?.id ?? null,
      recommendedIsSubstitute: isSubstitute,
      shortageQty,
      candidates,
      note: null,
    };
  });
}
