'use strict';
const assert = require('node:assert/strict');
global.window = global;
require('./data.js'); require('./draw.js');
const {pool,advance,random,candidates} = DrawPool;
for(const n of [36,41]) {
  const ids = Array.from({length:n},(_,i)=>String(i+1));
  const rng = random(20261230+n), keys=Object.keys(CLAW_DATA.capsuleMeta);
  const skin = id => Number(id)%3===0?'newyear':'';
  const count = Array(n).fill(0), last = Array(n).fill(-1), seq=[];
  let order=[], maxGap=0,minGap=Infinity,windows=0,bad=0;
  let p;
  for(let i=0;i<10000;i++) {
    if(i%29===0) p=pool(ids,keys,[10,24,n-1][(i/29)%3],skin,rng);
    p.prepare(order);
    const all=p.visible.concat(p.queue);
    assert.equal(new Set(all.map(c=>c.studentId)).size,n);
    assert.equal(new Set(all.map(c=>c.key)).size,n);
    const legal=new Set(candidates(ids,order));
    const choices=p.visible.filter(c=>legal.has(c.studentId));
    const ball=choices[Math.floor(rng()*choices.length)];
    assert.equal(ball.skinId,skin(ball.studentId));
    const id=Number(ball.studentId)-1;
    if(last[id]>=0){ minGap=Math.min(minGap,i-last[id]);maxGap=Math.max(maxGap,i-last[id]); }
    last[id]=i;count[id]++;seq.push(id);
    order=advance(order,ball.studentId,n);
    assert.notEqual(p.replace(ball,order).studentId,ball.studentId);
    if((i+1)%n===0)assert.equal(new Set(seq.slice(-n)).size,n);
    if(i>=49){const totals=Array(n).fill(0);for(const k of seq.slice(-50)) totals[k]++;windows++; if(Math.min(...totals)<1||Math.max(...totals)>3)bad++;}
  }
  console.log({n,windows,bad,minGap,maxGap,count});assert.equal(bad,0);
}
