import assert from 'node:assert/strict';
import test from 'node:test';
import {createCommunityResearchService, researchCatalog} from '../../packages/agent-api/research-api.ts';
import {researchOpenApi} from '../../packages/agent-api/research-openapi.ts';
import {researchResponseSchemas} from '../../shared/research-response.ts';
import {PROFESSIONAL_METHODS} from '../../shared/research-methods.ts';

test('public methods use one market cutoff, genuine order-flow units and synchronized basis',async t=>{
  const time=Date.now(),symbol='BTCUSDT';
  let stale=false;
  t.mock.method(globalThis,'fetch',async(input:string)=>{
    const url=new URL(input);
    switch(url.pathname.split('/').at(-1)) {
      case 'exchangeInfo':return Response.json({symbols:[{symbol,status:'TRADING',isSpotTradingAllowed:true,baseAsset:'BTC',quoteAsset:'USDT'}]});
      case 'klines':return Response.json(Array.from({length:120},(_,i)=>[(Math.floor(time/3600000)-119+i)*3600000,100+i,105+i,95+i,101+i,50]));
      case '24hr':return Response.json({symbol,closeTime:time,lastPrice:220,priceChangePercent:3,highPrice:224,lowPrice:162,volume:1000});
      case 'depth':return Response.json({bids:[[219,1]],asks:[[221,1]]});
      case 'aggTrades':return Response.json(Array.from({length:30},(_,a)=>({a,p:220+a/100,q:2,T:Number(url.searchParams.get('endTime'))-3000+a*100,m:a%2===0})));
      case 'premiumIndex':return Response.json({symbol,time:time-(stale?65000:0),markPrice:222.2,lastFundingRate:.001,nextFundingTime:time+3600000});
      case 'openInterest':return Response.json({symbol,time,openInterest:345});
      case 'fundingInfo':return Response.json([{symbol,fundingIntervalHours:8}]);
      default:throw Error('Unsupported replay source');
    }
  });
  const service=createCommunityResearchService();
  const run=async(method:string)=>researchResponseSchemas.evidence.parse(await service.run('evidence',{method,limit:120})).data.analysis;
  const catalog=researchCatalog('community');
  const spec=JSON.stringify(researchOpenApi('community'));
  for(const method of PROFESSIONAL_METHODS.slice(0,9)) {
    assert.ok(catalog.methods.includes(method));assert.ok(spec.includes(method));
    const result=await run(method),study=result.methodStudy!;
    assert.equal(study.status,'available',`${method}: ${study.limitations}`);
    assert.equal(study.method,method);
    if(method==='现货与永续基差')assert.ok(Math.abs(Number(study.values.basisPct)-1)<1e-8);
    if(method==='合约持仓与杠杆结构')assert.equal(study.values.openInterest,345);
    if(method==='成交量分布')assert.equal(study.values.total,60);
    assert.deepEqual(result.chart.structures?.map(v=>v.label)??[],study.levels.map(v=>v.label));
  }
  stale=true;
  assert.equal((await run('现货与永续基差')).methodStudy?.status,'unavailable');
  const hour=Math.floor(time/3600000)*3600;
  const studyInputs={
    相对强弱与板块轮动:{benchmark:{symbol:'ETHUSDT',source:'fixture',interval:'1h',quote:'USDT',
      closes:Array.from({length:21},(_,i)=>[hour-(21-i)*3600,90+i])}},
    期权波动率与偏度:{options:{base:'BTC',source:'fixture',observedAtMs:time-5000,expiryMs:time+86400000,
      points:[{type:'call',strike:225,delta:.25,iv:.7},{type:'put',strike:205,delta:-.25,iv:.8}]}},
    链上成本与资金行为:{chain:{asset:'BTC',source:'fixture',quote:'USDT',
      rows:[1,0].map(i=>({timeMs:(hour-i*3600)*1000,realizedPrice:200-i,inflow:150,outflow:140}))}},
  };
  for(const [method,input] of Object.entries(studyInputs)) {
    assert.equal((await run(method)).methodStudy?.status,'unavailable');
    const response=await service.run('evidence',{method,limit:120,studyInput:JSON.stringify(input)});
    const study=researchResponseSchemas.evidence.parse(response).data.analysis.methodStudy!;
    assert.notEqual(study.status,'unavailable',`${method}: ${study.limitations}`);
  }
});
