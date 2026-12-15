const test=require('node:test');const assert=require('node:assert/strict');const {summarize,parseCSV}=require('../vbt/core.js');
test('set and threshold',()=>{const s=summarize(80,[.7,.67,.64,.59,.53],15);assert.equal(s.volumeKg,400);assert.equal(s.firstCrossing,4);assert.ok(Math.abs(s.finalLoss-24.285714)<.001)});
test('running best and no velocity',()=>{assert.equal(summarize(80,[.6,.8,.7],10).firstCrossing,3);assert.equal(summarize(80,[],15,5).meanVelocity,null)});
test('reject invalid',()=>{assert.throws(()=>summarize(80,[0]));assert.throws(()=>summarize(80,[.5],15,2))});
test('CSV order and duplicate validation',()=>{const h='date,exercise,set,load_kg,rep,mv_m_s\n';const a='2026-12-16,squat,1,80,2,0.6';const b='2026-12-16,squat,1,80,1,0.7';assert.deepEqual(parseCSV(h+a+'\n'+b)[0].velocities,[.7,.6]);assert.throws(()=>parseCSV(h+a));assert.throws(()=>parseCSV(h+b+'\n'+b))});
