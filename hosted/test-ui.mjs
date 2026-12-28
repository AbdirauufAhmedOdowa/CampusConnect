import fs from 'node:fs';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const W=process.cwd();
process.chdir(W);
const {sql,DB}=await import('./local-db.mjs');
const worker=(await import('./dist/server/index.js')).default;
const origin='https://campus.example';
function request(url,init={}){
 const headers=new Headers(init.headers);
 headers.set('origin',origin);
 if(init.body) {
   const data=new FormData();
   for(const [k,v] of init.body) data.append(k,v);
   init.body=data
 }
 return worker.fetch(new Request(origin+url,{...init,headers}),{DB})
}
async function ui(motion){
 const html=await (await request('/')).text();
 const win=new JSDOM(html,{url:origin,runScripts:'outside-only'}).window;
 win.scrollTo=()=>{};
 if(motion){
  win.matchMedia=q=>({get matches(){return q.includes('no-preference')&&motion.enabled}});
  win.Element.prototype.animate=function(){
   motion.calls++;
   const effect={finished:Promise.resolve()};
   queueMicrotask(()=>effect.onfinish?.());
   return effect;
  };
 }
 Object.defineProperty(win.document,'hidden',{value:false});
 win.setInterval=(fn,ms)=>{assert.equal(ms,30000);win.tick=fn};
 win.HTMLDialogElement.prototype.showModal=function(){this.open=true};
 win.HTMLDialogElement.prototype.close=function(){this.open=false};
 win.fetch=request;
 win.eval(fs.readFileSync('../market/static/vendor/icons.js','utf8')+'\n'+fs.readFileSync('../market/static/market.js','utf8'));
 const $=s=>win.document.querySelector(s);
 const click=async s=>{const el=$(s); assert.ok(el,s);el.click();await new Promise(r=>setTimeout(r,85))};
 async function submit(sel,data){
  const f=$(sel);assert.ok(f,sel);
  for(const [key,val] of Object.entries(data)) f.elements[key].value=val;
  await f.onsubmit({target:f,preventDefault(){}});
  if($('dialog[open] .error')?.textContent)throw Error($('.error').textContent)
 }
 const signup=async name=>{const password=crypto.randomUUID();await submit('#entry form',{name,email:name+'@example.com',whatsapp:name==='Buyer'?'+12025550124':'+12025550123',password1:password,password2:password})};
 return {$,click,submit,signup,win};
}
const a=await ui();
assert.equal(a.win.document.querySelectorAll('#grid article').length,9);
await a.click('[data-page=shops]');
assert.equal(a.win.document.querySelectorAll('.storecard').length,3);
await a.click('.storecard');assert.ok(a.$('#grid .item'));
await a.click('#sell');await a.signup('Seller');
await a.submit('#panel form',{name:'Books Boutique',description:'Texts'});
assert.match(a.$('#dash').textContent,/Books Boutique/);
await a.click('#product');
assert.ok(a.$('#panel [name=image]'));
const owner=sql.prepare("select id from members where name='Seller'").get().id;
sql.prepare("INSERT INTO listings (owner,title,price,category,condition,description,pickup,whatsapp,photo,created) VALUES(?,?,?,?,?,?,?,?,?,?)").run(owner,'Computer Science','24.50','Textbooks','New','Course textbook','Gate','+12025550123',new Uint8Array([1]),new Date().toISOString());
const b=await ui();
await b.click('[data-id="101"]');
assert.ok(!b.$('#panel a'));
await b.click('#buy');
await b.signup('Buyer');
assert.ok(b.$('#proceed'));await b.click('#proceed');
assert.ok(b.$('#dash .pending'));
assert.ok(b.$('#panel a.whatsapp').href.startsWith('https://wa.me/12025550123?text='));
assert.ok(decodeURIComponent(b.$('#panel a.whatsapp').href).includes('Computer Science'));
await b.click('#doneOrder');
await a.click('#close');await a.click('#reload');
assert.match(a.$('#dash').textContent,/buyer@example.com/);
assert.ok(a.$('#dash .whatsapp').href.startsWith('https://wa.me/12025550124?text='));
await a.click('[data-act$="accept/"]');await a.click('#proceed');
await b.click('#reload');assert.match(b.$('.pending').textContent,/Accepted/);
await a.click('[data-act$="complete/"]');await a.click('#proceed');
assert.match(a.$('.stats').textContent,/24.50/);
await b.click('#reload');assert.match(b.$('.stats').textContent,/24.50/);
const c=await ui();await c.click('#joinTab');await c.signup('Owner');
sql.exec("UPDATE members SET admin=1 WHERE name='Owner'");
await c.click('#reload');await c.click('[data-page=admin]');
assert.match(c.$('.records').textContent,/Books Boutique/);
assert.equal(c.$('#dash [data-copy]').dataset.copy,'');
await c.click('[data-tab="Accounts"]');assert.match(c.$('.records').textContent,/12025550124/);
await c.click('[data-tab="Top sellers"]');
assert.match(c.$('.stats').textContent,/Accounts3Open shops1Completed sales1Sales value\$24.50/);
await c.click('[data-tab="Top buyers"]');assert.match(c.$('.records').textContent,/buyer@example.com/);
await c.click('[data-member]');assert.match(c.$('.memberView').textContent,/Bought 1 for \$24.50/);
for(const section of ['Accounts','Top sellers','Shops','Listings','All orders','Examples'])await c.click('[data-tab="'+section+'"]');
console.log('Verified public catalog, shops, seller registration, buyer signup during checkout, order/fulfilment, seller and admin totals, rankings and account histories.');

