import {useLive} from './live';
import type {NewsAdapter} from '../contracts/workspace';
export const useNewsUpdates:NewsAdapter=(feed,active,rest,sort,retry)=>
  useLive(feed,active,rest,sort,retry,!!rest?.liveEnabled);
