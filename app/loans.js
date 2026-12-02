import {check,dateOK,month,uid} from './model.js';
const SCALE=1000000000000n;
const cents=x=>BigInt(x??0);
const min=(a,b)=>a<b?a:b;
const max=(a,b)=>a>b?a:b;
const round=(a,b)=>(a+b/2n)/b;
const sum=(list,fn)=>list.reduce((a,x)=>a+fn(x),0n);
export function rates(ea,em){
  const parse=v=>v==null||String(v).trim()===''?null:Number(String(v).replace(',','.'));
  const annual=parse(ea),monthly=parse(em);
  for(const v of [annual,monthly])if(v!==null)check(Number.isFinite(v)&&v>=0,'Enter a nonnegative effective rate.');
  check(annual!==null||monthly!==null,'Enter EA or EM. Enter 0 for an interest-free loan.');
  const converted=annual===null?null:100*Math.expm1(Math.log1p(annual/100)/12);
  if(monthly!==null&&converted!==null)check(Math.abs(monthly-converted)<=0.0051,'EA and EM disagree. Enter one rate or correct the pair.');
  const m=monthly??converted;check(m<=100,'Monthly rate exceeds the supported range.');
  return {monthly:m,annual:100*Math.expm1(12*Math.log1p(m/100)),units:String(Math.round(m*Number(SCALE)/100))};
}
export function installment(principal,count,units){
  const p=cents(principal),r=cents(units);
  check(p>0n&&Number.isInteger(count)&&count>=1&&count<=1200,'Use a positive principal and 1–1,200 monthly installments.');
  if(!r)return round(p,BigInt(count));
  const precision=SCALE*SCALE;let discount=precision,sum=0n;
  for(let i=0;i<count;i++){discount=round(discount*SCALE,SCALE+r);sum+=discount;}
  return round(p*precision,sum);
}
export function validateContract(c){
  check(c&&['fixed','manual'].includes(c.mode)&&dateOK(c.date)&&dateOK(c.effective)&&Number.isInteger(c.start)&&c.start>=0,'Invalid loan dates or type.');
  check(Number.isInteger(c.count)&&c.count>0&&c.start+c.count<=1200,'A loan supports up to 1,200 monthly installments.');
  check(/^\d+$/.test(c.fee)&&/^\d+$/.test(c.rate)&&cents(c.rate)<=SCALE,'Invalid fee or rate.');
  if(c.mode==='manual')check(Array.isArray(c.amounts)&&c.amounts.length===c.count&&c.amounts.every(a=>/^\d+$/.test(a)&&cents(a)>0n),'Supply a positive lender amount for each installment.');
}
export function loanBook(s,p,asOf){
  const moves=new Map(s.moves.filter(m=>!m.void&&(!asOf||m.date<=asOf)).map(m=>[m.id,m]));
  const all=s.links.filter(l=>l.key.startsWith(p.id+'/')&&moves.has(l.move)),groups=new Map();
  for(const l of all){const n=Number(l.key.split('/')[1]);if(!groups.has(n))groups.set(n,[]);groups.get(n).push(l);}
  const contracts=p.contracts,first=contracts[0],manual=first.mode==='manual';
  let base=manual?sum(first.amounts,cents):cents(p.principal);
  let outstanding=base,target=0n,manualReset=false,contract=first,end=first.count;
  const rows=[],costs=new Map();let futureInterest=0n;
  const addCost=(id,value)=>costs.set(id,(costs.get(id)??0n)+value);
  const order=(a,b)=>moves.get(a.move).date.localeCompare(moves.get(b.move).date)||a.id.localeCompare(b.id);
  const terminal=all.find(l=>l.kind==='payoff');
  check(all.filter(l=>l.kind==='payoff').length<=1,'A loan can have only one closing payment.');
  for(let n=0;n<end;n++){
    const revision=contracts.find(c=>c.start===n);
    if(revision){
      contract=revision;end=n+contract.count;manualReset=false;
      if(manual&&n>0){const newTotal=sum(contract.amounts,cents);outstanding+=newTotal-base;base=newTotal;}
      target=base>0n?installment(base,contract.count,contract.rate):0n;
    }
    const custom=s.overrides.find(o=>o.key===p.id+'/'+n);
    const links=groups.get(n)??[],date=custom?.date??month(contract.date,n-contract.start);
    for(const l of links.filter(x=>['term','payment'].includes(x.kind)).sort(order)){
      const extra=cents(l.amount);check(extra<=base,'Extra principal exceeds the available future principal. Review the split or use payoff.');
      base-=extra;outstanding-=extra;
      if(l.kind==='payment'){target=base?installment(base,end-n,contract.rate):0n;manualReset=true;}
    }
    if(base===0n){check(!links.some(x=>!x.kind),'A later installment has a payment. Review it before changing the terms.');continue;}
    const interest=manual?0n:round(base*cents(contract.rate),SCALE),fee=manual?0n:cents(contract.fee);
    const regular=manual&&!manualReset?cents(contract.amounts[n-contract.start]):target;
    let principal=n===end-1?base:min(base,max(0n,regular-interest));
    check(principal>0n,'Installment rounds below one centavo of principal. Review the amount or term.');
    const normal=links.filter(x=>!x.kind).sort(order),imported=normal.find(x=>x.historicalFull);
    let expected=principal+interest+fee,plannedInterest=interest,plannedFee=fee;
    if(imported){
      expected=cents(imported.amount);plannedFee=min(fee,expected);plannedInterest=min(interest,expected-plannedFee);
      principal=min(base,expected-plannedFee-plannedInterest);plannedInterest=expected-principal-plannedFee;
      check(n<end-1||principal===base,'The last historical payment leaves principal unpaid. Review the amount or loan terms.');
    }
    let paid=0n,principalPaid=0n;
    for(const l of normal){
      const value=cents(l.amount),cost=min(value,max(0n,plannedInterest+plannedFee-paid));
      addCost(l.move,cost);principalPaid+=value-cost;paid+=value;
    }
    check(paid<=expected,'Recorded payments exceed a revised installment. Review the actual movements and contract.');
    outstanding-=principalPaid;futureInterest+=plannedInterest-max(0n,min(plannedInterest,paid-plannedFee));
    const latest=p.terms.filter(t=>t.start<=n).at(-1)??p.terms[0];
    rows.push({...latest,...custom,n,key:p.id+'/'+n,id:p.id,kind:'debt',type:'Out',date,amount:String(expected),paid,remaining:expected-paid,opening:base,principalPart:principal,interest:plannedInterest,fee:plannedFee,ending:base-principal,rate:contract.rate});
    base-=principal;
  }
  for(const l of all)check(rows.some(o=>o.key===l.key)||l.kind&&groups.has(Number(l.key.split('/')[1]))&&Number(l.key.split('/')[1])<end,'A contract change would orphan a payment.');
  check(outstanding>=0n,'Principal allocations exceed the balance.');
  if(terminal){addCost(terminal.move,cents(terminal.cost));outstanding=0n;for(const row of rows)row.remaining=0n;}
  return {rows,outstanding,scheduled:sum(rows,r=>r.remaining),costs,closed:!!terminal,next:rows.find(r=>r.remaining>0n),last:rows.filter(r=>r.remaining>0n).at(-1),futureInterest:terminal?0n:futureInterest};
}
export function payoff(s,p,date){
  const book=loanBook(s,p,date);let interest=0n,fees=0n;
  for(const row of book.rows.filter(r=>r.remaining>0n)){
    const contract=p.contracts.filter(c=>c.start<=row.n).at(-1),start=month(contract.date,row.n-contract.start-1);
    const days=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/86400000);
    const span=Math.max(1,days(start,row.date)),elapsed=Math.max(0,Math.min(span,days(start,date)));
    interest+=max(0n,round(row.interest*BigInt(elapsed),BigInt(span))-max(0n,row.paid-row.fee));
    if(row.date<=date)fees+=max(0n,row.fee-row.paid);
  }
  return {principal:book.outstanding,interest,fees,total:book.outstanding+interest+fees};
}
export function loanPayment(s,p,{action,value,move,regular='0',date,charges='0',quote=false}){
  const book=loanBook(s,p),n=cents(value),r=cents(regular);
  check(book.next&&n>0n&&r>=0n&&r<=n,'Choose an open loan and a valid payment.');
  check(move.type==='Out'&&!move.void&&move.date===date,'Choose a compatible outgoing movement with the same actual date.');
  const available=cents(move.amount)-sum(s.links.filter(l=>l.move===move.id),l=>cents(l.amount));
  check(n<=available,'The payment exceeds the unapplied cash movement.');
  const link=(row,amount,extra={})=>s.links.push({id:uid(),move:move.id,key:row.key,amount:String(amount),full:false,...extra});
  if(action==='payoff'){
    const calc=payoff(s,p,date);
    check(!s.links.some(l=>l.key.startsWith(p.id+'/')&&s.moves.find(m=>m.id===l.move)?.date>date),'Review later actual payments before a backdated payoff.');
    const fees=cents(charges);check(fees>=0n&&fees<=n,'Review payoff charges.');
    check(quote||n===calc.total+fees,'Review the payoff estimate.');
    link(book.next,n,{kind:'payoff',cost:String(max(0n,n-book.outstanding)),quote,charges:String(fees),estimate:String(calc.total)});
  }else{
    check(['regular','payment','term'].includes(action),'Unknown payment action.');
    let toward=action==='regular'?n:r;
    if(action==='regular')check(toward<=book.next.remaining,'Choose an extra-principal action for amounts above the next installment.');
    for(const row of book.rows.filter(x=>x.remaining>0n)){
      if(!toward)break;const part=min(toward,row.remaining);link(row,part);toward-=part;
    }
    check(toward===0n,'The installment allocation exceeds the remaining schedule.');
    if(action!=='regular'&&n>r){
      const updated=loanBook(s,p),anchor=updated.rows.find(o=>!o.paid&&o.remaining>0n);
      check(anchor,'Apply the remainder to the final installment or select payoff.');
      link(anchor,n-r,{kind:action});
    }
  }
  return loanBook(s,p);
}
export function importedPayment(s,p,row,input={}){
  const n=input.amount||row.amount,date=input.date||'2000-01-01';
  const existing=input.move&&s.moves.find(m=>m.id===input.move);
  const move=existing||{id:uid(),owner:p.id,origin:'payment',type:'Out',tag:row.tag,from:input.from||row.from,to:row.to,amount:n,date,notes:'Imported installment '+(row.n+1),unknownDate:!input.date,estimated:!input.amount,cashEffect:input.cash?'posted':'opening',void:false};
  if(!existing)s.moves.push(move);
  check(!move.void&&move.type==='Out'&&cents(move.amount)-sum(s.links.filter(l=>l.move===move.id),l=>cents(l.amount))>=cents(n),'The existing movement has insufficient unapplied funds.');
  s.links.push({id:uid(),key:row.key,move:move.id,amount:n,full:false,historicalFull:true});return move;
}
export function convertLegacy(s,p){
  if(p.contracts)return p;
  const before=p.before,t=p.terms[0],amounts=[];
  for(let n=0;n<p.count;n++){const custom=s.overrides.find(o=>o.key===p.id+'/'+n);
    amounts.push(custom?.amount??(n===p.count-1?p.final:t.amount));}
  const first=month(t.date,-before);p.contracts=[{start:0,date:first,effective:first,count:p.count,mode:'manual',amounts,rate:'0',fee:'0'}];
  p.before=0;p.terms=[{...t,start:0,date:first}];p.revisions=[];
  // Preserve known legacy dates exactly, including a February month-end anchor.
  for(let n=before;n<p.count;n++){
    const key=p.id+'/'+n,expected=month(t.date,n-before);
    if(expected!==month(first,n)&&!s.overrides.some(o=>o.key===key))s.overrides.push({key,date:expected});
  }
  const rows=loanBook(s,p).rows;
  for(let n=0;n<before;n++)importedPayment(s,p,rows[n]);
  return p;
}
