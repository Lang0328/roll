'use strict';
window.classBackup = ({workshop,allowed,notify,normalizeEnvelope,STORE_KEY,BACKUP_KEY,snapshot,restored}) => {
  let busy = false;
  const format = 'starr-full/1';
  function download(prefix) {
    const data = {format, state:snapshot(), designs:workshop.designs()};
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
    a.download = prefix+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';
    a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function exportAll() {
    if(busy || !allowed()) return;
    try { download('星斗全量备份'); notify('已生成全部班级和工坊备份，请检查下载目录'); }
    catch { notify('无法生成完整备份，请检查工坊存储权限'); }
  }
  async function importFile(file) {
    if(busy || !allowed()) return;
    busy=true;
    let rollback;
    try {
      const data = JSON.parse(await file.text());
      const s = data.state, rows = data.designs;
      if(data.format!==format || s.version!==4 || !Array.isArray(rows) || new Set(rows.map(r=>r.id)).size!==rows.length) throw Error();
      const clean = normalizeEnvelope(s);
      const ids = Object.keys(snapshot().classes);
      if(!ids.includes(s.activeClass) || Object.keys(s.classes).length!==ids.length) throw Error();
      for(const id of ids){
        const c = clean.classStore[id], raw = s.classes[id];
        if(!c || raw.className!==c.className || !raw.skins || !Array.isArray(raw.drawOrder) || JSON.stringify(raw.drawOrder)!==JSON.stringify(c.drawOrder)) throw Error();
        for(const [i,p] of c.students.entries()){
          const old = raw.students[i];
          if(old.id!==p.id || old.points!==p.points || p.name!==old.name || !Array.isArray(old.history) || p.history.length!==old.history.length) throw Error();
        }
        for(const [owner,item] of Object.entries(raw.skins)){
          if(c.skins[owner]?.active!==item.active || !item.owned.every(k=>c.skins[owner].owned.includes(k))) throw Error();
        }
      }
      const designs = await workshop.rebuild(rows);
      if(!allowed() || !confirm(`恢复 ${ids.length} 个班级和 ${rows.length} 个工坊作品？将覆盖所有班级数据，并下载恢复前备份。`)) return;
      download('星斗恢复前备份');
      const text = JSON.stringify({version:4,activeClass:s.activeClass,classes:clean.classStore,savedAt:Date.now()});
      await workshop.replaceAll(designs,()=>{
        if(!allowed()) throw Error();
        const prev = [STORE_KEY,BACKUP_KEY].map(k=>[k,localStorage.getItem(k)]);
        rollback = ()=>prev.forEach(([k,v])=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v));
        for(const [k] of prev){localStorage.setItem(k,text);if(localStorage.getItem(k)!==text)throw Error();}
      });
      rollback=null;
      restored();
    } catch {
      try {rollback?.();notify('导入失败，请检查完整备份文件及可用空间');}
      catch {notify('恢复未完成，请保留恢复前备份并检查存储空间');}
    } finally {busy=false;}
  }
  return {exportAll, importFile};
};
