const response=(value,status=200)=>Response.json(value,{status,headers:{'cache-control':'private,no-store'}});
const error=(message,status=400)=>response({error:message},status);
const ok=()=>response({ok:true});
const guest={hosted:true,user:'',email:'',admin:false,items:[],members:[],deals:[],categories:sample.categories,conditions:sample.conditions};
const now=()=>new Date().toISOString();
const escapeHtml=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
async function homepage(origin,db,id) {
 const data=await marketState(db,null);
 let shell=html;
 if(id!==undefined){
   const item=data.items.find(i=>i.id===id);
   if(!item)return error('Listing no longer available.',404);
   shell=html.replaceAll('CampusConnect | Student Marketplace in Mogadishu',()=>escapeHtml(item.title).replaceAll('%','&#37;')+' | CampusConnect')
      .replace(/<meta name="description" content="[^"]*">/,()=>`<meta name="description" content="${escapeHtml(item.description.slice(0,155)).replaceAll('%','&#37;')}">`)
      .replaceAll('%%ORIGIN%%/">', '%%ORIGIN%%/product/'+id+'/">')
      .replace('%%ORIGIN%%/static/img/campus-kit.webp','%%ORIGIN%%'+item.image)
      .replace('<meta property="og:description" content="Student marketplace in Mogadishu">',()=>`<meta property="og:description" content="${escapeHtml(item.description.slice(0,155)).replaceAll('%','&#37;')}">`);
   if(!item.sample){
     const structured={"@context":"https://schema.org","@type":"Product",name:item.title,description:item.description,image:origin+item.image,
       offers:{"@type":"Offer",price:item.price,priceCurrency:"USD",availability:"https://schema.org/"+(item.locked?"OutOfStock":"InStock"),url:origin+'/product/'+id+'/'}};
     shell=shell.replace(/<script type="application\/ld\+json">.*?<\/script>/,()=>'<script type="application/ld+json">'+JSON.stringify(structured).replaceAll('<','\\u003c').replaceAll('%','\\u0025')+'</script>');
   }
   if(item.sample)shell=shell.replace('index,follow','noindex,follow');
 }
 const cards=data.items.map(r=>`<article><div class="cover"><img src="${r.image}" alt="${escapeHtml(r.title)}"></div><div class="line"><a class="item" href="/product/${r.id}/">${escapeHtml(r.title)}</a><span class="price">$${escapeHtml(r.price)}</span></div><p class="meta">${r.sample?"Practice only · ":""}${escapeHtml(r.category)} · ${escapeHtml(r.pickup)}</p></article>`).join('');

 const body=shell.replaceAll('%%ORIGIN%%',origin).replace(/%%(DATA|GRID)%%/g,slot=>slot==='%%DATA%%'?JSON.stringify(data).replaceAll('<','\\u003c'):cards);
 return new Response(body,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; base-uri 'none'; form-action 'self'; object-src 'none'; frame-ancestors 'none'"}});
}
const hex=buffer=>Array.from(new Uint8Array(buffer),c=>c.toString(16).padStart(2,'0')).join('');
const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const enc=new TextEncoder();
const digest=async value=>hex(await crypto.subtle.digest('SHA-256',enc.encode(value)));
async function hashPassword(pass,salt){
 const key=await crypto.subtle.importKey('raw',enc.encode(pass),'PBKDF2',false,['deriveBits']);
 return hex(await crypto.subtle.deriveBits({name:'PBKDF2',salt:enc.encode(salt),iterations:100000,hash:'SHA-512'},key,256));
}
async function allowed(db,key,max){
 const expires=Math.floor(Date.now()/600000)+1;
 const bucket=await digest(key+':'+expires);
 const counter=await db.prepare('INSERT INTO limits_cc(bucket,hits,expires) VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,expires).first();
 return counter.hits<=max;
}
const phoneError='Enter an international WhatsApp number, for example +252 61 XXX XXXX.';
function normalizePhone(raw){
 let n=String(raw||'').replace(/[\s().-]/g,'');
 if(n.startsWith('00'))n='+'+n.slice(2);
 else if(/^0[1-9][0-9]{8}$/.test(n))n='+252'+n.slice(1);
 else if(n.startsWith('252'))n='+'+n;
 if(n.startsWith('+252')&&!/^\+252[1-9][0-9]{8}$/.test(n))return '';
 return /^\+[1-9][0-9]{7,14}$/.test(n)?n:'';
}
// A one-time rotation is provisioned privately by the deployment owner.
// It only matches the previous salt of one existing administrator. Nothing
// from the HTTP request can choose an account, credentials or permissions.
async function rotateOwner(db,config){
 const {owner,previous,salt,hash}=JSON.parse(config);
 if(!owner||!previous||!salt||!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid rotation settings');
 await db.batch([
  db.prepare(`DELETE FROM sessions WHERE owner=? AND EXISTS (
     SELECT 1 FROM members WHERE id=? AND admin=1 AND active=1 AND salt=?)`)
   .bind(owner,owner,previous),
  db.prepare(`UPDATE members SET recovery='',salt=?,password_hash=?,temporary_until=?
     WHERE id=? AND admin=1 AND active=1 AND salt=?`)
   .bind(salt,hash,Date.now()+2*60*60*1000,owner,previous),
  logChange(db,'system','user',owner,'rotation','Operator initiated password reset')
 ]);
}
async function changePassword(db,member,data,old){
 const password=String(data.get('new_password1')||'');
 if(password!==data.get('new_password2'))return error('Passwords do not match.');
 if(password===old||password.length<12||password.length>128||!/[a-z]/i.test(password)||
    !/\d/.test(password)||password.toLowerCase().includes('password')||password.toLowerCase()===member.email.toLowerCase())
    return error('Choose a new password of 12–128 characters including letters and numbers.');
 const salt=random();
 const hash=await hashPassword(password,salt);
 const result=await db.batch([
  db.prepare(`UPDATE members SET recovery='',salt=?,password_hash=?,temporary_until=0 WHERE id=? AND active=1 AND salt=? AND (temporary_until=0 OR temporary_until>?)`)
    .bind(salt,hash,member.id,member.salt,Date.now()),
  db.prepare('DELETE FROM sessions WHERE owner=? AND EXISTS (SELECT 1 FROM members WHERE id=? AND salt=?)')
    .bind(member.id,member.id,salt),
  db.prepare("INSERT INTO audit(actor,kind,target,action,reason) SELECT id,'user',id,'password','Password changed' FROM members WHERE id=? AND salt=?").bind(member.id,salt)
 ]);
 if(!result[0].meta.changes)return error('Sign in again to change your password.',409);
 return createSession(db,member.id,salt);
}

async function account(request,db,action){
 const data=await request.formData();
 const email=String(data.get('email')||'').trim().toLowerCase();
 const register=action==='register';
 const password=String(data.get(register?'password1':'password')||'');
 if(email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return error('Enter a valid email address.');
 if(!password||password.length>128)return error('Check your password.');
 const ip=request.headers.get('cf-connecting-ip');
 if(!await allowed(db,'auth:'+email,12)||ip&&!await allowed(db,'ip:'+ip,100))return error('Too many attempts. Try again in ten minutes.',429);
 let id,loginSalt;
 if(register){
  const number=normalizePhone(data.get('whatsapp'));
  if(!number)return error(phoneError);
  const name=String(data.get('name')||'').trim();
  if(name.length<2||name.length>60)return error('Please enter your full name.');
  if(password!==data.get('password2'))return error('Passwords do not match.');
  if(password.length<8||/^\d+$/.test(password)||['password','password1','password123',email].includes(password.toLowerCase()))return error('Choose a stronger password with at least 8 characters.');
  id=crypto.randomUUID();
  const salt=loginSalt=random();
  const result=await db.prepare('INSERT OR IGNORE INTO members(id,email,name,salt,password_hash,created,whatsapp) VALUES(?,?,?,?,?,?,?)').bind(id,email,name,salt,await hashPassword(password,salt),now(),number).run();
  if(!result.meta.changes)return error('Email already registered. Sign in instead.');
 }else{
  const m=await db.prepare('SELECT id,email,salt,password_hash,active,temporary_until FROM members WHERE email=?').bind(email).first();
  if(m?.temporary_until&&!await allowed(db,'recovery:'+m.id,5))return error('Try again in ten minutes.',429);
  const value=await hashPassword(password,m?.salt||random());
  if(!m?.active||value!==m.password_hash)return error('Email or password is incorrect, or the account is inactive.',403);
  if(m.temporary_until){
   if(m.temporary_until<=Date.now())return error('Temporary password expired. Request a new reset from the site owner.',403);
   if(!data.has('new_password1'))return response({mustChange:true});
   return changePassword(db,m,data,password);
  }
  id=m.id;
  loginSalt=m.salt;
 }
 return createSession(db,id,loginSalt);
}
async function createSession(db,id,salt){
 const ticket=random();
 const issued=await db.batch([
  db.prepare('DELETE FROM sessions WHERE expires<=?').bind(Date.now()),
  db.prepare('DELETE FROM limits_cc WHERE expires<=?').bind(Math.floor(Date.now()/600000)),
  db.prepare('INSERT INTO sessions(digest,owner,expires) SELECT ?,id,? FROM members WHERE id=? AND active=1 AND salt=? AND temporary_until=0')
   .bind(await digest(ticket),Date.now()+86400000,id,salt)
 ]);
 if(!issued[2].meta.changes)return error('Sign in again.',403);
 return response({ticket});
}
const sampleGroups={
 'sample-tech':['Electronics'],
 'sample-books':['Textbooks','Supplies','Dorm'],
 'sample-daily':['Fashion','Other']
};
const sampleGroup=item=>Object.keys(sampleGroups).find(k=>sampleGroups[k].includes(item.category));

async function marketState(db,member){
 const m=member||{id:'',admin:0,name:'',email:''};
 const admin=!!m.admin;
 const statements=[
  db.prepare(`SELECT l.id,l.title,l.price,l.category,l.condition,l.description,l.pickup,
    l.hidden,l.moderation,CASE WHEN l.extra2 IS NOT NULL THEN 2 WHEN l.extra1 IS NOT NULL THEN 1 ELSE 0 END AS extra,
    CASE WHEN ?<>'' AND h.public_chat=1 THEN COALESCE(NULLIF(s.whatsapp,''),l.whatsapp) ELSE '' END AS whatsapp,l.created AS date,l.sold,
    l.owner=? AS mine,l.owner AS storeOwner,(l.sold=0 AND s.active=1 AND s.restricted=0 AND l.moderation='Active' AND l.hidden=0 AND l.owner NOT IN (SELECT owner FROM removed_shops)) AS visible,
    EXISTS(SELECT 1 FROM deals d WHERE d.listing=l.id AND d.status IN ('Pending','Completed')) AS locked
    FROM listings l JOIN members s ON s.id=l.owner LEFT JOIN shops h ON h.owner=l.owner
    WHERE ?=1 OR (s.active=1 AND s.restricted=0 AND l.owner NOT IN (SELECT owner FROM removed_shops)
    AND ((l.sold=0 AND l.moderation='Active' AND l.hidden=0) OR l.owner=?)) ORDER BY l.id DESC`).bind(m.id,m.id,m.admin,m.id),
  db.prepare(`SELECT s.id AS owner,s.active,s.restricted,s.whatsapp,h.campus,h.public_chat,h.avatar IS NOT NULL AS hasAvatar,(s.verified AND s.university=h.campus) AS verified,s.id IN (SELECT owner FROM removed_shops) AS removed,h.id,h.name,h.description,h.created AS date,
    (SELECT MIN(l.id) FROM listings l WHERE l.owner=s.id) AS firstItem
    FROM members s LEFT JOIN shops h ON h.owner=s.id
    WHERE (?=1 OR (s.active=1 AND s.restricted=0 AND s.id NOT IN (SELECT owner FROM removed_shops))) AND (h.id IS NOT NULL OR EXISTS(SELECT 1 FROM listings WHERE owner=s.id))`).bind(m.admin),
  db.prepare("SELECT owner FROM removed_shops WHERE owner=? OR owner LIKE 'sample-%'").bind(m.id)
 ];
 if(member)statements.push(
  db.prepare('SELECT item FROM favorites WHERE owner=?').bind(m.id),
  db.prepare(`SELECT d.id,d.receipt,d.listing,d.title,d.price,d.status,d.accepted,d.legacyWindow,d.acceptedAt,d.closedAt,d.received,
    COALESCE(NULLIF(d.pickup,''),l.pickup,'') AS pickup,
    CASE WHEN d.status<>'Pending' THEN '' WHEN d.seller=? AND b.active=1 THEN b.whatsapp
         WHEN d.buyer=? AND s.active=1 THEN COALESCE(NULLIF(s.whatsapp,''),l.whatsapp,'') ELSE '' END AS whatsapp,
    d.created AS date,b.name AS buyer,s.name AS seller,
    d.buyer=? AS buying,d.seller=? AS selling,CASE WHEN ?=1 THEN b.email ELSE '' END AS contact,
    CASE WHEN ?=1 THEN d.seller END AS sellerId, CASE WHEN ?=1 THEN d.buyer END AS buyerId
    FROM deals d JOIN members b ON d.buyer=b.id JOIN members s ON d.seller=s.id LEFT JOIN listings l ON l.id=d.listing
    WHERE ?=1 OR d.buyer=? OR d.seller=? ORDER BY d.id DESC`).bind(m.id,m.id,m.id,m.id,m.admin,m.admin,m.admin,m.admin,m.id,m.id),
  db.prepare('SELECT code,created AS date,lines FROM practice_receipts WHERE owner=? ORDER BY created DESC').bind(m.id),
  admin?db.prepare('SELECT id,name,email,whatsapp,created AS date,admin,active,restricted,verified,university,erased FROM members ORDER BY created DESC'):db.prepare('SELECT 1 FROM members WHERE admin=1 LIMIT 1')
 );
 if(member)statements.push(db.prepare('SELECT id,status,date,reason FROM reports WHERE reporter=? ORDER BY id DESC').bind(m.id));
 if(admin)statements.push(db.prepare('SELECT * FROM reports ORDER BY id DESC'), db.prepare('SELECT * FROM audit ORDER BY id DESC'));
 const [list,stores,hidden,saved,transactions,practice,directory,tickets,reports,audit]=await db.batch(statements);
 const removed=new Set(hidden.results.map(r=>r.owner));
 const removedSamples=Object.keys(sampleGroups).filter(key=>removed.has(key));
 const fav=new Set((saved?.results||[]).map(row=>row.item));
 const shops=new Map(stores.results.map(r=>[r.owner,{
   id:r.id||'legacy-'+r.firstItem,name:r.name||'Campus shop '+r.firstItem,description:r.description||'',
   campus:r.campus||'',publicChat:!!r.public_chat,verified:!!r.verified,avatar:r.hasAvatar&&r.active&&!r.restricted&&!r.removed?'/avatar/'+r.id+'/':'',
   whatsapp:member&&r.public_chat?r.whatsapp:'',active:!!r.active&&!r.restricted&&!r.removed,mine:r.owner===m.id,...(admin?{owner:r.owner,date:r.date,removed:!!r.removed}:{})
 }]));
 const items=list.results.map(({storeOwner,...r})=>{
   const store=shops.get(storeOwner);
   return {...r,shopId:store.id,campus:store.campus,verified:store.verified,seller:store.name,id:r.id+100,image:'/items/'+(r.id+100)+'/photo/'};
 }).concat(sample.items.filter(i=>!removed.has(sampleGroup(i))).map(r=>({...r,seller:'Campus sample',visible:true,shopId:''}))).map(r=>({...r,saved:fav.has(r.id)}));
 const deals=(transactions?.results||[]).map(row=>({...row,listing:row.listing+100}));
 const roles=member?['buyer']:[];
 if(shops.has(m.id)&&!m.restricted&&!removed.has(m.id))roles.push('seller');
 if(admin)roles.push('owner');
 return {...guest,roles,university:m.university||"",verified:!!m.verified,tickets:tickets?.results||[],shopRemoved:!!m.restricted||removed.has(m.id),...(admin?{removedSamples,reports:reports.results,audit:audit.results}:{}),user:m.name,email:m.email,whatsapp:m.whatsapp||"",admin,canClaim:!!ownerHash&&!!member&&!admin&&!directory.results.length,
    practice:(practice?.results||[]).map(p=>({...p,lines:JSON.parse(p.lines)})), items,shops:[...shops.values()],deals,members:admin?directory.results:[]};
}
async function saveShop(db,user,request){
 const form=await request.formData();
 const name=String(form.get('name')||'').trim().replace(/\s+/g,' ');
 const description=String(form.get('description')||'').trim();
 if(name.length<2||name.length>60||description.length>240)return error('Check the shop name and description.');
 const campus=String(form.get('campus')||'').trim();
 if(campus.length<2||campus.length>80)return error('Check campus name.');
 let avatar;
 try{avatar=await photoBytes(form.get('avatar'))}catch{return error('Use a valid JPEG, at least 160px per side.')}
 const taken=error('That shop name is already taken.',409);
 try{
  const [result]=await db.batch([db.prepare(`INSERT INTO shops(id,owner,name,description,created,campus,public_chat,avatar)
    SELECT COALESCE((SELECT 'legacy-' || MIN(id) FROM listings WHERE owner=?),?),?,?,?,?,?,?,?
    WHERE EXISTS(SELECT 1 FROM members WHERE id=? AND active=1 AND restricted=0) AND ? NOT IN (SELECT owner FROM removed_shops)
    ON CONFLICT(owner) DO UPDATE SET name=excluded.name,description=excluded.description,campus=coalesce(nullif(excluded.campus,''),shops.campus),public_chat=excluded.public_chat,avatar=coalesce(excluded.avatar,shops.avatar)`)
    .bind(user,crypto.randomUUID(),user,name,description,now(),campus,form.get('chat')==='yes'?1:0,avatar,user,user),
    db.prepare("INSERT INTO audit(actor,kind,target,action,reason) SELECT owner,'shop',id,'save','Seller updated shop' FROM shops WHERE owner=? AND changes()>0").bind(user)]);
  if(!result.meta.changes)return error('Only the marketplace owner can restore your shop.',403);
 }catch(e){if(String(e.message).includes('UNIQUE'))return taken;throw e}
 return ok();
}

async function writeListing(request,db,user,id,number){
 if(Number(request.headers.get('Content-Length'))>2500000) return error('Image too large.',413);
 const form=await request.formData();
 const values=['title','price','category','condition','description','pickup','whatsapp'].map(key=>String(form.get(key)||'').trim());
 values[6]=number;
 const [title,price,category,condition,description,pickup,phone]=values;
 if(!title || title.length>80 || description.length<16 || description.length>1000 || pickup.length<5 || /http|home address|my house/i.test(pickup) || pickup.length>60) return error('Check title, description and pickup location.');
 if(!sample.categories.includes(category)||!sample.conditions.includes(condition)) return error('Choose a category and condition.');
 if(!/^\d{1,6}(\.\d{1,2})?$/.test(price)||Number(price)<0.01) return error('Enter a valid price.');
 if(!/^\+?[1-9][0-9]{7,14}$/.test(phone)) return error('Check the country code and phone number.');
 const file=form.get('image');
 let image,extra1,extra2;
 try{
  image=await photoBytes(file);
  extra1=await photoBytes(form.get('extra1'));
  extra2=await photoBytes(form.get('extra2'));
 }catch{return error('Use valid JPEGs, at least 160px per side and under 800 KB each.')}
 if(extra2&&!extra1||extra1&&!image)return error('Add the second photo first.');
 const eligible="SELECT id FROM members WHERE active=1 AND restricted=0 AND id NOT IN (SELECT owner FROM removed_shops)";
 if(!id){
  if(!image) return error('Choose a photo.');
  const count=await db.prepare('SELECT COUNT(*) AS n FROM listings WHERE moderation=\'Active\' AND owner=?').bind(user).first();
  if(count.n>=40) return error('You can keep up to 40 listings.');
  const [inserted]=await db.batch([db.prepare(`INSERT INTO listings(title,price,category,condition,description,pickup,whatsapp,owner,photo,extra1,extra2,created) SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE ? IN (${eligible})`).bind(...values,user,image,extra1,extra2,now(),user),
   db.prepare("INSERT INTO audit(actor,kind,target,action,reason) SELECT ?,'listing',last_insert_rowid()+100,'create','Seller posted listing' WHERE changes()>0").bind(user)]);
  if(!inserted.meta.changes)return error('Shop unavailable.',403);
 }else{
  const [changed]=await db.batch([db.prepare(`UPDATE listings SET title=?,price=?,category=?,condition=?,description=?,pickup=?,whatsapp=?,photo=COALESCE(?,photo),extra1=CASE WHEN ? THEN ? ELSE extra1 END,extra2=CASE WHEN ? THEN ? ELSE extra2 END WHERE id=? AND owner=? AND moderation='Active' AND owner IN (${eligible}) AND NOT EXISTS (SELECT 1 FROM deals WHERE listing=? AND status IN ('Pending','Completed'))`).bind(...values,image,image?1:0,extra1,image?1:0,extra2,id,user,id),logChange(db,user,'listing',id+100,'edit','Seller saved listing')]);
  if(!changed.meta.changes)return error('Listing no longer available for editing.',409);
 }
 return response({ok:true});
}
async function route(request,env){
 const {pathname:path,origin}=new URL(request.url);
 const db=env.DB;
 const get=request.method==='GET'||request.method==='HEAD';
 if(env.OWNER_ROTATION&&(path==='/'||path==='/account/login/'))await rotateOwner(db,env.OWNER_ROTATION);
 if(path==='/'||path==='/api/state/'||path==='/checkout/'||path.startsWith('/product/')||path.startsWith('/deals/')||path.startsWith('/manage/order/')||(!get&&path.startsWith('/items/')))await expire(db);
 if(get){
  if(path==='/robots.txt')return new Response('User-agent: *\nAllow: /\nDisallow: /account/\nDisallow: /api/\nSitemap: '+origin+'/sitemap.xml\n',{headers:{'content-type':'text/plain; charset=utf-8'}});
  const product=path.match(/^\/product\/(\d+)\/$/);
  if(product)return homepage(origin,db,Number(product[1]));
  if(path==='/sitemap.xml'){
   const ids=await db.prepare('SELECT l.id FROM listings l JOIN members m ON m.id=l.owner WHERE l.sold=0 AND l.moderation=\'Active\' AND l.hidden=0 AND m.active=1 AND m.restricted=0 AND l.owner NOT IN (SELECT owner FROM removed_shops)').all();
   const links=ids.results.map(r=>'<url><loc>'+origin+'/product/'+(r.id+100)+'/</loc></url>').join('');
   return new Response('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+origin+'/</loc></url>'+links+'</urlset>',{headers:{'content-type':'application/xml'}});
  }
  if(Object.hasOwn(assets,path)){
   const [type,encoded]=assets[path];
   return new Response(Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),{headers:{'Content-Type':type,'Cache-Control':/\.(css|js)$/.test(path)?'no-cache, must-revalidate':'public,max-age=300'}});
  }
  if(path==='/')return homepage(origin,db);
 }else{
  if(request.method!=='POST')return error('Invalid request.',405);
  if(request.headers.get('origin')!==origin||request.headers.get('x-campus-request')!=='1')return error('Reload the page and try again.',403);
  if(Number(request.headers.get('Content-Length'))>2500000)return error('Request too large.',413);
  if(path.startsWith('/account/')&&Number(request.headers.get('Content-Length'))>20000)return error('Invalid form.',413);
  if(path==='/account/register/'||path==='/account/login/')return account(request,db,path.split('/')[2]);
 }
 const ticket=request.headers.get('x-cc-session')||'';
 const token=/^[a-f0-9]{64}$/.test(ticket)?await digest(ticket):'';
 const m=token?await db.prepare('SELECT m.id,m.name,m.email,m.whatsapp,m.admin,m.university,m.verified,m.restricted FROM members m JOIN sessions s ON s.owner=m.id WHERE s.digest=? AND s.expires>? AND m.active=1 AND m.temporary_until=0').bind(token,Date.now()).first():null;
 if(get&&path==='/api/state/')return response(await marketState(db,m));
 if(!get&&path==='/account/logout/'){
  await db.prepare('DELETE FROM sessions WHERE digest=?').bind(token).run();
  return ok();
 }
 const user=m?.id||'';
 const match=path.match(/^\/items\/(\d+)\/(save|edit|delete|sold|photo|buy|hide|show)\/$/);
 const key=match?Number(match[1]):0, id=key-100, action=match?.[2];
 if(get){
  const avatar=path.match(/^\/avatar\/([a-z0-9-]+)\/$/);
  if(action==='photo'||avatar){
   const col=({1:'extra1',2:'extra2'})[Number(new URL(request.url).searchParams.get('n'))]||'photo';
   const row=avatar?await db.prepare("SELECT avatar AS photo FROM shops h JOIN members m ON m.id=h.owner WHERE h.id=? AND m.active=1 AND m.restricted=0 AND h.owner NOT IN (SELECT owner FROM removed_shops)").bind(avatar[1]).first():
    await db.prepare(`SELECT l.${col} AS photo FROM listings l JOIN members s ON l.owner=s.id WHERE l.id=? AND (?=1 OR l.owner=? OR (l.owner NOT IN (SELECT owner FROM removed_shops) AND l.sold=0 AND l.moderation='Active' AND l.hidden=0 AND s.active=1 AND s.restricted=0))`).bind(id,m?.admin||0,user).first();
   if(row?.photo)return new Response(new Uint8Array(row.photo),{headers:{'content-type':'image/jpeg','X-Content-Type-Options':'nosniff','cache-control':'private,no-store'}});
  }
  return error('Page not found.',404);
 }
 if(path==='/recover/'){
  if(!await allowed(db,'recover:'+(request.headers.get('cf-connecting-ip')||user),8))return error('Try again later.',429);
  return recover(db,m,request);
 }
 if(!m)return error('Sign in again to continue.',403);
 if(!await allowed(db,'actions:'+user,150))return error('Try again later.',429);
 if(path==='/report/')return fileReport(db,m,request);
 const operation=path.match(/^\/manage\/(user|shop|order|listing|report)\/([a-z0-9-]+)\/([a-z]+)\/$/);
 if(operation)return manage(db,m,...operation.slice(1),request);
 if(path==="/checkout/")return checkout(request,db,m);
 if(path==='/account/password/'){
  if(!await allowed(db,'change:'+m.id,6))return error('Try again in ten minutes.',429);
  const data=await request.formData();
  const old=String(data.get('old_password')||'');
  const member=await db.prepare('SELECT id,email,salt,password_hash FROM members WHERE id=? AND active=1 AND temporary_until=0').bind(m.id).first();
  if(!member||!old||old.length>128||await hashPassword(old,member.salt)!==member.password_hash)return error('Current password is incorrect.',403);
  return changePassword(db,member,data,old);
 }
 if(path==='/account/profile/'){
  const form=await request.formData();
  const number=normalizePhone(form.get('whatsapp'));
  if(!number)return error(phoneError);
  const campus=String(form.get('university')||m.university).trim();
  if(campus.length>80)return error('Check university.');
  await db.batch([
    db.prepare('UPDATE members SET whatsapp=?,university=?,verified=CASE WHEN university=? THEN verified ELSE 0 END WHERE id=? AND active=1').bind(number,campus,campus,user),
    logChange(db,user,'user',user,'profile','Profile updated'),
    db.prepare('UPDATE listings SET whatsapp=? WHERE owner=?').bind(number,user)
  ]);
  return ok();
 }
 if(!m.whatsapp && (path==='/shop/'||path==='/items/new/'||action==='buy'||action==='edit'))return error(phoneError);
 const moderation=path.match(/^\/shops\/([a-z0-9-]+)\/(remove|restore)\/$/);
 if(moderation)return manage(db,m,'shop',moderation[1],moderation[2],request);
 if(path==='/shop/')return saveShop(db,user,request);
 if(path==='/account/claim/'){
  if(!await allowed(db,'claim:'+user,5))return error('Try again in ten minutes.',429);
  const form=await request.formData();
  if(await digest(String(form.get('key')||'').trim())!==ownerHash)return error('Invalid owner key.',403);
  const [res]=await db.batch([db.prepare('UPDATE OR IGNORE members SET admin=1 WHERE id=? AND active=1 AND NOT EXISTS (SELECT 1 FROM members WHERE admin=1)').bind(user),logChange(db,user,'user',user,'claim','Initial owner activation')]);
  return res.meta.changes?ok():error('Admin already activated.',409);
 }
 const deal=path.match(/^\/deals\/(\d+)\/(complete|cancel|accept|receive)\/$/);
 if(deal){
  const order=Number(deal[1]),op=deal[2],stamp=now();
  const update=(fields,where,...args)=>db.prepare(`UPDATE deals SET ${fields},actor=?,reason=? WHERE id=? AND ${where}`).bind(stamp,user,'Participant '+op,order,...args);
  const operations={
    accept:()=>update("accepted=1,acceptedAt=?","seller=? AND status='Pending' AND accepted=0",user),
    cancel:()=>update("status='Cancelled',closedAt=?","status='Pending' AND (buyer=? OR seller=?)",user,user),
    receive:()=>update("received=?","buyer=? AND status='Completed' AND received IS NULL",user),
    complete:()=>update("status='Completed',closedAt=?","seller=? AND accepted=1 AND status='Pending' AND listing IN (SELECT id FROM listings WHERE sold=0 AND owner=? AND moderation='Active') AND buyer IN (SELECT id FROM members WHERE active=1)",user,user)
  };
  const batch=[operations[op]()];
  if(op==='complete')batch.push(db.prepare("UPDATE listings SET sold=1 WHERE changes()>0 AND id=(SELECT listing FROM deals WHERE id=? AND seller=? AND status='Completed')").bind(order,user));
  const [r]=await db.batch(batch);
  return r.meta.changes?ok():error('This order action is unavailable. Check the current status.',403);
 }
 if(path==='/items/new/'){
  if(!await db.prepare('SELECT 1 WHERE ? NOT IN (SELECT owner FROM removed_shops) AND (EXISTS(SELECT 1 FROM shops WHERE owner=?) OR EXISTS(SELECT 1 FROM listings WHERE owner=?))').bind(user,user,user).first())return error('Open a shop first.',403);
  if(!await db.prepare("SELECT 1 FROM shops WHERE owner=? AND campus<>''").bind(user).first())return error('Save your university under Edit shop before posting.');
  return writeListing(request,db,user,0,m.whatsapp);
 }
 if(!match||!Number.isSafeInteger(key))return error('Invalid listing.',404);
 if(action==='buy'){
  const expected=String((await request.formData()).get('price')||'');
  const result=await db.prepare(`INSERT OR IGNORE INTO deals(listing,buyer,seller,title,price,created,pickup)
   SELECT l.id,?,l.owner,l.title,l.price,?,l.pickup FROM listings l JOIN members s ON s.id=l.owner
   WHERE l.id=? AND l.sold=0 AND l.owner NOT IN (SELECT owner FROM removed_shops) AND l.owner<>? AND s.active=1 AND s.restricted=0 AND l.moderation='Active' AND l.hidden=0 AND l.price=? AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1)`).bind(user,now(),id,user,expected,user).run();
  return result.meta.changes?ok():error('Price changed or item unavailable. Refresh the listing.',409);
 }
 const row=id>0?await db.prepare(`SELECT l.owner,l.sold,s.active,l.hidden FROM listings l JOIN members s ON s.id=l.owner WHERE l.id=? AND s.restricted=0 AND l.moderation='Active' AND l.owner NOT IN (SELECT owner FROM removed_shops)`).bind(id).first():null;
 const demoItem=action==='save'&&sample.items.find(it=>it.id===key);
 if(demoItem&&await db.prepare('SELECT 1 FROM removed_shops WHERE owner=?').bind(sampleGroup(demoItem)).first())return error('Shop unavailable.',409);
 if(action==='save' && (demoItem||row&&row.active&&!row.sold&&!row.hidden)){
  const removed=await db.prepare('DELETE FROM favorites WHERE owner=? AND item=?').bind(user,key).run();
  if(!removed.meta.changes)await db.prepare('INSERT OR IGNORE INTO favorites(owner,item) VALUES (?,?)').bind(user,key).run();
  return ok();
 }
 if(row?.owner!==user)return error('Only the seller can change this listing.',403);
 if(action==='edit')return writeListing(request,db,user,id,m.whatsapp);
 const fields={delete:"moderation='Removed'",sold:'sold=1-sold',hide:'hidden=1',show:'hidden=0'};
 if(Object.hasOwn(fields,action)){
  const guard=action==='delete'?'':" AND NOT EXISTS (SELECT 1 FROM deals WHERE listing=listings.id AND status IN ('Pending','Completed'))";
  const batch=[db.prepare(`UPDATE listings SET ${fields[action]} WHERE id=? AND owner=? AND moderation='Active' AND owner NOT IN (SELECT owner FROM removed_shops) AND owner IN (SELECT id FROM members WHERE restricted=0 AND active=1)${guard}`).bind(id,user),
   logChange(db,user,'listing',key,action,'Seller changed listing')];
  if(action==='delete')batch.push(db.prepare("UPDATE deals SET status='Cancelled',closedAt=?,actor=?,reason='Seller removed listing' WHERE seller=? AND listing=? AND status='Pending' AND changes()>0").bind(now(),user,user,id));
  const [r]=await db.batch(batch);
  return r.meta.changes?ok():error('Cannot change this listing. Check its orders.',409);
 }
 return error('Unknown action.');
}
export default {async fetch(request,env){
 try{return await route(request,env)}catch(e){console.error(e.message);return error('Cannot complete the request. Please try again.',503)}
}};

async function checkout(request,db,m){
 if(!m.whatsapp)return error(phoneError,403);
 const form=await request.formData();
 const demo=form.get('mode')==='practice';
 let rows;
 try{rows=JSON.parse(form.get('lines'))}catch{return error('Invalid cart.')}
 if(!Array.isArray(rows)||!rows.length||rows.length>50||
    rows.some(r=>!Number.isSafeInteger(r?.id)||r.id<1||typeof r.price!=='string'||
      !Number.isInteger(r.qty)||r.qty<1||r.qty>(demo?20:1))||
    new Set(rows.map(r=>r.id)).size!==rows.length)return error('Invalid cart.');
 const receipt=crypto.randomUUID().replaceAll('-','');
 const conflict=()=>error('Availability or price changed. Review your cart and retry.',409);
 if(demo){
   const lines=[];
   const hidden=new Set((await db.prepare("SELECT owner FROM removed_shops WHERE owner LIKE 'sample-%'").all()).results.map(r=>r.owner));
   for(const r of rows){
     const item=sample.items.find(i=>i.id===r.id);
     if(!item||hidden.has(sampleGroup(item))||item.price!==r.price)return conflict();
     lines.push({title:item.title,price:item.price,pickup:item.pickup,qty:r.qty});
   }
   await db.prepare('INSERT INTO practice_receipts(code,owner,created,lines) VALUES (?,?,?,?)')
     .bind(receipt,m.id,now(),JSON.stringify(lines)).run();
 }else{
   // A single write reserves all distinct listings, or none if any went stale.
   const result=await db.prepare(`INSERT INTO deals(listing,buyer,seller,title,price,created,pickup,receipt)
    WITH eligible AS (
      SELECT l.id,l.owner,l.title,l.price,l.pickup FROM json_each(?) j JOIN listings l ON l.id=json_extract(j.value,'$.id')-100
      JOIN members s ON s.id=l.owner WHERE s.active=1 AND s.restricted=0 AND l.moderation='Active' AND l.hidden=0 AND l.sold=0 AND l.owner NOT IN (SELECT owner FROM removed_shops) AND l.owner<>?
      AND l.price=json_extract(j.value,'$.price') AND EXISTS(SELECT 1 FROM members WHERE id=? AND active=1)
      AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.listing=l.id AND d.status IN ('Pending','Completed'))
    )
    SELECT id,?,owner,title,price,?,pickup,? FROM eligible WHERE (SELECT count(*) FROM eligible)=?`)
    .bind(JSON.stringify(rows),m.id,m.id,m.id,now(),receipt,rows.length).run();
   if(!result.meta.changes)return conflict();
 }
 return response({receipt});
}
