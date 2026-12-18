import {
  normalizeDielectric,
  normalizeFootprint,
  normalizePassiveSpec,
} from '@/lib/parsers/components';
import type { NormalizedPassiveParams } from '@/types/contracts';
import {
  PASSIVE_CATEGORIES,
  type BomLineItemDto,
  type ComponentDto,
} from '@/types/domain';
import { formatPrimaryValue } from './format';

export interface PassiveSpecIssue {
  level: 'error' | 'warn';
  code:
    | 'FOOTPRINT_MISMATCH'
    | 'VALUE_MISMATCH'
    | 'VOLTAGE_TOO_LOW'
    | 'VOLTAGE_MISSING'
    | 'TOLERANCE_TOO_LOOSE'
    | 'TOLERANCE_MISSING'
    | 'DIELECTRIC_MISMATCH'
    | 'DIELECTRIC_MISSING'
    | 'BOM_VOLTAGE_UNSPECIFIED'
    | 'BOM_TOLERANCE_UNSPECIFIED';
  label: string;
}

export interface PassiveSpecCheckResult {
  isPassive: boolean;
  required: NormalizedPassiveParams | null;
  requiredFootprint: string | null;
  issues: PassiveSpecIssue[];
  hasError: boolean;
  hasWarning: boolean;
  shortTag: string | null;
}

export function parseBomPassiveRequirements(
  line: Pick<BomLineItemDto, 'category' | 'rawValue' | 'rawDescription' | 'rawFootprint'>,
): { isPassive: boolean; required: NormalizedPassiveParams | null; requiredFootprint: string | null } {
  if (!PASSIVE_CATEGORIES.includes(line.category)) {
    return { isPassive: false, required: null, requiredFootprint: normalizeFootprint(line.rawFootprint) };
  }
  const combined = [line.rawValue, line.rawDescription ?? ''].filter(Boolean).join(' ');
  const required = normalizePassiveSpec(combined, line.category, line.rawFootprint);
  const requiredFootprint = normalizeFootprint(required.footprint ?? line.rawFootprint);
  return { isPassive: true, required, requiredFootprint };
}

