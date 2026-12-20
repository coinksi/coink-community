import {z} from 'zod';
import {getScopedItem} from '../../../src/storage';
import {fields, formula} from './formula';
import type {Hit, Rule} from './engine';

export const scannerKey='coink:scanner:v1';
export const defaultExpression='(price-low)/(high-low)*100';
const market=z.string().regex(/^(binance|bybit):(spot|perpetual):[A-Z0-9]{1,24}USDT$/);
const expression=z.string().max(160).refine(value=>{try{formula(value);return true;}catch{return false;}});
const rule=z.object({key:market,mode:z.enum(['all','any']),expression, conditions:z.array(z.object({
  field:z.enum([...fields,'custom'] as const),op:z.enum(['>=','<=']),threshold:z.number().finite(),
})).min(1).max(5)});
const schema=z.object({
  favorites:z.array(market).max(500), rules:z.array(rule).max(50), expression,
  hits:z.array(z.object({key:market,time:z.number().positive().max(8640000000000000),price:z.number().positive(),rule})).max(20),
});
export type Preferences={favorites:string[];rules:Rule[];expression:string;hits:Hit[]};
export function readPreferences():Preferences {
  try {
    const stored=getScopedItem(scannerKey);
    if(stored)return schema.parse(JSON.parse(stored));
  } catch { /* A corrupt or unavailable profile must not start scans. */ }
  return {favorites:[],rules:[],hits:[],expression:defaultExpression};
}
