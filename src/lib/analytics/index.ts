/** STUB. Lane B replaces this file with the real implementation. */
import type {
  AnnualAnalyticsInput,
  AnnualAnalyticsResult,
  BuildCostInput,
  BuildCostResult,
  MovingAverageInput,
  MovingAverageResult,
  OrderAllocationInput,
  OrderAllocationResult,
  ProjectTrialCostInput,
  ProjectTrialCostResult,
} from '@/types/contracts';

const NOT_IMPLEMENTED = 'NOT_IMPLEMENTED_STUB';

export function allocateOrderCosts(_input: OrderAllocationInput): OrderAllocationResult {
  throw new Error(NOT_IMPLEMENTED);
}

export function calculateWeightedMovingAverage(_input: MovingAverageInput): MovingAverageResult {
  throw new Error(NOT_IMPLEMENTED);
}

export function calculateBuildCost(_input: BuildCostInput): BuildCostResult {
  throw new Error(NOT_IMPLEMENTED);
}

export function calculateProjectTrialCost(_input: ProjectTrialCostInput): ProjectTrialCostResult {
  throw new Error(NOT_IMPLEMENTED);
}

export function aggregateAnnualAnalytics(_input: AnnualAnalyticsInput): AnnualAnalyticsResult {
  throw new Error(NOT_IMPLEMENTED);
}
