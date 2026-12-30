// Opens every screen in both themes, three text sizes and three phone widths, and reports text that wraps badly:
// a word alone on the last line, a word cut in two, or a page wider than the phone. Leaves screenshots in tmp/.
import { spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import puppeteer from 'puppeteer-core'
const U='http://localhost:8799',wait=ms=>new Promise(r=>setTimeout(r,ms)),sql=q=>fetch(U+'/api/__sql',{method:'POST',body:JSON.stringify([q,[]])})
const P=[['Jose','u1'],['Ana','u2'],['Eva','u3']].map(([name,id])=>({name,id:id.padEnd(36,'0'),t:randomBytes(32).toString('base64url')}))
const srv=spawn('npx',['wrangler','dev','test/entry.ts','--port','8799','--var','GOOGLE_CLIENT_ID:test'],{stdio:'pipe',detached:true})
for(let i=0;i<60;i++){try{await fetch(U);break}catch{await wait(500)}}
await sql(`DELETE FROM families; DELETE FROM users; `+P.map(p=>`INSERT INTO users VALUES('${p.id}','g${p.id}','${p.name}',1); INSERT INTO sessions VALUES('${createHash('sha256').update(p.t).digest('hex')}','${p.id}',${Date.now()+9e8});`).join(' '))
const b=await puppeteer.launch({executablePath:'/usr/bin/google-chrome',args:['--no-sandbox']}),err=[]
const open=async(p,dark)=>{const c=await b.createBrowserContext(),g=await c.newPage();await g.setViewport({width:390,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});if(dark)await g.emulateMediaFeatures([{name:'prefers-color-scheme',value:'dark'}]);g.on('pageerror',e=>err.push(e.message));await c.setCookie({name:'__Host-sid',value:p.t,domain:'localhost',path:'/',secure:true,httpOnly:true,sameSite:'Strict'});return g}
const call=(g,m,p,body)=>g.evaluate(async(m,p,body)=>{const r=await fetch('/api/'+p,{method:m,headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});return r.status===204?null:r.json()},m,p,body)
try{
 const a=await open(P[0]);await a.goto(U);const n=await open(P[1],true);await n.goto(U)
 const {id:f}=await call(a,'POST','families',{name:'Casa'});const {token}=await call(a,'POST',`f/${f}/invites`);await call(n,'POST','invites/accept',{token})
 const cat=await call(a,'GET','catalog?v=2'),find=s=>cat.rows.find(r=>r[1].startsWith(s))
 const add=async(g,s,q=1)=>{const r=find(s);if(!r)return console.log('no',s);return call(g,'POST',`f/${f}/items`,{name:r[1],detail:r[3],catalogId:r[0],catalogPhoto:r[4],qty:q})}
 const milk=await add(a,'Leche entera Hacendado',2);await add(a,'Plátano de Canarias',6);await add(a,'Café molido natural');await add(a,'Aguacate',3)
 await add(n,'Yogur griego natural',2);await add(n,'Limones');const eggs=await add(n,'Pan de molde blanco familiar')
 await call(a,'PATCH',`f/${f}/items/${eggs.id}`,{done:true})

 for (const x of ['Aceite de oliva virgen extra Hacendado','Detergente ropa','Papel higiénico','Champú','Tomate frito','Queso curado mezcla','Zumo']) await add(n,x)
 const own=await call(a,'POST',`f/${f}/items`,{name:'Pan de la esquina'});await call(a,'PUT',`f/${f}/products/${own.productId}/prices`,{store:'Lidl',cents:280,place:'pasillo 3'});await call(a,'PUT',`f/${f}/products/${own.productId}/prices`,{store:'Aldi',cents:310,place:''})
 const audit=g=>g.evaluate(()=>{const out=[],top=[...document.querySelectorAll('dialog[open]')].pop()??document.querySelector('#app')
  for(const e of top.querySelectorAll('.name,.under i,.price,p,h1,h2,h3,.btn,.link,.menu>*,.row>span:not(.who),.aisle>span:not(.pic),.chips button,.tabs button,.size button,.more,label,.store>b,.store>b span,#plus,#offline span')){
   if(!e.offsetParent||e.closest('.pic'))continue
   const w=document.createTreeWalker(e,NodeFilter.SHOW_TEXT),words=[];let cut=false
   for(let t;t=w.nextNode();){if(e.matches('.store>b,.row>span')&&t.parentElement!==e)continue;for(const m of t.data.matchAll(/[^\s\u00a0]+/g)){const r=document.createRange();r.setStart(t,m.index);r.setEnd(t,m.index+m[0].length);const c=r.getClientRects();if(c.length){words.push(Math.round(c[c.length-1].bottom));if(new Set([...c].map(q=>Math.round(q.bottom))).size>1)cut=true}}}
   const lines=[];for(const y of words){if(!lines.length||Math.abs(lines.at(-1)[0]-y)>6)lines.push([y,0]);lines.at(-1)[1]++}
   if(cut)out.push('CORTADA '+e.textContent);else if(lines.length>1&&lines.at(-1)[1]===1)out.push((words.length===2?'dos ':'SUELTA ')+e.textContent)
  }
  if(document.documentElement.scrollWidth>innerWidth)out.push('ANCHO '+document.documentElement.scrollWidth)
  for(const e of top.querySelectorAll('.item,.cell')){const st=e.querySelector(':scope>.stepper');if(st){const q=st.getBoundingClientRect();for(const x of e.querySelectorAll('.under i,.name')){const r=document.createRange();r.selectNodeContents(x);for(const z of r.getClientRects())if(z.right>q.left+1&&z.left<q.right&&z.bottom>q.top+2&&z.top<q.bottom-2){out.push('TAPADO '+x.textContent);break}}}}
  return out})
 const found=new Map(),bad=(k,l)=>l.forEach(x=>{const m=found.get(x)??[];m.push(k);found.set(x,m)})
 const js=(g,fn,...z)=>g.evaluate(fn,...z),click=(g,q)=>g.$eval(q,x=>x.click())
 const tour=async(g,T,Z,W)=>{const k=`${T||'morado'}/${Z||'n'}/${W}`,pic=q=>W===390?g.screenshot({path:`tmp/t-${T||'morado'}-${Z||'n'}-${q}.png`}):0
  await g.setViewport({width:W,height:844,deviceScaleFactor:W===390?2:1,isMobile:true,hasTouch:true})
  await js(g,(T,Z)=>{localStorage.setItem('theme',T);localStorage.setItem('text',Z)},T,Z);await g.reload();await g.waitForSelector('.item');await wait(700)
  bad(k+' lista',await audit(g));await pic('lista')
  await click(g,'#edit');await wait(60);bad(k+' editar',await audit(g));await pic('editar');await click(g,'#edit')
  await g.waitForNetworkIdle({idleTime:300});await g.setOfflineMode(true);await wait(200);await js(g,()=>dispatchEvent(new Event('offline')));await g.waitForSelector('#offline');bad(k+' sin cobertura',await audit(g));await pic('sin-cobertura');await click(g,'#plus');await wait(60);bad(k+' aviso',await g.evaluate(()=>{const e=document.querySelector('#toast.on span'),r=document.createRange(),t=e.firstChild,i=t.data.search(/\S+$/);r.setStart(t,i);r.setEnd(t,t.length);const y=r.getBoundingClientRect().top;r.setStart(t,Math.max(0,t.data.slice(0,i-1).search(/\S+$/)));r.setEnd(t,i-1);return Math.abs(r.getBoundingClientRect().top-y)>6?['SUELTA '+t.data]:[]}));await g.setOfflineMode(false);await js(g,()=>dispatchEvent(new Event('online')));await g.waitForFunction(()=>!document.querySelector('#offline'))
  await click(g,'#tab-store');await wait(60);bad(k+' súper',await audit(g));await pic('super');await click(g,'#tab-person')
  await click(g,'#plus');await g.waitForSelector('.aisle');await wait(300);bad(k+' añadir',await audit(g));await pic('anadir')
  await click(g,'.aisle');await wait(120);bad(k+' sección',await audit(g));await g.type('#add input','leche');await wait(120);bad(k+' buscar',await audit(g));await pic('buscar');await js(g,()=>document.querySelector('#add').close())
  await click(g,'.item .body');await wait(400);bad(k+' ficha',await audit(g));await pic('ficha');await click(g,'#sheet .round');await wait(50)
  await click(g,'#group');await wait(450);bad(k+' ajustes',await audit(g));await js(g,()=>document.querySelector('.size').scrollIntoView({block:'center'}));await pic('ajustes');await click(g,'#sheet .round')}
 await Promise.all([[a,''],[n,'apple']].map(async([g,T])=>{for(const Z of ['','l','xl'])for(const W of [390,360,412])await tour(g,T,Z,W)}))
 const e=await open(P[2]);for(const W of [360,390]){await e.setViewport({width:W,height:844,deviceScaleFactor:2,isMobile:true,hasTouch:true});await e.goto(U);await e.waitForSelector('.looks');await wait(200);bad('bienvenida/'+W,await audit(e))}
 await e.screenshot({path:'tmp/t-elegir-1.png'});await click(e,'#look-blue');await wait(150);await e.screenshot({path:'tmp/t-elegir-2.png'});bad('bienvenida azul',await audit(e))
 await e.evaluate(()=>[...document.querySelectorAll('.btn')].find(x=>x.textContent==='Continuar').click());await wait(200);bad('primer grupo',await audit(e));await e.reload();await wait(700)
 console.log('no vuelve a preguntar:',!(await e.$('.looks')),'tema:',await e.evaluate(()=>document.documentElement.dataset.theme),'quien ya tenía grupo no lo ve:',!(await a.$('.looks')))
 for(const [x,m] of found)console.log(x,'|',m.length,m.slice(0,2).join('; '))
 console.log('revisado:',18,'combinaciones')
}catch(e){console.log('FALLO',e)}finally{console.log(err);await b.close();process.kill(-srv.pid)}
