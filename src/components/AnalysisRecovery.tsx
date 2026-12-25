export * from '../../packages/ai-research/AnalysisRecovery.tsx';
import type {ComponentProps} from 'react';
import Recovery from '../../packages/ai-research/AnalysisRecovery.tsx';
import {inspectMarket} from '../feeds/study';

export default function AnalysisRecovery(props:Omit<ComponentProps<typeof Recovery>,'inspect'>){
  return <Recovery {...props} inspect={(job,signal)=>inspectMarket(job,undefined,undefined,signal)}/>;
}
