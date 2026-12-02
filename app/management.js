import {check,uid} from './model.js';
const tables=['accounts','parties','subcategories','tags','schedules','overrides','moves','links'];
const key=(table,row)=>table==='overrides'?row.key:row.id;
export function upgradeLedger(s){
  if(s.schema===2)return s;
  check(s.schema===1,'Unrecognized ledger version.');
  s.subcategories=[];s.bin=[];
  for(const tag of s.tags){
    let sub=s.subcategories.find(x=>x.major===tag.major&&x.name===tag.sub);
    if(!sub){sub={id:uid(),major:tag.major,name:tag.sub};s.subcategories.push(sub);}
    tag.subId=sub.id;
  }
  s.schema=2;return s;
}
export function classify(s,major,subId,newSub,concept,previous){
  const name=String(concept??'').trim();check(name,'Enter a concept name.');
  let sub=s.subcategories.find(x=>x.id===subId&&x.major===major);
  if(subId==='+'){
    const title=String(newSub??'').trim();check(title,'Enter the new subcategory.');
    sub=s.subcategories.find(x=>x.name.toLowerCase()===title.toLowerCase()&&x.major===major);
    if(!sub){sub={id:uid(),major,name:title};s.subcategories.push(sub);}
  }
  check(sub,'Select a subcategory for this major category.');
  const old=s.tags.find(x=>x.id===previous);
  if(old&&old.name===name&&old.subId===sub.id)return old.id;
  const t={id:uid(),major,subId:sub.id,sub:sub.name,name,color:old?.color??'#1d4ed8',archived:false};
  s.tags.push(t);return t.id;
}
export function renameSub(s,id,name){
  const sub=s.subcategories.find(x=>x.id===id);name=name.trim();
  check(sub&&name&&!s.subcategories.some(x=>x.id!==id&&x.major===sub.major&&x.name.toLowerCase()===name.toLowerCase()),'Choose a unique subcategory name.');
  sub.name=name;for(const t of s.tags.filter(x=>x.subId===id))t.sub=name;
}
export function related(s,table,id){
  const tags=new Set(table==='subcategories'?s.tags.filter(x=>x.subId===id).map(x=>x.id):table==='tags'?[id]:[]);
  const uses=x=>tags.has(x.tag)||(['accounts','parties'].includes(table)&&(x.from===id||x.to===id));
  const schedules=new Set(s.schedules.filter(p=>p.id===id||p.terms.some(uses)||s.overrides.some(o=>o.key.startsWith(p.id+'/')&&uses(o))).map(p=>p.id));
  const linked=new Set(s.links.filter(l=>schedules.has(l.key.split('/')[0])).map(l=>l.move));
  return {tags,uses,schedules,movements:s.moves.filter(m=>uses(m)||linked.has(m.id)||schedules.has(m.owner))};
}
export function deleteItem(s,table,id,options={}){
  check(['schedules','accounts','parties','subcategories','tags','moves'].includes(table)&&s[table].some(x=>x.id===id),'The selected record no longer exists.');
  const before=Object.fromEntries(tables.map(k=>[k,structuredClone(s[k])]));
  const dep=related(s,table,id),moveIds=new Set(table==='moves'?[id]:[]);
  if(table==='accounts'&&options.reassign){
    check(options.reassign!==id&&s.accounts.some(a=>a.id===options.reassign),'Choose another account.');
    for(const p of s.schedules)for(const t of p.terms){if(t.from===id)t.from=options.reassign;if(t.to===id)t.to=options.reassign;}
    for(const o of s.overrides){if(o.from===id)o.from=options.reassign;if(o.to===id)o.to=options.reassign;}
    dep.schedules.clear();
  }
  if(table==='subcategories'&&options.reclass){
    const sub=s.subcategories.find(x=>x.id===options.reclass),old=s.subcategories.find(x=>x.id===id);
    check(sub&&sub.major===old.major&&sub.id!==id,'Choose another subcategory within this major category.');
    for(const t of s.tags.filter(t=>t.subId===id)){t.subId=sub.id;t.sub=sub.name;}
    dep.schedules.clear();dep.tags.clear();
  }
  for(const m of s.moves){
    const links=s.links.filter(l=>l.move===m.id),own=links.filter(l=>dep.schedules.has(l.key.split('/')[0]));
    const shared=links.some(l=>!dep.schedules.has(l.key.split('/')[0]));
    if(dep.uses(m)||((own.length||dep.schedules.has(m.owner))&&(!shared||options.wholeShared)))moveIds.add(m.id);
    else if(dep.schedules.has(m.owner))delete m.owner;
  }
  s.links=s.links.filter(l=>!moveIds.has(l.move)&&!dep.schedules.has(l.key.split('/')[0]));
  s.moves=s.moves.filter(m=>!moveIds.has(m.id));
  s.overrides=s.overrides.filter(o=>!dep.schedules.has(o.key.split('/')[0]));
  s.schedules=s.schedules.filter(p=>!dep.schedules.has(p.id));
  s.tags=s.tags.filter(t=>!dep.tags.has(t.id));s[table]=s[table].filter(x=>x.id!==id);
  const changes=[];
  for(const k of tables){
    const current=new Map(s[k].map(x=>[key(k,x),x]));
    for(const row of before[k]){
      const after=current.get(key(k,row))??null;
      if(JSON.stringify(row)!==JSON.stringify(after))changes.push({table:k,id:key(k,row),before:row,after:structuredClone(after)});
    }
  }
  s.bin.push({id:uid(),name:options.name??table,date:new Date().toISOString(),changes});
  return changes;
}
export function recover(s,id){
  const item=s.bin.find(x=>x.id===id);check(item,'Recovery entry missing.');
  for(const ch of item.changes){
    check(tables.includes(ch.table)&&key(ch.table,ch.before)===ch.id,'Invalid recovery entry.');
    const list=s[ch.table],i=list.findIndex(x=>key(ch.table,x)===ch.id);
    check(JSON.stringify(list[i]??null)===JSON.stringify(ch.after),'A dependent record changed. Restore later deletions first or use a backup.');
    if(i<0)list.push(structuredClone(ch.before));else list[i]=structuredClone(ch.before);
  }
  s.bin=s.bin.filter(x=>x.id!==id);
}
