export const researchProfiles = ['quick', 'standard', 'deep'] as const;
export type ResearchProfile = typeof researchProfiles[number];

export const researchBudgets = {
  quick:    { steps: 12, toolLimit: 40,  parallelism: 4, timeMs: 300_000, reserveMs: 60_000 },
  standard: { steps: 24, toolLimit: 80,  parallelism: 4, timeMs: 300_000, reserveMs: 60_000 },
  deep:     { steps: 60, toolLimit: 200, parallelism: 8, timeMs: 900_000, reserveMs: 90_000 },
} as const;

export function executionBudget(profile: ResearchProfile = 'standard', editionLimit?: number, configuredLimit?: string) {
  const budget = researchBudgets[profile];
  const limits = [budget.steps, editionLimit, Number(configuredLimit || undefined)]
    .filter((value): value is number => value !== undefined && Number.isFinite(value));
  const steps = Math.max(1, Math.floor(Math.min(...limits)));
  return { ...budget, steps, modelCalls: steps + 1 };
}
