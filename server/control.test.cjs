const { test }=require('node:test');
const assert=require('node:assert/strict');
const { minutes,webUrl,schedule,deadline }=require('./control.cjs');
test('runtime accepts six-hour budget and reserves backup time',()=>{
  assert.equal(minutes('360'),360);
  assert.equal(deadline(1000,360),1000+352*60000);
  for(const n of [0,14,361,'x',15.5,Infinity])assert.throws(()=>minutes(n));
});
test('URL input is data, with query strings intact; script URLs rejected',()=>{
  assert.equal(webUrl('arena.ai/?a=1&b=2'),'https://arena.ai/?a=1&b=2');
  for(const u of ['file:///etc/passwd','javascript://alert(1)','https://user:pass@example.com'])assert.throws(()=>webUrl(u));
});
test('UTC schedule validates all hours and supports disabled schedules',()=>{
  assert.deepEqual(schedule({hours:[12,0,12],minutes:360}),{hours:[0,12],minutes:360});
  assert.deepEqual(schedule({hours:[],minutes:15}),{hours:[],minutes:15});
  for(const hours of [[24],[-1],['0'],null])assert.throws(()=>schedule({hours,minutes:360}));
});
