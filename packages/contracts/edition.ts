import type { Application, Request, RequestHandler } from 'express';
import type { Store } from '../../server/store.ts';
import type { StudyCheckpoint } from '../../shared/types.ts';

export interface IdentityAdapter { authenticate?: RequestHandler; gate?: RequestHandler }
export interface StorageAdapter { startBackground?: (store: Store, startLocalWorkers: (workspaceStore: Store) => Array<() => void>) => () => void; close?: () => void }
export type ResearchExchange = (message:unknown, signal:AbortSignal)=>Promise<unknown>;
/** A trusted runtime may dispatch locally after the host admits each call. */
export type ResearchEndpoint = (id:string|undefined,model:string)=>string;
export type ResearchSelection={id?:string;model:string};
export type ResearchRuntime = <T>(seconds:number,signal:AbortSignal,
  work:(exchange:ResearchExchange,signal:AbortSignal,endpoint?:ResearchEndpoint)=>Promise<T>,selection?:ResearchSelection)=>Promise<T>;
export type QuantInput={closes:number[];horizon:number;feeBps:number;expression?:string};
export type QuantCompute=(input:QuantInput,signal:AbortSignal)=>Promise<unknown>;
export interface ModelAdapter {
  researchDrafts?: {
    save(run:string,point:StudyCheckpoint):void;
    recover(run:string,base:StudyCheckpoint):StudyCheckpoint;
    clear(run:string):void;
  };
  researchEvents?: (started:number,emit:(type:string,payload:object)=>void,draft:(answer:string)=>void)=>void;
  automationReports?: {
    prepare?:(symbol:string,interval:import('../../shared/types.ts').Interval,signal:AbortSignal)=>Promise<{snapshotAt:number;evidence:import('../../shared/research.ts').ResearchEvidence[]}>;
    observe?:(symbol:string,metric:import('../../shared/automation-policy.ts').ReportCondition['metric'],signal:AbortSignal)=>Promise<import('../../shared/automation-policy.ts').ReportObservation>;
    enabled:()=>boolean; market:typeof import('../market-data/market.ts').getMarket };
  quantCompute?: QuantCompute;
  canCompute?: (req:Request)=>boolean;
  researchSteps?: () => number;
  researchConcurrency?: () => number;
  researchRuntime?: ResearchRuntime;
  researchNews?: (input:{asset:string;from:number;to:number})=>Promise<unknown>;
  classifyResearch?: (question:string,signal:AbortSignal)=>Promise<'quick'|'standard'>;
}
export interface UsageAdapter { researchStats?: (run:string,record:{duration:number;status:string;tools:readonly {name:string;state:string;reused?:boolean}[]})=>void }
export interface DataAccessAdapter {
  configureMarket?: import('../../server/data-market.ts').ConfigureMarket;
  allowOrigin?: (authority:string, primary?:string) => boolean;
}
export type ProductEdition = IdentityAdapter & StorageAdapter & ModelAdapter & UsageAdapter & DataAccessAdapter & {
  id: 'commercial'; version?: string;
  mount(app: Application, store: Store): void;
  marketFilter?: (request:Request,feature:'payment'|'proposal'|'market')=>(path:string)=>boolean;
  allows?: (request:Request,feature:'agent'|'market'|'payment'|'proposal',route?:string)=>boolean;
  canEditNews?: (request: Request) => boolean;
};

export type PublicEditionInfo = {
  edition: 'community' | 'commercial';
  product: 'Coink';
  accountRequired: boolean;
  accountEnabled: boolean;
};