await c.click('[data-tab="Accounts"]');
c.$('#filterUser').value='Buyer';
sql.exec("UPDATE members SET name='Buyer updated' WHERE name='Buyer'");
await c.win.tick();
assert.match(c.$('.records').textContent,/Buyer updated/);
assert.equal(c.$('#filterUser').value,'Buyer');
await c.click('#account');
await c.click('#changePassword');
await c.win.tick();
assert.ok(c.$('#passwordForm'));
await c.click('#close');
const motion={enabled:false,calls:0};
const t=await ui(motion);
const initialCard=t.$('[data-save="2"]').closest('article');
await t.click('[data-save="2"]');
assert.equal(t.$('[data-save="2"]').closest('article'),initialCard);
assert.equal(motion.calls,0);
assert.equal(t.$('[data-save="2"]').getAttribute('aria-pressed'),'true');
motion.enabled=true;
await t.click('[data-page="saved"]');
assert.equal(t.win.document.querySelectorAll('#grid article').length,1);
await t.click('[data-save="2"]');
assert.equal(t.win.document.querySelectorAll('#grid article').length,0);
await t.click('[data-page="browse"]');
await t.click('[data-save="3"]');
assert.ok(motion.calls>0);
motion.enabled=false;
const callsBeforeAdd=motion.calls;
for(const id of [1,2,3])await t.click('[data-add="'+id+'"]');
assert.equal(motion.calls,callsBeforeAdd);
await t.click('[data-page=cart]');
assert.equal(t.$('#cartTotal').textContent,'$550.00');
await t.click('[data-line="2"][data-qty="2"]');
assert.equal(t.$('#cartTotal').textContent,'$575.00');
await t.click('[data-line="1"][data-qty="0"]');
assert.equal(t.$('#cartTotal').textContent,'$95.00');
await t.click('[data-checkout=practice]');
await t.signup('Student');
await t.click('#place');
assert.match(t.$('#slip').textContent,/95.00/);
assert.equal(t.$('#cartCount').textContent,'0');
let printed=false;
t.win.print=()=>printed=true;
await t.click('#printSlip');assert.ok(printed);
await t.click('#doneSlip');
await t.click('#reload');
await t.click('[data-tab=Receipts]');await t.click('[data-receipt]');
assert.match(t.$('#slip').textContent,/Practice receipt/);
assert.equal(t.$('#favCount').textContent,'1');
await t.click('#doneSlip');
for(const price of ['23.89','12.10']){
 sql.prepare("INSERT INTO listings (owner,title,price,category,condition,description,pickup,whatsapp,photo,created) VALUES(?,?,?,?,?,?,?,?,?,?)").run(owner,'Extra book',price,'Textbooks','Good','Notes','Hall','+12025550123',new Uint8Array([1]),new Date().toISOString());
}
await t.click('[data-page=browse]');
await t.click('[data-add="102"]');await t.click('[data-add="103"]');
await t.click('[data-page=cart]');
assert.equal(t.$('#cartTotal').textContent,'$35.99');
await t.click('[data-checkout=live]');await t.click('#place');
assert.match(t.$('#slip').textContent,/35.99/);
assert.equal(t.win.document.querySelectorAll('#panel a.whatsapp').length,2);
t.win.close();
console.log('Cart, favourites, quantity, removal, checkout, print action, real and practice receipts OK');

for(const user of [a,b,c])user.win.close();

const ownerRow=sql.prepare("SELECT email FROM members WHERE admin=1").get();
const tempPass=crypto.randomUUID(),freshPass=crypto.randomUUID(),tempSalt=crypto.randomUUID();
const {pbkdf2Sync}=await import('node:crypto');
sql.prepare("UPDATE members SET temporary_until=?,salt=?,password_hash=? WHERE admin=1").run(Date.now()+60000,tempSalt,pbkdf2Sync(tempPass,tempSalt,100000,32,"sha512").toString("hex"));
const resetPage=await ui();
await resetPage.click("footer [data-page=admin]");
await resetPage.submit('#entry form',{email:ownerRow.email,password:tempPass});
assert.ok(resetPage.$('#passwordForm'));
assert.equal(resetPage.win.sessionStorage.getItem('cc_session'),null);
await resetPage.submit('#passwordForm',{new_password1:freshPass,new_password2:freshPass});
assert.match(resetPage.$('#dash').textContent,/Admin dashboard/);
resetPage.win.close();
console.log('Dashboard refresh, filters and temporary admin login OK');
