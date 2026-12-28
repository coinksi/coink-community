import test from 'node:test';
import assert from 'node:assert/strict';
import { calculate, parsePanel, splitPanel, streamProse } from '../reply-panel.ts';

const example = {
  title: 'Fees', basis: 'Assumed one-way volume × fee',
  inputs: [['amount','Order value',0,10_000,0.1,2000]],
  cases: [['Maker',{bps:3}],['Taker',{bps:8}]],
  metrics: [['Fees',['/',['*','amount','bps'],10_000],'USD',1]],
};
const raw = JSON.stringify(example);
const block = '```coink-panel\n'+raw+'\n```';

test('the same amount is evaluated against each plan, including zero and decimal edits', () => {
  const panel=parsePanel(raw)!;
  assert.ok(panel);
  const fee=panel.metrics[0][1];
  assert.deepEqual(panel.cases!.map(([,values])=>calculate(fee,{...values,amount:2000})),[0.6,1.6]);
  assert.equal(calculate(fee,{amount:0,bps:3}),0);
  assert.equal(calculate(fee,{amount:12.5,bps:8}),0.01);
  assert.equal(calculate(['/','amount',0],{amount:100}),undefined);
});

test('reject unknown operations, remote actions, missing facts, non-finite values and invalid bounds', () => {
  let deep:unknown='amount';
  for(let i=0;i<50;i++)deep=['+',deep,1];
  for(const override of [
    {action:'fetch'}, {basis:'<script>alert()</script>'}, {title:'guaranteed profits'},
    {cases:[['x',{bps:3}],['y',{fee:7}]]}, {cases:[['x',{amount:3}],['y',{amount:7}]]},
    {inputs:[['amount','order',0,10,1,15]]}, {inputs:[...example.inputs,...example.inputs]},
    {inputs:[['constructor','test',0,1,1,0]]}, {inputs:[],cases:undefined},
    ...[deep,['eval','amount',2],['/',4,0],['+',1,'constructor'],'unknown','amount*2',null].map(
      expr=>({metrics:[['Cost',expr,'USD']]})
    ),
  ])assert.equal(parsePanel(JSON.stringify({...example,...override})),undefined);
  assert.equal(parsePanel(raw.replace('10000','1e500')),undefined);
  assert.equal(parsePanel(raw+' '.repeat(6000)),undefined);
});

test('preserves tutorial code, ordinary prose and surrounding text when the panel cannot render', () => {
  const text='Default fees [e2].';
  assert.deepEqual(splitPanel(text),{answer:text});
  assert.deepEqual(splitPanel(text+'\r\n'+block),{answer:text,panel:raw});
  assert.equal(splitPanel(block).answer,'Fees · '+example.basis);
  const tutorial='Example\n````md\n'+block+'\n````';
  assert.deepEqual(splitPanel(tutorial),{answer:tutorial});
  assert.deepEqual(splitPanel(text+'\n```coink-panel\n{'),{answer:text});
  assert.deepEqual(splitPanel(text+'\n```coink-panel\ninvalid\n```\nMore'),{answer:text+'\nMore'});
});

test('streamed output hides the panel across split markers, passes other code and resets on discarded drafts',()=>{
  for(const size of [1,3,50,1000]){
    let seen='';
    const send=streamProse(delta=>seen+=delta.text);
    const emit=(text:string)=>send({role:'lead',channel:'answer',text});
    const text='Some analysis [e1].\n'+block+'\nAdditional findings.';
    for(let i=0;i<text.length;i+=size)emit(text.slice(i,i+size));
    assert.equal(seen,'Some analysis [e1].\nAdditional findings.');
    emit('\n```coink-panel\n{');
    send({role:'lead',channel:'discard',text:''});
    seen='';
    const code='````markdown\n'+block+'\n````\n';
    emit(code);
    assert.equal(seen,code);
  }
});
