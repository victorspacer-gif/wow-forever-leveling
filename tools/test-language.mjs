import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { join } from 'node:path';
const profile=await mkdtemp(join(process.env.TMPDIR || process.cwd(),'quest-finder-chromium-'));
const path=new URL('../quest-finder.html',import.meta.url).href;

const chrome=spawn(process.env.CHROMIUM||'chromium',['--headless','--disable-gpu','--disable-background-networking','--no-first-run',`--user-data-dir=${profile}`,'--remote-debugging-address=127.0.0.1','--remote-debugging-port=0','about:blank'],{cwd:profile,stdio:['ignore','ignore','pipe']});
let chromeLog='';chrome.stderr.on('data',v=>{chromeLog=(chromeLog+v).slice(-4000);});
let ws;
try {
let port;
for(let i=0;i<250;i++){
  try{port=(await readFile(join(profile,'DevToolsActivePort'),'utf8')).split('\n')[0];break;}catch{}
  if(chrome.exitCode!==null)throw Error(chromeLog);
  await wait(100);
}
assert.ok(port,chromeLog);
const targets=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
ws=new WebSocket(targets.find(x=>x.type==='page').webSocketDebuggerUrl);
await new Promise((yes,no)=>{ws.addEventListener('open',yes,{once:true});ws.addEventListener('error',no,{once:true});});
const reply=new Map(), errors=[], requests=[];
let serial=0;
ws.addEventListener('message',ev=>{
  const data=JSON.parse(ev.data);
  if(data.id){const cb=reply.get(data.id); reply.delete(data.id); data.error?cb?.[1](new Error(data.error.message)):cb?.[0](data.result);}
  if(data.method==='Runtime.exceptionThrown') errors.push(data.params.exceptionDetails.exception?.description || data.params.exceptionDetails.text);
  if(data.method==='Runtime.consoleAPICalled'&&data.params.type==='error') errors.push(data.params.args.map(x=>x.value||x.description).join(' '));
  if(data.method==='Network.requestWillBeSent') requests.push(data.params.request.url);
});
const send=(method,params={})=>new Promise((yes,no)=>{const id=++serial;reply.set(id,[yes,no]);ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true}); if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;};
const until=async expression=>{for(let i=0;i<80;i++){if(await evaluate(expression))return;await wait(90);}throw Error(`Timed out: ${expression}\n${errors.join('\n')}`);};
await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride',{width:1320,height:950,deviceScaleFactor:1,mobile:false});
await send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
await send('Page.navigate',{url:path+'#quest=610'});
await until('document.querySelector("#series-steps")?.children.length===7');
assert.match(await evaluate(`document.querySelector('#quest-objectives').textContent`), /Get Catelyn.s dagger/);
assert.equal(await evaluate(`document.documentElement.lang`),'en');
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='pt-BR';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.equal(await evaluate(`document.documentElement.lang`),'pt-BR');
assert.match(await evaluate(`document.querySelector('#detail h2').textContent`),/Duncan/);
assert.match(await evaluate(`document.querySelector('#quest-objectives').textContent`),/Recupere a adaga/);
assert.equal(await evaluate(`document.querySelector('[data-view="quest"]').textContent`),'Busca de missões');
await evaluate(`(()=>{const e=document.querySelector('#search');e.value='Ameaça draconiana';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
assert.ok((await evaluate(`[...document.querySelectorAll('#results [data-quest]')].map(e=>e.dataset.quest)`)).includes('4182'));
await send('Page.reload');
await until(`document.documentElement?.lang==='pt-BR' && document.querySelector('#detail h2')?.textContent.includes('Duncan')`);
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='en';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.equal(await evaluate(`document.documentElement.lang`),'en');
assert.match(await evaluate(`document.querySelector('#quest-objectives').textContent`),/Get Catelyn.s dagger/);
await evaluate(`(()=>{const e=document.querySelector('#search');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
await evaluate('location.hash="#quest=247"');
await until(`document.querySelector('#quest-objectives')?.textContent.includes('Steps not available for this quest.')`);
await evaluate('location.hash="#quest=4182"');
await until(`document.querySelector('#quest-objectives')?.textContent.includes('15 Black Broodlings')`);
await evaluate('location.hash="#quest=610"');
await until('document.querySelector("#series-steps")?.children.length===7');
assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('#series-steps .id'),e=>+e.textContent.slice(1))`),[616,578,601,602,603,610,611]);
assert.match(await evaluate(`document.querySelector('#pre-panel').textContent`),/Ansirem.s Key #603/);
assert.match(await evaluate(`document.querySelector('#next-panel').textContent`),/Curse of the Tides #611/);
if(process.env.TMPDIR){const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.TMPDIR,'wff-quest-finder-desktop.png'),Buffer.from(png.data,'base64'));}
const search=async text=>evaluate(`(()=>{const n=document.getElementById('search');n.value=${JSON.stringify(text)};n.dispatchEvent(new Event('input',{bubbles:true}));return [...document.querySelectorAll('#results [data-quest]')].map(e=>+e.dataset.quest)})()`);
const click=s=>evaluate(`document.querySelector(${JSON.stringify(s)}).click()`);
assert.equal((await search('pretty boy duncan'))[0],610);
assert.deepEqual(await search('#603'),[603]);
await click('#results [data-quest="603"]');
assert.match(await evaluate('document.querySelector("#detail h2").textContent'),/Ansirem.s Key/);
await click('#pre-panel [data-quest="602"]');
assert.equal(await evaluate('location.hash'),'#quest=602');
await evaluate('history.back(); true'); await until('location.hash==="#quest=603" && /Ansirem/.test(document.querySelector("#detail h2").textContent)');
await click('#mark'); assert.equal(await evaluate('document.querySelector("#mark").getAttribute("aria-pressed")'),'true');
await send('Page.reload'); await until(`document.querySelector('#mark')?.getAttribute('aria-pressed')==='true'`); await click('#mark');
assert.deepEqual(await search('gibberishzzq-000069'),[]);
assert.match(await evaluate('document.getElementById("results").textContent'),/No matches/);
await search('The Defias Brotherhood');assert.ok((await evaluate('[...document.querySelectorAll("#results [data-quest]")].map(e=>e.dataset.quest)')).includes('166'));
await evaluate('location.hash="#quest=96984"'); await until(`document.querySelector('#pre-panel [data-quest="92434"]')!==null`);
assert.match(await evaluate('document.querySelector("#series").textContent'),/Prison Break In/);assert.match(await evaluate('document.querySelector("#series").textContent'),/Key to the City/);
await evaluate('location.hash="#quest=545"'); await until(`document.querySelectorAll('#pre-panel .edge .pill.hard').length===2`);
await evaluate('location.hash="#quest=95682"');await until(`document.querySelector('#pre-panel [data-quest="95663"]')!==null`);assert.match(await evaluate('document.querySelector("#pre-panel").textContent'),/Optional breadcrumb/);
await click('[data-view="routes"]'); assert.equal(await evaluate('document.querySelectorAll("#routes-view tbody tr").length'),10); assert.match(await evaluate('document.querySelector("#routes-view").textContent'),/Riverglades.+Mount Hyjal/s);
await click('[data-view="about"]'); assert.match(await evaluate('document.querySelector("#about-view").textContent'),/Data from ForeverDB.net/);
await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
await evaluate('location.hash="#quest=610"'); await until(`document.querySelector('#series-steps')?.children.length===7`);
assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`),true);
if(process.env.TMPDIR){const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.TMPDIR,'wff-quest-finder-mobile.png'),Buffer.from(png.data,'base64'));}
assert.equal(await evaluate('document.querySelector("#quest-command").value'),'/run print(C_QuestLog.IsQuestFlaggedCompleted(610))');
await evaluate(`window.__clipboard=''; Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async s=>{window.__clipboard=s}}}); true`);
await click('#copy-command'); await until('window.__clipboard.includes("(610)")');
await evaluate('location.hash="#quest=166"'); await until(`document.querySelector('#guide-badge')?.textContent.includes('In leveling guide')`);
assert.equal(await evaluate('document.querySelector("#quest-command").value'),'/run print(C_QuestLog.IsQuestFlaggedCompleted(166))');
await click('#guide-badge'); await until(`!document.querySelector('#guide-view').hidden && document.querySelector('.guide-step.is-target [data-quest="166"]')!==null`);
const routeHash=await evaluate('location.hash'); assert.match(routeHash, /^#guide=.+\/\d+\/\d+\/166$/);
assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'),true);
const activeBox='.guide-step.is-target input[type="checkbox"]'; await click(activeBox);
assert.equal(await evaluate(`document.querySelector(${JSON.stringify(activeBox)}).checked`),true);
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='pt-BR';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.equal(await evaluate(`document.querySelector(${JSON.stringify(activeBox)}).checked`),true);
assert.equal(await evaluate(`document.querySelector('#guide-view h2').textContent`),'Guia de evolução');
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='en';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.equal(await evaluate(`document.querySelector(${JSON.stringify(activeBox)}).checked`),true);
await send('Page.reload'); await until(`document.querySelector(${JSON.stringify(activeBox)})?.checked===true`);
await click(activeBox);
await click('.guide-step.is-target [data-quest="166"]'); await until('location.hash==="#quest=166"');
await evaluate('history.back(); true'); await until(`location.hash===${JSON.stringify(routeHash)} && document.querySelector('.guide-step.is-target [data-quest="166"]')!==null`);
const pick=await evaluate(`Object.entries(JSON.parse(document.querySelector('#quest-data').textContent).routeGuide.hits).find(([q,h])=>h[0][0]===-1)?.[0]`);
assert.ok(pick); await evaluate(`location.hash=${JSON.stringify('#quest='+pick)}`);
await until(`document.querySelector('#quest-command')?.value.endsWith('(${pick}))')`); await click('#guide-badge');
await until(`location.hash==='#guide=dungeon-checklist/0/${pick}/${pick}' && document.querySelector('.guide-step.is-target [data-quest="${pick}"]')!==null`);
if(process.env.TMPDIR){await send('Emulation.setDeviceMetricsOverride',{width:1320,height:950,deviceScaleFactor:1,mobile:false}); await evaluate(`location.hash=${JSON.stringify(routeHash)}`);await until(`document.querySelector('.guide-step.is-target [data-quest="166"]')!==null`); await evaluate('window.scrollTo(0,0);true');const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.TMPDIR,'wff-leveling-guide-route.png'),Buffer.from(png.data,'base64'));}
await evaluate('location.hash="#quest=610"'); await until(`document.querySelector('#guide-badge')!==null`); await click('#guide-badge');
await until(`document.querySelector('.guide-step.is-target [data-quest="610"]')!==null`);
const duncanHit=await evaluate('location.hash');
await evaluate(`(()=>{const s=document.querySelector('#guide-hit');s.selectedIndex=(s.selectedIndex+1)%s.options.length;s.dispatchEvent(new Event('change',{bubbles:true}));return true;})()`);
assert.notEqual(await evaluate('location.hash'),duncanHit);
assert.equal(await evaluate(`!!document.querySelector('.guide-step.is-target [data-quest="610"]')`),true);
await send('Page.navigate',{url:new URL('../leveling-guide.html',import.meta.url).href});
await until(`location.hash==='#guide' && document.querySelector('#guide-view')?.hidden===false && /Leveling Guide/.test(document.title)`);
assert.match(await evaluate('document.title'),/Leveling Guide/);
const walk='#quest-walkthrough';
const eggIds=[2747,2748,2749,2750,8893];
const eggCases=[
  [2741,/without accepting anything.+Frayfeather Highlands.+58\.0, 76\.3.+52\.4, 27\.0.+one random egg.+no required order/s,/não é preciso aceitar nada.+ninho no chão.+ovo aleatório/s],
  [2747,/Extraordinary Egg.+Curgle Cranklehop.+Box of Goodies/s,/Ovo Extraordinário.+Curgle Cranklehop/s],
  [2748,/Fine Egg.+Curgle Cranklehop.+Box of Spells/s,/Ovo Fecundo.+Curgle Cranklehop/s],
  [2749,/Ordinary Egg.+Curgle Cranklehop.+Box of Rations/s,/Ovo Comum.+Curgle Cranklehop/s],
  [2750,/Bad Egg.+Curgle Cranklehop.+9 silver/s,/Ovo Gorado.+Curgle Cranklehop.+9 pratas/s],
  [8893,/repeatable turn-in.+#2741.+another Hippogryph Egg.+Egg Crate/s,/entrega repetível.+#2741.+outro Ovo de Hipogrifo.+Caixa de Ovos/s],
];
const walkText=`document.querySelector('${walk}')?.innerText`;
for (const [id,en,pt] of eggCases){
  await evaluate(`location.hash='#quest=${id}'`);
  await until(`document.querySelector('#quest-command')?.value.endsWith('(${id}))') && !!document.querySelector('${walk} li')`);
  assert.equal(await evaluate(`document.querySelector('${walk} h3')?.innerText`),'What to do');
  assert.match(await evaluate(walkText),en);
  assert.ok(await evaluate(`[...document.querySelectorAll('${walk} .walkthrough-sources a')].some(a=>a.href.includes('/quest=${id}/'))`));
  if(id===2741){
    const links=await evaluate(`[...document.querySelectorAll('#next-panel a[data-quest]')].filter(a=>a.getClientRects().length).map(a=>Number(a.dataset.quest)).sort((a,b)=>a-b)`);
    assert.deepEqual(links,eggIds);
  } else {
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('#pre-panel a[data-quest]')].filter(a=>a.getClientRects().length).map(a=>Number(a.dataset.quest))`),[2741]);
  }
  await evaluate(`(()=>{const e=document.querySelector('#language');e.value='pt-BR';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(`document.querySelector('${walk} h3')?.innerText==='O que fazer'`);
  assert.match(await evaluate(walkText),pt);
  await evaluate(`(()=>{const e=document.querySelector('#language');e.value='en';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(`document.querySelector('${walk} h3')?.innerText==='What to do'`);
}
const eggMatches=await search('The Super Egg-O-Matic');
assert.ok([2741,8893].every(id=>eggMatches.includes(id)));
await search('');
await evaluate('location.hash="#quest=3161"');
await until(`document.querySelector('#quest-command')?.value.endsWith('(3161))')`);
assert.equal(await evaluate(`document.querySelector('${walk} h3')?.innerText`),'What to do');
assert.match(await evaluate(`document.querySelector('${walk} li')?.innerText`), /Gahz'ridian Detector.+Equip the helmet in your head slot.+minimap/s);
assert.match(await evaluate(walkText), /loot it without wearing the helmet/);
assert.ok(await evaluate(`!!document.querySelector('${walk} a[href*="item=9978"]')`));
assert.ok((await search("Gahz'ridian Detector")).includes(3161));
await search('');
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='pt-BR';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.equal(await evaluate(`document.querySelector('${walk} h3')?.innerText`),'O que fazer');
assert.match(await evaluate(`document.querySelector('${walk} li')?.innerText`), /Detector de Gahz'ridian.+Equipe o elmo no espaço de cabeça.+minimapa/s);
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='en';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
await evaluate('location.hash="#quest=93404"');
await until(`document.querySelector('${walk} li')?.textContent.includes('Woodwyrd')`);
assert.match(await evaluate(`document.querySelector('${walk}').textContent`), /east side, under the stone bridge.+left of Woodwyrd/s);
assert.deepEqual(await evaluate(`[...document.querySelectorAll('${walk} .walkthrough-video a')].map(a=>a.href)`),['https://www.youtube.com/watch?v=YljPMrVgQoc']);
assert.match(await evaluate(`document.querySelector('${walk} .walkthrough-video').textContent`), /Related gameplay.*Bue/);
assert.equal(await evaluate(`document.querySelector('#quest-objectives')?.textContent.includes('Steps not available') || false`),false);
assert.ok((await search('Vial of Earth Song Water')).includes(93404));
await search('');
await send('Emulation.setDeviceMetricsOverride',{width:320,height:844,deviceScaleFactor:1,mobile:true});
await evaluate(`(()=>{const e=document.querySelector('#language');e.value='pt-BR';e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
assert.match(await evaluate(`document.querySelector('${walk}').textContent`), /O que fazer.+sob a ponte de pedra/s);
assert.ok((await search('gêiser')).includes(93404));
await search('');
assert.equal(await evaluate(`Array.from(document.querySelectorAll('${walk}, ${walk} *')).every(el=>{const r=el.getBoundingClientRect();return r.left>=-1 && r.right<=innerWidth+1})`),true);
if(process.env.TMPDIR){await evaluate(`document.querySelector('${walk}').scrollIntoView()`);const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.TMPDIR,'wff-quest-walkthrough-mobile.png'),Buffer.from(png.data,'base64'));}
await evaluate('location.hash="#quest=93606"');
await until(`document.querySelector('${walk} a')?.href.endsWith('&t=70s')`);
assert.match(await evaluate(`document.querySelector('${walk}').textContent`), /Trecho da missão/);
assert.equal(await evaluate(`document.querySelector('#quest-objectives h3')?.innerText`),'Objetivos da missão');
assert.equal(await evaluate(`[...document.querySelectorAll('#detail h3')].filter(h=>h.innerText==='O que fazer').length`),1);
await evaluate('location.hash="#quest=93609"');
await until(`document.querySelector('${walk} a')?.href.endsWith('&t=304s')`);
await evaluate('location.hash="#quest=93604"');
await until(`document.querySelector('${walk}')?.textContent.includes('não entre na instância')`);
assert.equal(await evaluate(`document.querySelector('${walk} .walkthrough-video')`),null);
await evaluate('location.hash="#quest=651"');
await until(`document.querySelector('${walk}')?.textContent.includes('sem confirmação independente no Forever')`);
await evaluate('location.hash="#quest=610"');
await until(`document.querySelector('${walk}')===null && !!document.querySelector('#quest-objectives')`);
assert.equal(await evaluate(`document.querySelector('#quest-objectives h3')?.innerText`),'O que fazer');
// Validate production links before exercising malformed data in a fixture.
assert.equal(await evaluate('typeof globalThis.QUEST_VIDEO_LINKS'), 'object');
assert.equal(await evaluate(`(() => {
  const quests=JSON.parse(document.querySelector('#quest-data').textContent).quests;
  return Object.entries(globalThis.QUEST_VIDEO_LINKS).every(([id,videos])=>Object.hasOwn(quests,id) &&
    Array.isArray(videos) && videos.length>0 && new Set(videos.map(v=>v.id)).size===videos.length &&
    videos.every(v=>typeof v.id==='string' && /^[A-Za-z0-9_-]{11}$/.test(v.id) && typeof v.title==='string' &&
      Number.isInteger(v.start) && v.start>=0 && v.start<=2147483647));
})()`),true);
const publishedPanel='#quest-videos';
const videoCases=[
  [8912,'pI0HPsUIN6Q',0,/Alliance route.+Classic\/SoD reference/],
  [8912,'JX8qYakfVII',45,/Alliance.+WoW Forever guide/],
  [8920,'JX8qYakfVII',57,/Horde.+WoW Forever guide/],
  [8925,'urbBS0-APa8',0,/Portable Power Source.+Classic\/SoD reference/],
  [8928,'y1cZEdeCdSY',0,/A Shifty Merchant.+Classic\/SoD reference/],
  [8961,'GQo7CiJjeRo',1700,/Asharell replaces Cynders/],
  [8967,'JX8qYakfVII',633,/Isalien/],
  [8992,'JX8qYakfVII',672,/Kormok/],
  [93422,'IVJlmqqUs3Q',0,/Blackthorne Blackout/],
  [96301,'3T4rzzahdR4',0,/Power Wash/],
  [96984,'c9SdP6CNDuY',0,/Heart of Disruption/],
];
for(const [lang,heading] of [['en','YouTube videos'],['pt-BR','Vídeos do YouTube']]) {
  await evaluate(`(()=>{const e=document.querySelector('#language');e.value=${JSON.stringify(lang)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  for(const [id,video,start,label] of videoCases){
    await evaluate(`location.hash='#quest=${id}'`);
    await until(`document.querySelector('#quest-command')?.value.endsWith('(${id}))') && !!document.querySelector('${publishedPanel} a')`);
    assert.equal(await evaluate(`document.querySelector('${publishedPanel} h3').innerText`),heading);
    const href=`https://www.youtube.com/watch?v=${video}${start?'&t='+start+'s':''}`;
    assert.match(await evaluate(`[...document.querySelectorAll('${publishedPanel} a')].find(a=>a.href===${JSON.stringify(href)} && a.getClientRects().length)?.innerText ?? ''`),label);
    assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),'published video links overflow at 320px');
    if(id===8920)assert.equal(await evaluate(`document.querySelector('${publishedPanel} a[href*="pI0HPsUIN6Q"]')`),null,'Alliance route must not be attached to the Horde starter');
  }
}
const fixture=await mkdtemp(join(process.env.TMPDIR || tmpdir(),'quest-videos-'));
try {
  for(const name of ['quest-finder.html','npc-quest-data.js','quest-walkthrough-data.js'])
    await copyFile(new URL('../'+name,import.meta.url),join(fixture,name));
  const first={id:'Aa12_-Bb345',title:'<b>Part 1 & "setup"</b>',start:0};
  const last={id:'bB23-_Cc456',title:'LongTitle'.repeat(12),start:2147483647};
  const bad=[null,{...first,id:[first.id]},{...first,id:first.id+'\n'},{...first,id:'bad&id=1234'},
    {...first,id:'Ãa12_-Bb345'},{...first,title:123},...[-1,1.5,2147483648,'70',null,undefined].map(start=>({...first,start}))];
  await writeFile(join(fixture,'quest-video-links.js'),`globalThis.QUEST_VIDEO_LINKS = ${JSON.stringify({610:[first,...bad,last],611:bad,93404:[first]})};\n`);
  await send('Page.navigate',{url:pathToFileURL(join(fixture,'quest-finder.html')).href+'#quest=610'});
  const panel='#quest-videos';
  await until(`!!document.querySelector('${panel} a')`);
  assert.equal(await evaluate(`!!document.querySelector('${walk}')`),false);
  for(const [lang,heading] of [['en','YouTube videos'],['pt-BR','Vídeos do YouTube']]) {
    await evaluate(`(()=>{const e=document.querySelector('#language');e.value=${JSON.stringify(lang)};e.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    assert.equal(await evaluate(`document.querySelector('${panel} h3').innerText`),heading);
    assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('${panel} a'),a=>[a.innerText,a.href,a.target,a.rel,a.childElementCount,!!a.getClientRects().length])`),[
      [first.title,'https://www.youtube.com/watch?v=Aa12_-Bb345','_blank','noopener noreferrer',0,true],
      [last.title,'https://www.youtube.com/watch?v=bB23-_Cc456&t=2147483647s','_blank','noopener noreferrer',0,true]]);
    assert.equal(await evaluate(`document.querySelectorAll('iframe,embed,video,${panel} img').length`),0);
    assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),'video title overflows at 320px');
  }
  if(process.env.TMPDIR){await evaluate(`document.querySelector('${panel}').scrollIntoView()`);const png=await send('Page.captureScreenshot',{format:'png'});await writeFile(join(process.env.TMPDIR,'wff-quest-videos-mobile.png'),Buffer.from(png.data,'base64'));}
  for(const id of [611,603]) {
    await evaluate(`location.hash='#quest=${id}'`);
    await until(`document.querySelector('#quest-command')?.value.endsWith('(${id}))')`);
    assert.equal(await evaluate(`!!document.querySelector('${panel}')`),false);
  }
  await evaluate(`location.hash='#quest=93404'`);
  await until(`!!document.querySelector('${walk} .walkthrough-video a') && !!document.querySelector('${panel} a')`);
  assert.equal(await evaluate(`document.querySelector('${walk} .walkthrough-video a').href`),'https://www.youtube.com/watch?v=YljPMrVgQoc');
} finally {await rm(fixture,{recursive:true,force:true});}
assert.equal(requests.filter(x=>/^https?:/.test(x)).length,0);
assert.deepEqual(errors,[]);
console.log('Chromium validated offline: search and chains; progression and guide routes; EN/PT-BR walkthroughs and direction search; exact video IDs and chapter times; 320px fit; zero console errors and remote requests.');
} finally {ws?.close();chrome.kill();}
