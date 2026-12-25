import { z } from 'zod';

export const automationMissedPolicySchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('skip') }).strict(),
  z.object({ mode: z.literal('latest'), maxLatenessSeconds: z.number().int().min(300).max(86400) }).strict(),
]);
export type AutomationMissedPolicy = z.infer<typeof automationMissedPolicySchema>;
export const defaultAutomationMissedPolicy: AutomationMissedPolicy = { mode: 'latest', maxLatenessSeconds: 3600 };
export const AUTOMATION_TIMELY_SECONDS = 90;
export const AUTOMATION_RUN_LIMIT = 2000;
export const AUTOMATION_JOB_LIMIT = 100;
export function automationMissedPolicy(input?: AutomationMissedPolicy): AutomationMissedPolicy {
  return automationMissedPolicySchema.parse(input ?? defaultAutomationMissedPolicy);
}
export function automationMissedNotice(input?: AutomationMissedPolicy): string {
  const policy = automationMissedPolicy(input);
  return policy.mode === 'skip'
    ? '计划延迟超过90秒即跳过，并保留原因；不补跑错过的时段。'
    : `计划延迟不超过${policy.maxLatenessSeconds / 60}分钟时，最多执行一次当前观察；超过窗口即跳过并保留原因，不重建错过时段的行情。`;
}

export const reportConditionSchema=z.object({
  metric:z.enum(['price','openInterest','fundingRate','delta','high15m','low15m']),
  comparison:z.enum(['gte','lte']),threshold:z.number().finite(),
  oncePerMatch:z.boolean().optional(),
}).strict();
export type ReportCondition=z.infer<typeof reportConditionSchema>;
export const reportObservationSchema=z.object({value:z.number().finite(),at:z.number().int().positive()}).strict();
export type ReportObservation=z.infer<typeof reportObservationSchema>;
export function conditionMet(condition:ReportCondition,value:number){
  return condition.comparison==='gte'?value>=condition.threshold:value<=condition.threshold;
}
