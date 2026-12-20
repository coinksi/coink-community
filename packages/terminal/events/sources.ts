import {funds, type EventRow} from './calendar';

export const fed='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
export const strk='https://docs.starknet.io/learn/protocol/strk';

// Reference dates from public releases, not a live feed. Never assign a release
// time from a meeting calendar, daily fund-flow table or monthly token ceiling.
const statements=['2026-09-16T14:00:00-04:00','2026-10-28T14:00:00-04:00','2026-12-09T14:00:00-05:00'];
const meetings=['01-27','03-17','04-28','06-09','07-28','09-15','10-27','11-17'];
const flows={BTCUSDT:[-293.2,-250.8,-281.6,-89.4,12.6],ETHUSDT:[-46.5,14,-12,49.2,43]};
export const calendar:EventRow[]=[
  ...statements.map((publishedAt):EventRow=>({kind:'macro',date:publishedAt.slice(0,10),publishedAt,symbol:'BTCUSDT',
    title:'FOMC · Statement',source:`https://www.federalreserve.gov/newsevents/pressreleases/monetary${publishedAt.slice(0,10).replaceAll('-','')}a.htm`})),
  ...meetings.map((d):EventRow=>({kind:'macro',date:`2027-${d}`,title:'FOMC · Meeting ends (tentative)',symbol:'BTCUSDT',source:fed})),
  ...Array.from({length:24},(_,i):EventRow=>({kind:'unlock',symbol:'STRKUSDT',date:new Date(Date.UTC(2025,i+3,15)).toISOString().slice(0,10),
    title:'STRK · Monthly unlock schedule',source:strk,ceiling:true,value:127_000_000,unit:'STRK'})),
  ...(['BTCUSDT','ETHUSDT'] as const).flatMap(symbol=>flows[symbol].map((millions,i):EventRow=>({kind:'etf',symbol,
    date:`2026-12-${14+i}`,title:`US ${symbol.slice(0,-4)} spot ETF · Total`,source:funds[symbol],unit:'USD',value:Math.round(millions*1_000_000)}))),
];
