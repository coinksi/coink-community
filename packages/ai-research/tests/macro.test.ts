import test from 'node:test';
import assert from 'node:assert/strict';
import {annualMacro} from '../macro.ts';

test('annual series retain gaps, reject cross-country data, later revisions and injected paths',async()=>{
  const query={country:'USA',measure:'inflation'} as const;
  const cutoff=Date.UTC(2025,10,1);
  const signal=new AbortController().signal;
  const row={countryiso3code:'USA',indicator:{id:'FP.CPI.TOTL.ZG'},date:'2024',value:2};
  const send=async(url:RequestInfo|URL,init?:RequestInit)=>{
    assert.equal(new URL(String(url)).hostname,'api.worldbank.org');
    assert.equal(init?.redirect,'error');
    return Response.json([{sourceid:'2',lastupdated:'2025-06-01'},[row,{...row,date:'2023',value:null}]]);
  };
  const result=await annualMacro(query,cutoff,signal,send);
  assert.deepEqual(result.observations,[{year:2023,value:null},{year:2024,value:2}]);
  await assert.rejects(annualMacro(query,Date.UTC(2025,1,1),signal,send),/revised/);
  await assert.rejects(annualMacro({...query,country:'JPN'},cutoff,signal,send),/Inconsistent/);
  await assert.rejects(annualMacro({...query,country:'../' as 'USA'},cutoff,signal,send));
});