export function evaluatePassiveSelection(
  line: Pick<BomLineItemDto, 'category' | 'rawValue' | 'rawDescription' | 'rawFootprint'>,
  component: Pick<
    ComponentDto,
    'category' | 'footprint' | 'primaryValue' | 'unit' | 'tolerancePct' | 'voltageRatingV' | 'dielectric'
  > | null | undefined,
): PassiveSpecCheckResult {
  const { isPassive, required, requiredFootprint } = parseBomPassiveRequirements(line);
  if (!isPassive || !required) {
    return {
      isPassive: false,
      required: null,
      requiredFootprint,
      issues: [],
      hasError: false,
      hasWarning: false,
      shortTag: null,
    };
  }

  const issues: PassiveSpecIssue[] = [];
  if (!component) {
    return {
      isPassive: true,
      required,
      requiredFootprint,
      issues,
      hasError: false,
      hasWarning: false,
      shortTag: null,
    };
  }

  const selectedFootprint = normalizeFootprint(component.footprint);
  if (requiredFootprint && selectedFootprint && requiredFootprint !== selectedFootprint) {
    issues.push({
      level: 'error',
      code: 'FOOTPRINT_MISMATCH',
      label: `封装不符：BOM ${requiredFootprint} / 所选 ${selectedFootprint}`,
    });
  }

  if (required.primaryValue !== null && required.unit) {
    if (component.primaryValue === null || component.unit !== required.unit) {
      issues.push({
        level: 'error',
        code: 'VALUE_MISMATCH',
        label: `主值不符：BOM ${formatPrimaryValue(required.primaryValue, required.unit)}`,
      });
    } else {
      const scale = Math.max(Math.abs(component.primaryValue), Math.abs(required.primaryValue), 1e-12);
      if (Math.abs(component.primaryValue - required.primaryValue) > scale * 1e-6) {
        issues.push({
          level: 'error',
          code: 'VALUE_MISMATCH',
          label: `主值不符：BOM ${formatPrimaryValue(required.primaryValue, required.unit)} / 所选 ${formatPrimaryValue(component.primaryValue, component.unit)}`,
        });
      }
    }
  }

  // Voltage rating check (critical for CAP, also checked whenever BOM specifies voltage)
  if (required.voltageRatingV !== null) {
    if (component.voltageRatingV === null) {
      issues.push({
        level: 'warn',
        code: 'VOLTAGE_MISSING',
        label: `所选料未标耐压（BOM 要求 ≥${required.voltageRatingV}V）`,
      });
    } else if (component.voltageRatingV < required.voltageRatingV) {
      issues.push({
        level: 'error',
        code: 'VOLTAGE_TOO_LOW',
        label: `耐压不足：所选 ${component.voltageRatingV}V < 要求 ${required.voltageRatingV}V`,
      });
    }
  } else if (line.category === 'CAP') {
    issues.push({
      level: 'warn',
      code: 'BOM_VOLTAGE_UNSPECIFIED',
      label:
        component.voltageRatingV !== null
          ? `BOM 未标耐压，请核对所选 ${component.voltageRatingV}V 是否满足电路工作电压`
          : 'BOM 与所选电容均未标耐压，请人工核对耐压余量',
    });
  }

  // Tolerance check (critical for RES/CAP)
  if (required.tolerancePct !== null) {
    if (component.tolerancePct === null) {
      issues.push({
        level: 'warn',
        code: 'TOLERANCE_MISSING',
        label: `所选料未标精度（BOM 要求 ≤±${required.tolerancePct}%）`,
      });
    } else if (component.tolerancePct > required.tolerancePct) {
      issues.push({
        level: 'error',
        code: 'TOLERANCE_TOO_LOOSE',
        label: `精度偏低：所选 ±${component.tolerancePct}% > 要求 ±${required.tolerancePct}%`,
      });
    }
  } else if (line.category === 'RES') {
    issues.push({
      level: 'warn',
      code: 'BOM_TOLERANCE_UNSPECIFIED',
      label:
        component.tolerancePct !== null
          ? `BOM 未标精度，当前所选 ±${component.tolerancePct}%`
          : 'BOM 与所选电阻均未标精度，请核对采样/分压精度要求',
    });
  }

  // Dielectric check (CAP)
  if (required.dielectric) {
    const reqDiel = normalizeDielectric(required.dielectric);
    const selDiel = normalizeDielectric(component.dielectric);
    if (!selDiel) {
      issues.push({
        level: 'warn',
        code: 'DIELECTRIC_MISSING',
        label: `所选料未标介质（BOM 要求 ${reqDiel}）`,
      });
    } else if (selDiel !== reqDiel) {
      issues.push({
        level: 'error',
        code: 'DIELECTRIC_MISMATCH',
        label: `介质不符：所选 ${selDiel} ≠ 要求 ${reqDiel}`,
      });
    }
  }

  const firstError = issues.find((i) => i.level === 'error');
  const firstWarn = issues.find((i) => i.level === 'warn');
  const shortTag = firstError
    ? ({
        FOOTPRINT_MISMATCH: '封装不符',
        VALUE_MISMATCH: '主值不同',
        VOLTAGE_TOO_LOW: '耐压不足',
        TOLERANCE_TOO_LOOSE: '精度偏低',
        DIELECTRIC_MISMATCH: '介质不符',
        VOLTAGE_MISSING: '缺耐压',
        TOLERANCE_MISSING: '缺精度',
        DIELECTRIC_MISSING: '缺介质',
        BOM_VOLTAGE_UNSPECIFIED: '核对耐压',
        BOM_TOLERANCE_UNSPECIFIED: '核对精度',
      }[firstError.code])
    : firstWarn &&
        (firstWarn.code === 'VOLTAGE_MISSING' ||
          firstWarn.code === 'TOLERANCE_MISSING' ||
          firstWarn.code === 'DIELECTRIC_MISSING')
      ? ({
          VOLTAGE_MISSING: '缺耐压',
          TOLERANCE_MISSING: '缺精度',
          DIELECTRIC_MISSING: '缺介质',
        }[firstWarn.code])
      : null;

  return {
    isPassive: true,
    required,
    requiredFootprint,
    issues,
    hasError: Boolean(firstError),
    hasWarning: Boolean(firstWarn),
    shortTag,
  };
}
