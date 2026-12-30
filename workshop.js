// 图片和配方单独存放；积分存档只引用稳定的皮肤 ID。
'use strict';
window.createWorkshop = function ({ allowed, update, notify }) {
  const dialog = document.createElement('dialog');
  dialog.id = 'atelier';
  dialog.setAttribute('aria-labelledby', 'atTitle');
  document.body.append(dialog);
  const q = s => dialog.querySelector(s);
  const items = new Map();
  let db, draft, picture, generation = 0, busy = false, drag;
  const blank = () => ({ id: 'custom-' + crypto.randomUUID(), name: '', price: 5, lastDay: '', mode: 'cover', color: '#ffbf51', belt: '#14746b', band: true, zoom: 100, angle: 0, opacity: 100, x: 0, y: 0, source: '', status: 'draft' });
  const image = async src => { const img = new Image(); img.src = src; await img.decode(); return img; };
  const fail = text => { if (dialog.open && q('#atMsg')) q('#atMsg').textContent = text; else notify(text); };
  function paint(canvas, d, img) {
    const ctx = canvas.getContext('2d');
    const r = 227;
    ctx.clearRect(0, 0, 512, 512);
    ctx.save(); ctx.translate(256,256);
    ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.clip();
    ctx.fillStyle = d.color; ctx.fill();
    const draw = () => {
      if (!img) return;
      ctx.save(); ctx.globalAlpha = d.opacity / 100;
      ctx.translate(d.x,d.y); ctx.rotate(d.angle * Math.PI/180);
      const ratio = d.zoom / 100 * (d.mode === 'cover' ? 454 / Math.min(img.width,img.height) : 255 / Math.max(img.width,img.height));
      const w = img.width * ratio, h = img.height * ratio;
      ctx.drawImage(img,-w/2,-h/2,w,h); ctx.restore();
    };
    if (d.mode === 'cover') draw();
    if (d.band) {
      ctx.beginPath(); ctx.moveTo(-240,-24); ctx.quadraticCurveTo(0,19,240,-24); ctx.lineTo(240,13); ctx.quadraticCurveTo(0,56,-240,13); ctx.closePath();
      ctx.fillStyle = d.belt; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = '#282a28'; ctx.stroke();
      ctx.beginPath(); ctx.arc(0,14,29,0,Math.PI*2); ctx.fillStyle = '#ffdb7b'; ctx.fill(); ctx.stroke();
    }
    if (d.mode === 'sticker') draw();
    const shine = ctx.createRadialGradient(-44,-74,100,0,0,r);
    shine.addColorStop(0,'#ffffff00'); shine.addColorStop(.82,'#40212230'); shine.addColorStop(1,'#35171970');
    ctx.fillStyle = shine; ctx.fillRect(-230,-230,460,460);
    ctx.beginPath(); ctx.ellipse(-103,-148,58,18,-.57,0,Math.PI*2); ctx.fillStyle = '#ffffffaf'; ctx.fill();
    ctx.beginPath(); ctx.arc(-172,-83,12,0,Math.PI*2); ctx.fill();
    ctx.restore(); ctx.beginPath(); ctx.arc(256,256,r,0,Math.PI*2); ctx.lineWidth = 10; ctx.strokeStyle = '#292924'; ctx.stroke();
  }
  const blob = canvas => new Promise((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(), 'image/webp', .92));
  function register(row) {
    const old = items.get(row.id);
    if (old) URL.revokeObjectURL(old.url);
    items.set(row.id, { ...row, url: URL.createObjectURL(row.art) });
  }
  async function load() {
    try {
      db = await new Promise((resolve,reject) => {
        const req = indexedDB.open('starr-skin-workshop',1);
        req.onupgradeneeded = () => req.result.createObjectStore('skins',{ keyPath: 'id' });
        req.onerror = () => reject(req.error);
        req.onsuccess = () => resolve(req.result);
      });
      const rows = await new Promise((resolve,reject) => {
        const req = db.transaction('skins').objectStore('skins').getAll();
        req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
      });
      rows.forEach(register);
      update([...items.values()]);
    } catch { db = null; notify('无法读取皮肤工坊，请检查浏览器存储权限'); }
  }
  async function save(status) {
    if (busy || !allowed() || !dialog.open) return;
    if (!picture) return fail('请先上传一张图片');
    if (!draft.name.trim() || !q('form').reportValidity()) return fail('请填写名称和正确的价格、日期');
    const design = { ...draft, status, name: draft.name.trim() };
    const token = generation;
    busy = true;
    try {
      const row = { ...design, art: await blob(q('canvas')) };
      if (!allowed() || !dialog.open || generation !== token) return;
      await new Promise((resolve,reject) => {
        const tx = db.transaction('skins','readwrite');
        tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
        tx.objectStore('skins').put(row);
      });
      register(row);
      if (dialog.open && generation === token) dialog.close();
      update([...items.values()], row.status === 'live' ? row.id : null);
      notify(status === 'live' ? '已发布到自定义皮肤' : status === 'off' ? '已下架，已购同学仍可穿戴' : '草稿已保存');
    } catch { fail('保存失败，请检查浏览器存储空间'); }
    finally { busy = false; }
  }
  function exportPack(row) {
    const { art, url, id, status, ...design } = row;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ format: 'starr-skin/1', design })],{ type:'application/json' }));
    a.download = row.name + '.skin.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  function importDesign(pack) {
    const p = pack?.design;
    if (pack?.format !== 'starr-skin/1' || !p || !/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p.source)) throw Error();
    const d = blank();
    for (const [key,min,max] of [['price',1,9999],['zoom',20,400],['angle',-180,180],['opacity',1,100],['x',-256,256],['y',-256,256]]) {
      if (!Number.isInteger(p[key]) || p[key]<min || p[key]>max) throw Error();
      d[key] = p[key];
    }
    for (const k of ['color','belt']) { if (!/^#[0-9a-f]{6}$/i.test(p[k])) throw Error(); d[k] = p[k]; }
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length>16 || !['cover','sticker'].includes(p.mode) || typeof p.band !== 'boolean' || !/^(\d{4}-\d\d-\d\d)?$/.test(p.lastDay)) throw Error();
    return Object.assign(d,{name:p.name,mode:p.mode,band:p.band,lastDay:p.lastDay});
  }
  async function readPicture(file, pack) {
    if (!file || busy || !allowed()) return;
    const token = generation;
    busy = true;
    try {
      let next, img;
      if (pack) {
        if (file.size > 8*1024*1024) throw Error();
        const data = JSON.parse(await file.text()); next = importDesign(data);
        img = await image(data.design.source);
      } else {
        if (file.size > 15*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error();
        const src = URL.createObjectURL(file);
        try { img = await image(src); } finally { URL.revokeObjectURL(src); }
      }
      const scale = Math.min(1,1024/Math.max(img.width,img.height));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width*scale)); c.height = Math.max(1, Math.round(img.height*scale));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      const source = c.toDataURL('image/webp',.92);
      const decoded = await image(source);
      if (token !== generation || !allowed() || !dialog.open) return;
      if (pack) { next.source = source; editor(next,decoded); }
      else { picture = decoded; Object.assign(draft,{ source, x:0, y:0 }); refresh(); }
      fail(pack ? '已导入为新作品，确认后可发布' : '');
    } catch { fail(pack ? '皮肤包无效或超过 8 MB' : '请选择 15 MB 以内的 JPG、PNG 或 WebP 图片'); }
    finally { busy = false; }
  }
  function refresh() {
    paint(q('canvas'),draft,picture);
    q('#atLabel').textContent = draft.name.trim() || '我的扭蛋';
    q('#atCost').textContent = (draft.price || 0) + ' 星';
    for (const o of dialog.querySelectorAll('output')) o.textContent = draft[o.dataset.for] + (o.dataset.for === 'angle' ? '°' : '%');
  }
  function editor(d, img) {
    generation++; draft = d; picture = img; drag = null;
    const saved = items.get(d.id);
    const range = (k,label,min,max) => `<label class="atRange">${label}<input name="${k}" type="range" min="${min}" max="${max}"><output data-for="${k}"></output></label>`;
    dialog.innerHTML = `<header><h2 id="atTitle">${saved ? '编辑皮肤' : '制作皮肤'}</h2><button class="btn" id="atBack">返回工坊</button></header>
      <div class="atGrid"><div class="atPreview"><canvas width="512" height="512" aria-label="拖动调整图案位置" tabindex="0"></canvas><strong id="atLabel"></strong><b id="atCost"></b><small>拖动图案或按方向键移动</small></div>
      <form><label class="atUpload btn">${img ? '更换图片' : '＋ 上传图片'}<input type="file" id="atImage" accept="image/jpeg,image/png,image/webp"></label>
      <div class="atPair"><label>皮肤名称<input name="name" required maxlength="16" placeholder="给作品起个名字"></label><label>兑换星数<input name="price" required type="number" min="1" max="9999"></label></div>
      <div class="atPair"><label>图片样式<select name="mode"><option value="cover">全覆盖</option><option value="sticker">正面贴纸</option></select></label><label>底色<input type="color" name="color"></label></div>
      ${range('zoom','缩放',20,400)}${range('angle','旋转',-180,180)}${range('opacity','透明度',1,100)}
      <div class="atTools"><label><input name="band" type="checkbox"> 腰带</label><input aria-label="腰带颜色" type="color" name="belt"><button type="button" class="btn" id="atReset">重置位置</button></div>
      <label>兑换截止日 · 北京时间，留空为永久<input name="lastDay" type="date" min="2000-01-01" max="9999-12-31"></label></form></div>
      <p role="status" id="atMsg"></p><footer><button class="btn" id="atCancel">取消</button><button class="btn" id="atDraft">${saved && saved.status !== 'draft' ? '保存并下架' : '保存草稿'}</button><button class="btn btn--primary" id="atPublish">${saved?.status === 'live' ? '更新发布' : '发布皮肤'}</button></footer>`;
    const form = q('form');
    form.onsubmit = e => e.preventDefault();
    for (const el of form.elements) if (el.name) {
      if (el.type === 'checkbox') el.checked = d[el.name]; else el.value = d[el.name];
      el.oninput = () => {
        d[el.name] = el.type === 'checkbox' ? el.checked : typeof d[el.name] === 'number' ? Number(el.value) : el.value;
        refresh();
      };
    }
    q('#atBack').onclick = library; q('#atCancel').onclick = () => dialog.close();
    q('#atPublish').onclick = () => save('live'); q('#atDraft').onclick = () => save(saved && saved.status !== 'draft' ? 'off' : 'draft');
    q('#atImage').onchange = e => { readPicture(e.target.files[0],false); e.target.value = ''; };
    q('#atReset').onclick = () => { d.x = d.y = d.angle = 0; d.zoom = 100; form.elements.angle.value = 0; form.elements.zoom.value = 100; refresh(); };
    const canvas = q('canvas');
    const move = (x,y) => { d.x = Math.round(Math.max(-256,Math.min(256,x))); d.y = Math.round(Math.max(-256,Math.min(256,y))); refresh(); };
    canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); drag = {x:e.clientX,y:e.clientY,dx:d.x,dy:d.y}; };
    canvas.onpointermove = e => { if (drag && canvas.hasPointerCapture(e.pointerId)) move(drag.dx + (e.clientX-drag.x)*512/canvas.clientWidth, drag.dy + (e.clientY-drag.y)*512/canvas.clientHeight); };
    canvas.onkeydown = e => { if (e.key.startsWith('Arrow')) { e.preventDefault(); move(d.x+5*((e.key==='ArrowRight')-(e.key==='ArrowLeft')),d.y+5*((e.key==='ArrowDown')-(e.key==='ArrowUp'))); } };
    refresh(); dialog.scrollTop = 0;
  }
  function library() {
    if (!allowed()) return;
    generation++;
    dialog.innerHTML = `<header><h2 id="atTitle">皮肤工坊</h2><button class="btn" id="atClose">关闭</button></header><p>作品保存在这台设备的浏览器里。换电脑时，请先导出皮肤包。</p>
    <div class="atTools"><button class="btn btn--primary" id="atNew">＋ 制作皮肤</button><label class="btn atUpload">导入皮肤包<input id="atImport" type="file" accept=".json"></label></div><p id="atMsg" role="status"></p><div id="atList"></div>`;
    q('#atClose').onclick = () => dialog.close(); q('#atNew').onclick = () => editor(blank(),null);
    q('#atImport').onchange = e => readPicture(e.target.files[0],true);
    if (!items.size) q('#atList').textContent = '还没有作品。上传一张图片，制作第一款班级限定皮肤吧！';
    for (const row of [...items.values()].reverse()) {
      const card = document.createElement('div'); card.className = 'atRow';
      card.innerHTML = `<img alt=""><div><strong></strong><small></small></div><button class="btn">编辑</button><button class="btn">导出</button>`;
      card.querySelector('img').src = row.url; card.querySelector('strong').textContent = row.name;
      const expired = row.lastDay && Date.now() >= Date.parse(row.lastDay+'T00:00:00+08:00')+86400000;
      card.querySelector('small').textContent = `${row.price} 星 · ${row.status === 'draft' ? '草稿' : row.status === 'off' ? '已下架' : expired ? '已到期' : '已发布'}`;
      card.querySelector('button').onclick = async () => {
        const token = generation;
        try { const img = await image(row.source); if (token === generation && allowed()) { const {url,art,...copy} = row; editor(copy,img); } } catch { fail('无法打开图片'); }
      };
      card.lastElementChild.onclick = () => { if (allowed()) exportPack(row); };
      q('#atList').append(card);
    }
    dialog.scrollTop = 0;
  }
  dialog.onclose = () => { if (!dialog.open) { generation++; picture = draft = null; dialog.replaceChildren(); } };
  function designs() {
    if (!db || busy) throw Error('工坊不可用');
    return [...items.values()].map(({url,art,...row})=>row);
  }
  async function rebuild(rows) {
    const result = [];
    for (const row of rows) {
      if (!/^custom-[a-f0-9-]{36}$/.test(row.id) || !['draft','live','off'].includes(row.status)) throw Error();
      const d = importDesign({format:'starr-skin/1',design:row});
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      paint(canvas,d,await image(row.source));
      result.push({...d,id:row.id,status:row.status,source:row.source,art:await blob(canvas)});
    }
    return result;
  }
  function replaceAll(rows, commit) {
    return new Promise((resolve,reject)=>{
      const tx = db.transaction('skins','readwrite');
      tx.oncomplete = resolve; tx.onabort = ()=>reject(tx.error);
      const store = tx.objectStore('skins');
      store.clear();
      rows.forEach(row=>store.add(row));
      store.count().onsuccess = ()=>{ try { commit(); } catch { tx.abort(); } };
    });
  }
  return { load, designs, rebuild, replaceAll, open() { if (!allowed()) return; if (!db) return notify('工坊不可用，请允许本地存储'); library(); dialog.showModal(); }, close() { if (dialog.open) dialog.close(); } };
};
