import {upgradeLedger} from './management.js';
import {blank,validate,uid,check,summary,today} from './model.js';
let db;
export async function openStore(){
  db=await new Promise((resolve,reject)=>{
    const r=indexedDB.open('Wallapp',2);
    r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('ledger'))r.result.createObjectStore('ledger');};
    r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
    r.onblocked=()=>reject(Error('Close other Wallapp windows and try again.'));
  });
  db.onversionchange=()=>db.close();
  return transaction(null,null);
}
export function transaction(expected,edit,op){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('ledger','readwrite'),table=tx.objectStore('ledger');
    let result,reason;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(reason??tx.error??Error('Save interrupted. Your previous records are intact.'));
    const r=table.get('active');
    r.onsuccess=()=>{
      try{
        result=r.result??{rev:uid(),data:blank(),lastOp:null,backup:null};
        if(result.data.schema===1){upgradeLedger(result.data);validate(result.data);result.rev=uid();table.put(result,'active');}
        if(edit){
          if(op&&op===result.lastOp)return;
          check(result.rev===expected,'The ledger changed in another window. Close this draft and review the current record before saving.');
          edit(result);
          validate(result.data);result.rev=uid();
          if(result.backup?.justSaved){delete result.backup.justSaved;result.backup.hashRev=result.rev;}
          result.lastOp=op;table.put(result,'active');
        }else if(!r.result)table.put(result,'active');
      }catch(e){reason=e;tx.abort();}
    };
  });
}
export function canonical(v){
  if(Array.isArray(v))return '['+v.map(canonical).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
  return JSON.stringify(v);
}
async function digest(v){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(v)))),b=>b.toString(16).padStart(2,'0')).join('');}
const tables=['accounts','parties','tags','moves','schedules','overrides','links'];
const counts=s=>Object.fromEntries((s.schema===2?[...tables,'subcategories','bin']:tables).map(k=>[k,s[k].length]));
function controls(s,date){const f=summary(s,date);return {current:String(f.current),real:String(f.real),debt:String(f.debt),undefined:String(f.accounts['?'])};}
export async function backup(s){
  const comparisonDate=today(s.zone);
  const payload={format:'Wallapp',schemaVersion:s.schema,exportedAt:new Date().toISOString(),comparisonDate,counts:counts(s),controls:controls(s,comparisonDate),ledger:s};
  return {payload,integrity:{algorithm:'SHA-256',digest:await digest(payload)}};
}
export async function parseBackup(file){
  const raw=JSON.parse(await file.text()),p=raw?.payload;
  check(p?.format==='Wallapp'&&[1,2].includes(p.schemaVersion)&&p.schemaVersion===p.ledger?.schema,'Unsupported Wallapp backup.');
  check(raw.integrity?.algorithm==='SHA-256'&&raw.integrity.digest===await digest(p),'The backup integrity check failed.');
  validate(p.ledger);
  check(canonical(counts(p.ledger))===canonical(p.counts)&&canonical(controls(p.ledger,p.comparisonDate))===canonical(p.controls),'Record counts or control totals do not match.');
  upgradeLedger(p.ledger);return p;
}
export function csv(s,rows,label,tag){
  const literal=v=>/^[\s]*[=+\-@\t\r]/.test(v)?"'"+v:v;
  const quote=v=>'"'+String(v).replaceAll('"','""')+'"';
  const decimal=n=>{const v=BigInt(n),a=v<0n?-v:v;return (v<0n?'-':'')+String(a/100n)+'.'+String(a%100n).padStart(2,'0');};
  const lines=[['ID','Actual date','Direction','Magnitude','Signed effect','Currency','Money From','Money To','Major','Subcategory','Concept','Notes','Occurrences','Date status','Amount status','Cash treatment']];
  for(const m of rows){const c=tag(s,m.tag);lines.push([m.id,m.date,m.type,decimal(m.amount),decimal(m.cashEffect==='opening'?0:m.type==='In'?m.amount:m.type==='Out'?-BigInt(m.amount):0),'COP',...[label(s,m.from),label(s,m.to),c.major,c.sub,c.name,m.notes??''].map(literal),s.links.filter(a=>a.move===m.id).map(a=>a.key).join(' | '),m.unknownDate?'Unknown':'Recorded',m.estimated?'Estimated':'Recorded',m.cashEffect==='opening'?'Included in opening balance':'Posted']);}
  return '\uFEFF'+lines.map(row=>row.map(quote).join(',')).join('\r\n');
}
export async function saveFile(text,name,mime){
  const blob=new Blob([text],{type:mime});
  if(window.showSaveFilePicker){
    const handle=await window.showSaveFilePicker({suggestedName:name});
    const out=await handle.createWritable();await out.write(blob);await out.close();return true;
  }
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return false;
}
