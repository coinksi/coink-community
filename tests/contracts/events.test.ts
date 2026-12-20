import assert from 'node:assert/strict';
import test from 'node:test';
import {fromFundTable,mergeEvents,publication,readEvents} from '../../packages/terminal/events/calendar.ts';

const scheduled={kind:'macro',date:'2024-07-10',symbol:'BTCUSDT',title:'Example, policy',source:'https://example.org/calendar',scheduledAt:'2024-07-10T14:00:00-04:00'};
test('the announcement is not backdated to the plan or trading date',()=>{
  const [planned]=readEvents(JSON.stringify([scheduled]));
  assert.equal(publication(planned),undefined);
  const [released]=readEvents(JSON.stringify([{...scheduled,publishedAt:'2024-07-10T14:01:00-04:00'}]));
  assert.equal(publication(released),Date.UTC(2024,6,10,18,1));
  assert.equal(publication(released,Date.UTC(2024,6,10,18,0)),undefined);
  assert.deepEqual(mergeEvents([planned],[released]),[released]);
});
test('invalid dates, absent zones, incompatible units and missing sources fail the whole import',()=>{
  for(const item of [{date:'2024-02-30'},{publishedAt:'2024-04-01T09:45:00'},{kind:'etf',unit:'BTC',value:1},
    {kind:'unlock',unit:'BTC',value:-5},{source:''}]){
    assert.throws(()=>readEvents(JSON.stringify([scheduled,{...scheduled,...item}])),/#2/);
  }
});
test('CSV retains quoted titles, measurements and forecast values',()=>{
  const [row]=readEvents('kind,date,symbol,title,source,value,previous,forecast,unit\nmacro,2024-07-10,btcusdt,"Example, policy",https://example.org/calendar,0.1,0,-0.3,%');
  assert.equal(row.title,scheduled.title);assert.equal(row.previous,0);assert.equal(row.forecast,-0.3);
});
test('signed USD millions, missing final cell and overlapping daily rows',()=>{
  const table='Date\tIssuer\tTotal\n01 Jul 2024\t2\t(1,000.2)\n02 Jul 2024\t5\t0\n03 Jul 2024\t2\t-\n04 Jul 2024\t6\t';
  const rows=fromFundTable(table,'BTCUSDT');
  assert.deepEqual(rows.map(row=>row.value),[-1_000_200_000,0]);
  assert.equal(publication(rows[0]),undefined);
  assert.equal(mergeEvents(rows,rows).length,2);
  assert.throws(()=>fromFundTable('32 Feb 2024\t2','ETHUSDT'));
});
