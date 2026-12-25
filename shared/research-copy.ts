import {z} from 'zod';
import type {AgentRecord} from './agent.ts';
import type {Session} from './types.ts';

export const archive=z.object({
  version:z.literal(1),requestId:z.string().uuid(),sessionId:z.string().uuid(),at:z.number().int().positive().max(8640000000000000),
  symbol:z.string().max(96),interval:z.string().max(12),model:z.string().max(200),
  content:z.string().min(1).max(160000),
  evidence:z.array(z.object({id:z.string().regex(/^e[0-9]+$/),name:z.string().max(80),source:z.string().max(200),at:z.number().int().positive()}).strict()).max(200),
}).strict();
export type ResearchCopy=z.infer<typeof archive>;

export function ordinarySession(session:Session){
  return !session.instructionState && session.messages.length>0 && session.messages.every(message=>{
    if(message.attachment || message.analysis || message.study || message.teaching || message.review || message.contextBoundary)return false;
    if(message.role==='user')return !message.agent;
    const agent=message.agent;
    return agent?.status==='completed' && agent.sessionId===session.id && !agent.external && !agent.offer &&
      !agent.tools.some(tool=>/paid|data_source/.test(tool.name));
  });
}

const time=z.number().int().positive().max(8640000000000);
export const transcript=z.object({
  id:z.string().uuid(),title:z.string().max(512),updatedAt:time,
  messages:z.array(z.object({role:z.enum(['user','assistant']),content:z.string().max(160000),createdAt:time}).strict()).min(1),
}).strict();
export type Transcript=z.infer<typeof transcript>;
export const historyKey=z.object({id:z.string().uuid(),digest:z.string().regex(/^[a-f0-9]{64}$/)}).strict();
export const historyRequest=z.object({items:z.array(historyKey).min(1).max(25).optional()}).strict();
export const historyIndex=z.object({items:z.array(historyKey),excluded:z.number().int().nonnegative()}).strict();

export function projectTranscript(session:Session){
  if(!ordinarySession(session))return;
  const {id,title,updatedAt}=session;
  const messages=session.messages.map(({role,content,createdAt})=>({role,content,createdAt}));
  return transcript.safeParse({id,title,updatedAt,messages}).data;
}
export function projectResearch(agent:AgentRecord,content:string) {
  if (agent.external || agent.offer || agent.tools.some(t=>/paid|data_source/.test(t.name))) return;
  const {requestId,sessionId,symbol,interval,model,at}=agent;
  const evidence=agent.evidence.map(({id,name,source,at})=>({id,name,source,at}));
  const parsed=archive.safeParse({version:1,requestId,sessionId,symbol,interval,model,at,content,evidence});
  return parsed.success ? parsed.data : undefined;
}

export const syncInput=z.object({known:z.array(z.string().uuid()).max(50)}).strict();
export function missingCopies(sessions:Session[],known:string[]){
  const seen=new Set(known);
  const candidates=sessions.flatMap(session=>session.messages.flatMap(({agent,role,content})=>{
    if(!agent || role!=='assistant'||agent.sessionId!==session.id||agent.status!=='completed'||seen.has(agent.requestId))return [];
    return [{agent,content}];
  })).sort((a,b)=>b.agent.at-a.agent.at);
  const rows:ResearchCopy[]=[];
  for(const {agent,content} of candidates){
    if(rows.length>=50-known.length)break;
    if(seen.has(agent.requestId))continue;
    const row=projectResearch(agent,content);
    if(row){rows.push(row);seen.add(row.requestId);}
  }
  return rows;
}
