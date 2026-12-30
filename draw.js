'use strict';
// A round is a permutation. In the next round a name may move at most
// 50-N places later. This bounds the gap even across a round boundary.
(function (root) {
  let nonce = 0;
  function random(seed = Date.now() ^ (++nonce * 2654435761) ^ Math.floor(Math.random()*4294967296)) {
    return () => {
      let t = seed = (seed + 0x6d2b79f5) | 0;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function shuffle(list, rng) {
    const a = list.slice();
    for(let i=a.length-1;i>0;i--){const j=Math.floor(rng()*(i+1)); [a[i],a[j]]=[a[j],a[i]];}
    return a;
  }
  // Persist the previous full round followed by the current prefix.
  function advance(order, id, n) {
    const next = order.concat(id);
    return next.length === 2*n ? next.slice(n) : next;
  }
  function candidates(ids, order) {
    const n = ids.length, at = order.length % n;
    const prev = order.length >= n ? order.slice(0,n) : [];
    const used = new Set(order.slice(prev.length));
    const left = ids.filter(id => !used.has(id));
    if (!prev.length) return left;
    const first = prev.findIndex(id => !used.has(id));
    if (at >= first + 50 - n) return [prev[first]];
    // Cooldown at round boundaries prevents consecutive calls.
    const recent = new Set(order.slice(-Math.min(5, n-1)));
    const cool = left.filter(id => !recent.has(id));
    return cool.length ? cool : left;
  }
  function pool(ids, keys, size, skin, rng = random()) {
    const colors = shuffle(keys,rng);
    const queue = shuffle(ids,rng).map(studentId=>({studentId,key:colors.pop(),skinId:skin(studentId)}));
    const visible = queue.splice(0, Math.min(size, ids.length-1));
    // Swap in a due student if none of the displayed balls can be drawn.
    function prepare(order) {
      const legal = new Set(candidates(ids,order));
      if (visible.some(c => legal.has(c.studentId))) return null;
      const i = queue.findIndex(c => legal.has(c.studentId));
      const j = Math.floor(rng()*visible.length);
      const out = visible[j]; visible[j] = queue[i]; queue[i] = out;
      return {out, incoming:visible[j]};
    }
    function replace(ball,order) {
      const index = visible.indexOf(ball);
      if(index<0) throw Error('Unknown capsule');
      const legal = new Set(candidates(ids,order));
      const i = queue.findIndex(c => legal.has(c.studentId));
      const incoming = queue.splice(i<0 ? 0 : i,1)[0];
      visible[index] = incoming;
      colors.unshift(ball.key);
      queue.push({...ball,key:colors.pop()});
      return incoming;
    }
    return {visible,queue,prepare,replace};
  }
  root.DrawPool = {random,shuffle,advance,candidates,pool};
})(globalThis);
