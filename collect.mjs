const host='https://race.netkeiba.com';
const cache=new Map();
const clean=s=>String(s||'').replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/g,' ').replace(/&amp;/g,'&').replace(/&#x27;|&#39;/g,"'").replace(/&quot;/g,'"').replace(/\s+/g,' ').trim();
async function get(url,ttl=30000){
 const old=cache.get(url);if(old&&Date.now()-old.at<ttl)return old.body;
 const r=await fetch(url,{signal:AbortSignal.timeout(10000),headers:{'User-Agent':'KeibaRaceCollector/1.0','Accept-Language':'ja,en;q=0.8'}});
 if(!r.ok)throw Error('公開情報を取得できませんでした ('+r.status+')');
 const body=await r.text();cache.set(url,{at:Date.now(),body});return body;
}
function dates(html){return [...html.matchAll(/<li[^>]*\bdate="(\d{8})"[^>]*>/g)].map(m=>m[1]);}
const venueNames=['','札幌','函館','福島','新潟','東京','中山','中京','京都','阪神','小倉'];
async function nearby(date){
 const y=+date.slice(0,4),m=+date.slice(4,6);
 const months=[0,Number(date.slice(6))>14?1:-1];
 const all=await Promise.all(months.map(async delta=>{
  const d=new Date(Date.UTC(y,m-1+delta,1));
  const html=await get(host+'/top/calendar.html?year='+d.getUTCFullYear()+'&month='+(d.getUTCMonth()+1),3600000).catch(()=>'');
  return [...html.matchAll(/kaisai_date=(\d{8})/g)].map(x=>x[1]);
 }));
 return [...new Set(all.flat())].sort()
}
async function list(date){
 if(!/^20\d{6}$/.test(date))throw Error('開催日を確認してください');
 const page=await get(host+'/top/race_list_get_date_list.html?kaisai_date='+date+'&encoding=UTF-8',60000).catch(()=>'');
 let available=dates(page);
 const group=page.match(/group="(\d+)"/)?.[1]||'';
 let body=await get(host+'/top/race_list_sub.html?kaisai_date='+date+(group?'&current_group='+group:''),30000).catch(()=>'');
 if(!body.includes('RaceList_DataItem')&&group)body=await get(host+'/top/race_list_sub.html?kaisai_date='+date,30000);
 if(!body&&!page)throw Error('開催一覧に接続できません。再取得してください。');
 const races=[];
 for(const item of body.matchAll(/<li class="RaceList_DataItem[^"]*">([\s\S]*?)<\/li>/g)){
  const p=item[1],id=p.match(/(?:shutuba(?:_debut)?|result|race_card)\.html\?race_id=(\d{12})/)?.[1]||p.match(/myrace_(\d{12})/)?.[1];
  if(!id||races.some(r=>r.id===id))continue;
  const course=venueNames[+id.slice(4,6)],number=+id.slice(-2);
  if(!course||number<1||number>12)continue;
  races.push({circuit:'JRA',race_type:'jra',track_code:id.slice(4,6),id,course,number,preliminary:p.includes('shutuba_debut.html'),name:clean(p.match(/class="ItemTitle"[^>]*>([\s\S]*?)<\/span>/)?.[1]),distance:clean(p.match(/class="RaceList_ItemLong[^"]*"[^>]*>([\s\S]*?)<\/span>/)?.[1]),time:clean(p.match(/class="RaceList_Itemtime"[^>]*>([\s\S]*?)<\/span>/)?.[1])});
 }
 if(!races.length)available=[...new Set([...available,...await nearby(date)])].sort();
 return {dates:available,races};
}
function cell(row,cls){return row.match(new RegExp('<td[^>]*class="[^"]*\\b'+cls+'\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/td>'))?.[1]||'';}
function div(row,cls){return row.match(new RegExp('<div[^>]*class="'+cls+'"[^>]*>([\\s\\S]*?)<\\/div>'))?.[1]||'';}
function parseCard(html,id){
 const data=html.match(/<div class="RaceData01">([\s\S]*?)<\/div>/)?.[1]||'';
 const dist=clean(data).match(/(芝|ダ|障)(\d+)m/),going0=clean(data).match(/(?:^|\s)(良|稍重|重|不良|稍|不)(?:\s|$)/)?.[1]||'',going=({'稍':'稍重','不':'不良'})[going0]||going0;
 const course=clean(html.match(/<div class="RaceData02">([\s\S]*?)<\/div>/)?.[1]).match(/札幌|函館|福島|新潟|東京|中山|中京|京都|阪神|小倉/)?.[0]||'';
 const name=clean(html.match(/<h1 class="RaceName">([\s\S]*?)<\/h1>/)?.[1]);
 const horses=[];
 for(const m of html.matchAll(/<tr class="HorseList"[^>]*>([\s\S]*?)<\/tr>/g)){
  const row=m[1],info=cell(row,'HorseInfo')||cell(row,'Horse_Info'),a=info.match(/href="https:\/\/db\.netkeiba\.com\/horse\/(\d+)"[^>]*title="([^"]+)"/);
  if(!a)continue;
  const sexage=clean(cell(row,'Barei')).match(/([牡牝セ騸])([\d]+)/);
  const jockeyId=cell(row,'Jockey').match(/\/jockey\/(?:result\/recent\/)?(\d{1,5})(?:\/|")/)?.[1]||'';
  const jockey=clean(cell(row,'Jockey').match(/<a[^>]*title="([^"]+)"/)?.[1]||cell(row,'Jockey'));
  const trainer=clean(cell(row,'Trainer').match(/<a[^>]*title="([^"]+)"/)?.[1]||cell(row,'Trainer'));
  const weight=+clean(row.match(/<td class="Txt_C">\s*([\d.]+)\s*<\/td>/)?.[1])||null;
  const body=+clean(cell(row,'Weight')).match(/^\d{3}/)?.[0]||null;
  const odds=+clean(cell(row,'Txt_R')).match(/^\d+\.\d+/)?.[0]||null;
  const frame=+clean(cell(row,'Waku[1-8]')).match(/\d+/)?.[0]||null;
  const no=+clean(cell(row,'Umaban[1-9][0-9]*')).match(/\d+/)?.[0]||null;
  horses.push({name:clean(a[2]),horseId:a[1],sex:sexage?.[1]||'',age:+sexage?.[2]||null,frame,no,weight,body,odds,jockey,jockeyId,trainer});
 }
 return {name,course,surface:dist?({芝:'芝',ダ:'ダート',障:'障害'}[dist[1]]):'',distance:+dist?.[2]||null,going,horses};
}
function verifyPast(html,horses){
 const refs=[];
 for(const m of html.matchAll(/<tr class="HorseList"[^>]*>([\s\S]*?)<\/tr>/g)){
  const row=m[1],info=cell(row,'Horse_Info')||cell(row,'HorseInfo');
  const a=info.match(/db\.netkeiba\.com\/horse\/(\d+)"[^>]*>([\s\S]*?)<\/a>/);
  const no=Number(clean(cell(row,'Waku')||cell(row,'Umaban[0-9]+')));
  if(!a&&!no)continue; if(!a||!no)return false;
  refs.push({no,name:clean(a[2]),horseId:a[1]});
 }
 return refs.length===horses.length&&refs.length>1&&new Set(refs.map(x=>x.no)).size===refs.length&&new Set(refs.map(x=>x.horseId)).size===refs.length&&new Set(horses.map(x=>x.no)).size===horses.length&&horses.every(h=>refs.some(x=>h.no===x.no&&h.horseId===x.horseId&&h.name===x.name));
}

function attachPast(html,horses){
 let i=0;
 for(const m of html.matchAll(/<tr class="HorseList"[^>]*>([\s\S]*?)<\/tr>/g)){
  const row=m[1],info=cell(row,'HorseInfo')||cell(row,'Horse_Info'),id=info.match(/db\.netkeiba\.com\/horse\/(\d+)/)?.[1];
  const h=horses.find(x=>x.horseId===id);if(!h)continue;
  const recent=[];
  for(const p of row.matchAll(/<td class="Past[^"]*"[^>]*>([\s\S]*?)<\/td>/g)){
   const s=p[1],d=clean(div(s,'Data01')).match(/(\d{4})\.(\d\d)\.(\d\d)\s*(\S+)/),n=clean(div(s,'Data05')).match(/(芝|ダ|障)(\d+).*?(不良|稍重|良|重)/);
   const meta=clean(div(s,'Data03')).match(/(\d+)頭\s*(\d+)番\s*\d+人\s*(.*?)\s+(\d+\.\d)/);
   const result=clean(div(s,'Data06')).match(/^(\d+)(?:-[\d-]+)?\s*\(([\d.]+)\)(?:\s*(\d{3}))?/);
   const place=+clean(s.match(/<span class="Num">([\s\S]*?)<\/span>/)?.[1]);
   if(!d||!n||!meta||!place)continue;
   recent.push({date:d[1]+'-'+d[2]+'-'+d[3],course:d[4],surface:{芝:'芝',ダ:'ダート',障:'障害'}[n[1]],distance:+n[2],going:n[3],place,field:+meta[1],jockey:meta[3],jockeyId:div(s,'Data03').match(/\/jockey\/(?:result\/recent\/)?(\d{1,5})(?:\/|")/)?.[1]||'',weight:+meta[4],early:+result?.[1]||null,closing:+result?.[2]||null,body:+result?.[3]||null});
  }
  if(recent.length)h.recent=recent;i++;
 }
}
async function card(id,force=false){
 const fresh=(url,ttl)=>get(url,force?0:ttl);
 if(!/^\d{12}$/.test(id))throw Error('レース番号が無効です');
 const html=await fresh(host+'/race/shutuba.html?race_id='+id);
 const c=parseCard(html,id);if(!c.horses.length)throw Error('出馬表はまだ公開されていないか取得できません');
 c.start=clean(html.match(/<div class="RaceData01">([\s\S]*?)<\/div>/)?.[1]).match(/(\d{1,2}:\d{2})発走/)?.[1]?.padStart(5,'0')||'';
 c.verified=false;c.oddsOK=false;
 c.weather=html.match(/class="Icon_Weather[^"]*"[^>]*aria-label="([^"]+)"/)?.[1]||'';
 try{const past=await fresh(host+'/race/shutuba_past.html?race_id='+id,120000);c.verified=verifyPast(past,c.horses);if(c.verified)attachPast(past,c.horses);}catch{}
 try{
  const odds=JSON.parse(await fresh(host+'/api/api_get_jra_odds.html?race_id='+id+'&type=1&action=update&compress=0&output=json',0));
  c.oddsFetchedAt=new Date().toISOString();
  const oddsMap=odds.data?.odds?.['1']||{};
  c.oddsOK=c.verified&&c.horses.every(h=>Number(String(oddsMap[String(h.no).padStart(2,'0')]?.[0]).replaceAll(',',''))>=1)&&Object.keys(oddsMap).filter(k=>Number(String(oddsMap[k][0]).replaceAll(',',''))>=1).length===c.horses.length;
  for(const h of c.horses){
   const key=String(h.no).padStart(2,'0'),v=odds.data?.odds?.['1']?.[key]?.[0],place=odds.data?.odds?.['2']?.[key];
   if(c.verified&&Number(String(v).replaceAll(',',''))>=1)h.odds=Number(String(v).replaceAll(',',''));
   if(+place?.[0]>=1){h.placeLow=+place[0];h.placeHigh=+place[1]||+place[0];}
  }
  c.oddsTime=odds.data?.official_datetime||'';
 }catch{}
 const tags={circuit:'JRA',race_type:'jra',track_code:id.slice(4,6)};
 Object.assign(c,tags);for(const h of c.horses)Object.assign(h,tags);
 return c;
}
const narClean=s=>String(s??'').replace(/<[^>]*>/g,'').normalize('NFKC').replace(/&nbsp;|\s/g,'');
const narCells=row=>[...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map(m=>narClean(m[1]));
async function jResult(id){
 const s=await get(host+'/race/result.html?race_id='+id,45000),hs=[];
 for(const m of s.slice(0,s.indexOf('<tr class="Tansho">')).matchAll(/<tr\b[^>]*HorseList[^>]*>([\s\S]*?)<\/tr>/g)){
  const c=narCells(m[1]),h=m[1].match(/\/horse\/(\d+)"[^>]*title="([^"]+)"/);
  if(!h||!+c[2])continue;
  hs.push({horse_no:+c[2],horse_name:h[2],horse_id:h[1],finish:c[0],win_yen:0,place_yen:0});
 }
 for(const [cls,key] of [['Tansho','win_yen'],['Fukusho','place_yen']]){
  const t=s.split('<tr class="'+cls+'">')[1]?.split('</tr>')[0]||'';
  const nos=clean(cell(t,'Result')).split(/\s+/).map(Number),pay=clean(cell(t,'Payout')).replaceAll(',','').match(/\d+(?=円)/g);
  if(!pay||pay.length!==nos.length)return;
  for(const [i,n] of nos.entries()){const h=hs.find(h=>h.horse_no===n);if(!h)return;h[key]=+pay[i]}
 }
 return hs;
}
const base='https://keiba-ai-race-mobile.scholarlychar32.chatgpt.site/api/cloud/';
const key=process.env.KEIBA_COLLECTOR_KEY;
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function retry(fn){
 for(let i=0;;i++){
  try{return await fn()}catch(e){
   if(i>=2||e.permanent)throw e;
   await pause([2200,6500][i]+Math.random()*900);
  }
 }
}
async function call(route,data){
 return retry(async()=>{
  const headers=route==='collector'?{'X-Collector-Key':key}:{};
  const r=await fetch(base+route,{method:data?'POST':'GET',headers:{...headers,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Object.assign(Error(route+' HTTP '+r.status),{permanent:[400,401,403].includes(r.status)});
  const out=await r.json();
  if(out.pending||out.at&&Date.now()-out.at>150000)throw Error('no recent update');
  return out;
 });
}
const sent=new Set();
async function run(){
 let fail=0;
 try{
  if(!key)throw Error('KEIBA_COLLECTOR_KEY is missing');
  let work=await call('collector');
  if(work.needList){
   const data=await retry(()=>list(work.date.replaceAll('-','')));
   console.log('JRA',work.date,data.races.length);
   await call('collector',{kind:'list',day:work.date,data});
   work=await call('collector');
  }
  for(const [kind,ids] of [['card',work.cards],['result',work.results]]){
   for(const id of ids){
    if(!/^\d{12}$/.test(id))throw Error('invalid id');
    if(kind==='result'&&sent.has(id))continue;
    try{
     const data=await retry(()=>kind==='card'?card(id,true):jResult(id));
     if(!data)continue;
     const day=work.previous?.includes(id)?work.prev:work.date;
     await call('collector',{kind,id,day,data});
     if(kind==='result')sent.add(id);
     console.log(kind,id);
    }catch(e){fail++;console.warn(kind,id,e.message)}
   }
  }
 }catch(e){fail++;console.error('JRA feed',e.message)}
 const state=await call('latest?job=collect');
 console.log(new Date(state.at).toISOString(),JSON.stringify(state.groups),state.errors);
 if(fail||state.issues?.length)throw Error('partial collection');
}
async function main(){
 const started=Date.now(),span=process.argv.includes('--once')?0:16*60*1000;
 let errors=0;
 do{
  const t=Date.now();
  try{await run();errors=0}catch(e){console.error(e.message);errors++}
  if(!span||Date.now()-started>=span)break;
  await pause(Math.max(1500,60000-(Date.now()-t)));
 }while(Date.now()-started<=span+2000);
 if(errors)process.exitCode=1;
}
if(process.argv[1]?.endsWith('collect.mjs'))await main();
export {list,card,jResult,run};