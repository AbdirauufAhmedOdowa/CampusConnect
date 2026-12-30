const $ = selector => document.querySelector(selector);
let state = JSON.parse($('#initial').textContent);
const dialog = $('dialog');
const panel = $('#panel');
const pages={browse:'Latest listings',saved:'Favourites'};
let page = 'browse', category = 'All items', timer;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const price = item => '$' + Number(item.price).toFixed(2).replace(/\.00$/, '');
const itemById = id => state.items.find(item => item.id === Number(id));

// All visual effects are optional. Business actions never wait for a transition.
const motionPreference=window.matchMedia?.('(prefers-reduced-motion: no-preference)');
const motionOK=()=>motionPreference?.matches && typeof Element.prototype.animate==='function'
    && !document.documentElement.classList.contains('still');
const easeOut='cubic-bezier(.2,.8,.22,1)';
const effects=new Set();
function play(node, frames, duration=300, delay=0, easing=easeOut){
    if(!node||!motionOK())return;
    const effect=node.animate(frames,{duration,delay,easing,fill:'backwards'});
    effects.add(effect);
    effect.onfinish=effect.oncancel=()=>effects.delete(effect);
    return effect;
}
motionPreference?.addEventListener?.('change',()=>{
    if(!motionOK()) for(const effect of effects)effect.cancel();
});
function lift(node,delay=0){
    play(node,[{opacity:0,translate:'0 16px'},{opacity:1,translate:'0 0'}],390,delay);
}
function pulse(node){
    play(node,[{scale:'.88'},{scale:'1.22',offset:.38},{scale:'1'}],320);
}
function showCards(nodes){
    nodes.forEach((el,i)=>play(el,[
        {opacity:0,transform:'perspective(850px) translateY(54px) rotateX(-14deg) scale(.93)'},
        {opacity:1,transform:'perspective(850px) translateY(0) rotateX(0) scale(1)'}
    ],630,Math.min(i,5)*78));
}
// Reveal the next row once as it enters view. Leave all cards visible without JS.
const reveals=typeof IntersectionObserver==='function' ? new IntersectionObserver(entries=>{
    const incoming=entries.filter(e=>e.isIntersecting&&e.target.isConnected);
    incoming.forEach(e=>reveals.unobserve(e.target));
    showCards(incoming.map(e=>e.target));
},{rootMargin:'0px 0px 12px 0px'}):null;
function revealGrid(){
    reveals?.disconnect();
    if(!motionOK())return;
    const cards=document.querySelectorAll('#grid article');
    if(!reveals)return showCards(Array.from(cards).slice(0,6));
    cards.forEach(el=>reveals.observe(el));
}
function positions(selector){
    const before=new Map();
    if(motionOK())document.querySelectorAll(selector).forEach(el=>{
        const r=el.getBoundingClientRect();
        if(r.bottom>0&&r.top<innerHeight)before.set(el.dataset.key,r);
    });
    return before;
}
function rearrange(selector,before){
    if(!motionOK())return;
    const rows=Array.from(document.querySelectorAll(selector),el=>[el,el.getBoundingClientRect()]);
    const added=[];
    for(const [el,r] of rows){
        if(r.bottom<0||r.top>=innerHeight)continue;
        const old=before.get(el.dataset.key);
        if(!old){added.push(el);continue}
        const x=old.left-r.left,y=old.top-r.top;
        if(Math.abs(x)+Math.abs(y)<2)continue;
        if(Math.hypot(x,y)>460){added.push(el);continue}
        play(el,[{translate:`${x}px ${y}px`,opacity:.58},{translate:'0 0',opacity:1}],330);
    }
    showCards(added);
}
function savedFeedback(item){
    if(page==='saved'&&!item.saved){render('reorder');return}
    counters();
    const heart=$('#grid [data-save="'+item.id+'"]');
    if(!heart)return;
    heart.classList.toggle('chosen',!!item.saved);
    heart.setAttribute('aria-pressed',String(!!item.saved));
    heart.setAttribute('aria-label',(item.saved?'Unsave ':'Save ')+item.title);
    if(!item.saved)return;
    burst(heart);
    pulse($('#favCount'));
    play(heart.querySelector('svg'),[
        {scale:'.68'},{scale:'1.38',rotate:'-12deg'},{scale:'.95',rotate:'6deg'},{scale:'1',rotate:'0deg'}
    ],430);
}
function cartFeedback(id,origin,source){
    const badge=$('#cartCount');
    pulse(badge);
    burst($('#grid [data-add="'+id+'"]'));
    pulse($('#grid [data-add="'+id+'"] svg'));
    if(!motionOK()||!source?.currentSrc)return;
    const target=badge.getBoundingClientRect();
    if(target.top<0||target.bottom>innerHeight||!target.width||!origin.width)return;
    const x=target.left+target.width/2-origin.left-origin.width/2;
    const y=target.top+target.height/2-origin.top-origin.height/2;
    const dot=document.createElement('img');
    dot.className='cart-flight';
    dot.alt='';
    dot.src=source.currentSrc;
    dot.setAttribute('aria-hidden','true');
    dot.style.left=(origin.left+origin.width/2-23)+'px';
    dot.style.top=(origin.top+origin.height/2-23)+'px';
    document.body.appendChild(dot);
    const effect=play(dot,[
        {transform:'translate(0,0) scale(.55)',opacity:0},
        {transform:`translate(${x*.1}px,${y*.32-22}px) scale(1)`,opacity:1,offset:.26},
        {transform:`translate(${x}px,${y}px) scale(.25)`,opacity:.5}
    ],510,0,'cubic-bezier(.35,.1,.38,1)');
    if(!effect)return dot.remove();
    effect.finished.then(()=>{dot.remove();pulse(badge)},()=>dot.remove());
}

function notify(message) {
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    play($('#toast'),[{opacity:0,translate:'0 12px'},{opacity:1,translate:'0 0'}],240);
    clearTimeout(timer);
    timer = setTimeout(() => $('#toast').hidden = true, 2800);
}
function openPanel(html) {
    panel.innerHTML = html + '<div role="alert" class="error"></div>';
    if (!dialog.open) dialog.showModal();
    else play(panel,[{opacity:.45,translate:'0 8px'},{opacity:1,translate:'0 0'}],220);
    dialog.scrollTop = 0;
    panel.querySelector('input')?.focus();
}
$('#close').onclick = () => dialog.close();
dialog.onclick = event => {
    if (event.target === dialog) dialog.close();
};

async function post(url, data = new FormData()) {
    for(const key of ['image','extra1','extra2','avatar'])if(state.hosted&&data.get(key)?.size){
        const file=data.get(key);
        if(file.size>5242880) throw Error('Choose an image under 5 MB.');
        const bitmap=await createImageBitmap(file);
        const ratio=Math.min(1,960/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');
        canvas.width=Math.max(1,Math.round(bitmap.width*ratio));
        canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        bitmap.close();
        const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.78));
        if(!jpeg || jpeg.size>800000) throw Error('Choose a smaller photo.');
        data.set(key,jpeg,'upload.jpg');
    }
    const token = document.cookie.split('; ').find(c => c.startsWith('csrftoken='))?.split('=')[1];
    const response = await fetch(url, {
        method:'POST', body:data, headers:{'X-CSRFToken':token || '',...sessionHeaders()}
    });
    if (!response.headers.get('Content-Type')?.includes('application/json'))
        throw new Error('Refresh the page and try again.');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (result.ticket) sessionStorage.setItem('cc_session',result.ticket);
    return result;
}

const myShop=()=>state.shops.find(s=>s.mine&&!s.removed);
const hasRole=role=>state.roles?.includes(role)===true;
const homeForRole=()=>hasRole('owner')?'admin':hasRole('seller')?'seller':'orders';
const samples=[
    {id:'sample-tech',name:'Campus Tech',description:'Laptops, tablets and audio.',categories:['Electronics']},
    {id:'sample-books',name:'Study Corner',description:'Textbooks and classroom supplies.',categories:['Textbooks','Supplies','Dorm']},
    {id:'sample-daily',name:'Everyday Finds',description:'Bags, shoes and accessories.',categories:['Fashion','Other']}
];
const lookup=id=>state.shops.find(s=>s.id===id&&s.active)||
    samples.find(s=>s.id===id&&state.items.some(i=>i.shopId===id));
function prepareSamples(items=state.items){
    for(const item of items.filter(i=>i.sample)){
        const store=samples.find(s=>s.categories.includes(item.category));
        if(store){item.shopId=store.id; item.seller=store.name+' · Sample shop'}
    }
}

let viewed=null,section='',selectedMember='',sortBy='value';
function phoneField(value=''){
    return `<label>WhatsApp number<input class="form-control" type="tel" name="whatsapp" autocomplete="tel" inputmode="tel" required maxlength="32" placeholder="+252 61 XXX XXXX" value="${esc(value)}"></label>
    <small>Include your country code. Somali numbers can start with 0. The marketplace owner and sellers you order from can see your number. If you enable shop chat, signed-in customers can also see it.</small>`;
}
function editPhone(resume){
    openPanel(`<h2 id="dialogtitle">${state.whatsapp?'Update':'Add'} WhatsApp number</h2>
        <form>${phoneField(state.whatsapp)}<label>University<input class="form-control" name="university" maxlength="80" value="${esc(state.university)}"></label><small>Show current student ID in person to the owner for verification.</small><button class="primary">Save profile</button></form>`);
    $('#panel form').onsubmit=async e=>{
        e.preventDefault();
        const button=e.target.querySelector('button');
        button.disabled=true;
        try{
            await post('/account/profile/',new FormData(e.target));
            await refresh();
            go(page);
            if(resume)resume();
            notify('WhatsApp number saved');
        }catch(error){report(error);button.disabled=false}
    };
}
function whatsapp(number,message,label='WhatsApp'){
    const digits=String(number||'').replace(/\D/g,'');
    if(!/^[1-9][0-9]{7,14}$/.test(digits))return '';
    return `<a class="whatsapp" href="https://wa.me/${digits}?text=${esc(encodeURIComponent(message))}" target="_blank" rel="noopener noreferrer">${icons['message-circle']}${esc(label)}</a>`;
}
function publicLink(fragment=''){
    if(fragment.startsWith('product/'))return location.origin+'/'+fragment+'/';
    return location.origin+'/'+(fragment?'#'+fragment:'');
}
async function copyLink(fragment=''){
    const url=publicLink(fragment);
    try{
        await navigator.clipboard.writeText(url);
        if(dialog.open){
            const b=$('#panel [data-copy]');
            if(b)b.textContent='Link copied';
        }else notify('Link copied');
    }catch{
        openPanel(`<h2 id="dialogtitle">Share link</h2><input class="form-control" aria-label="Share link" readonly value="${esc(url)}">`);
        $('#panel input').select();
    }
}
function shareButton(fragment,label){
    return `<button class="soft" data-copy="${esc(fragment)}">${esc(label)}</button>`;
}
document.addEventListener('click',event=>{
    const b=event.target.closest('[data-copy]');
    if(b)copyLink(b.dataset.copy);
});
function orderChat(r){
    if(!r.whatsapp||r.status==='Cancelled')return '';
    const text=`Hi ${r.buying?r.seller:r.buyer}, I'm contacting you about CampusConnect order #${r.id} for ${r.title} (${price(r)}).`;
    return whatsapp(r.whatsapp,text+(r.pickup?' Pickup: '+r.pickup+'.':''),r.buying?'Chat with seller':'Chat with buyer');
}
function showProduct(id){
    const item=itemById(id);
    if(!item||!item.visible)return notify('This listing is no longer available.');
    detail(item);
}


function header(){
    prepareSamples();
    counters();
    const signed=!!state.user;
    $('#joinTab').hidden=signed;
    $('#account').innerHTML=icons['user-round']+(signed?'Account':'Sign in');
    $('[data-page="admin"]').hidden=!state.admin;
    $('nav [data-page="orders"]').hidden=!signed;
    const incoming=state.deals.filter(d=>d.selling&&d.status==='Pending'&&!d.accepted).length;
    $('#sell span').textContent=state.shopRemoved?'Shop status':myShop()?'Shop dashboard'+(incoming?' ('+incoming+')':''):'Open a shop';
    $('#sell').setAttribute('aria-label',$('#sell span').textContent);
    $('#startSelling span').textContent=state.shopRemoved?'Shop status':myShop()?'Manage shop':'Open a shop';
    $('#sell').title=state.shopRemoved?'Your shop is offline':myShop()?'Manage your own shop':'Open a shop';
    if(!signed){
        const ids=JSON.parse(localStorage.getItem('cc_saved')||'[]');
        state.items.forEach(i=>i.saved=ids.includes(i.id));
    }
}
let replaying=false;
function pageURL(){return page==='browse'?'/':'/#'+(page==='admin'?'owner':page)}
function titleForPage(){
 const title=viewed?.name||({browse:'Student Marketplace in Mogadishu',shops:'Campus shops',orders:'My orders',seller:'Shop dashboard',saved:'Favourites',cart:'Cart',admin:'Owner dashboard'})[page];
 document.title=title+' | CampusConnect';
}
function go(next){
    if(dialog.open)dialog.close();
    header();
    if(next==='mine')next='seller';
    if(next==='owner'){section='Overview';selectedMember='';Object.assign(office,{tab:'Overview',filter:{},offset:0,drill:null})}
    const manageShops=next==='owner/shops';
    if(manageShops&&!state.user)return auth('login',()=>go('owner/shops'));
    if(manageShops||next==='owner')next='admin';
    if(next==='dashboard'&&state.user)next=homeForRole();
    if(!state.user && ['seller','admin','orders','dashboard'].includes(next)){
        return auth('login',()=>go(next));
    }
    if(next==='admin'&&!hasRole('owner')){notify('Marketplace owner access required.');next=homeForRole()}
    if(next==='seller'&&state.shopRemoved){go('orders');return sell()}
    if(next==='seller'&&!myShop())return sell();
    if(!['seller','orders','admin','shops','cart','saved','browse'].includes(next)&&!next.startsWith('shop/'))next='browse';
    viewed=next.startsWith('shop/')?lookup(next.slice(5)):null;
    if(!viewed&&next.startsWith('shop/'))next='shops';
    if(page!==next){section='';selectedMember='';reveals?.disconnect()}
    if(manageShops&&next==='admin'){section='Shops';showRemoved=false;selectedMember=''}
    page=next;
    document.body.classList.toggle('owning',next==='admin');
    $('#office').hidden=next!=='admin';
    if(next!=='admin')$('#office').replaceChildren();
    if(next==='admin'&&manageShops)Object.assign(office,{tab:'Shops',filter:{},offset:0,drill:null});
    titleForPage();
    const isDash=['admin','seller','orders'].includes(next);
    $('#dash').hidden=!isDash;
    $('#directory').hidden=next!=='shops';
    $('#cart').hidden=next!=='cart';
    $('#shop').hidden=isDash||next==='shops'||next==='cart';
    $('#hero').hidden=page!=='browse';
    $('.after-market').hidden=page!=='browse';
    $('#profile').hidden=!viewed;
    $('#categories').hidden=page!=='browse';
    $('#query').value='';
    $('#sort').value='new';
    category='All items';
    document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===(viewed?'shops':page)));
    if(!replaying&&location.pathname+location.hash!==pageURL())history.pushState(null,'',pageURL());
    $('#facets').hidden=page!=='browse';
    facetBar();
    if(next==='cart')return renderCart();
    if(isDash){dashboard();if(manageShops&&page==='admin')history.replaceState(null,'','/#owner/shops');return}
    if(page==='shops')return directory();
    if(viewed){
        $('#profile').innerHTML=`<button class="textlink" id="allShops">All shops</button>
            <h1>${esc(viewed.name)}</h1>${viewed.categories?'<small>Sample shop</small>':''}<p>${esc(viewed.description)}</p>
            <p>${esc(viewed.campus)} ${viewed.verified?'· Verified student':''}</p>
            <div class="buttons">${!viewed.mine&&!viewed.categories?reportButton('shop',viewed.id):''}${shareButton('shop/'+viewed.id,'Copy shop link')}
            ${state.admin?'<button class="remove-shop" id="removeViewed">Remove shop</button>':''}
            ${viewed.mine||viewed.categories?'':state.user?(!viewed.whatsapp?'<small>Contact the seller from a listing.</small>':whatsapp(viewed.whatsapp,'Hi '+viewed.name+', I found your shop on CampusConnect.','Chat on WhatsApp')):'<button id="shopChat" class="whatsapp">Chat on WhatsApp</button>'}</div>`;
        if($('#shopChat'))$('#shopChat').onclick=()=>auth('login',()=>go(page));
        $('#allShops').onclick=()=>go('shops');
        if($('#removeViewed'))$('#removeViewed').onclick=()=>confirmModeration('Shops',viewed.id,'remove');
    }
    render('enter');
}
function directory(){
    const shops=state.shops.filter(s=>s.active).concat(samples.filter(s=>state.items.some(i=>i.shopId===s.id)));
    $('#directory').innerHTML=`<div class="topline"><h1>Campus shops</h1><div class="tools">${state.admin?'<button class="remove-shop" id="manageDirectory">Remove shop</button>':''}<button class="primary" id="openStore">${state.shopRemoved?'Shop status':myShop()?'My shop':'Open a shop'}</button></div></div>
      <input id="findShop" class="form-control" placeholder="Search shops" type="search" aria-label="Search shops"><div class="shopcards"></div>`;
    $('#openStore').onclick=sell;
    if($('#manageDirectory'))$('#manageDirectory').onclick=()=>{go('owner/shops');$('#oTable')?.scrollIntoView?.({block:'start'})};
    function draw(){
        const q=$('#findShop').value.toLowerCase().trim();
        $('.shopcards').innerHTML=shops.filter(s=>(s.name+' '+s.description).toLowerCase().includes(q)).map(s=>{
            const entries=state.items.filter(i=>i.visible&&i.shopId===s.id);
            return `<a href="#shop/${s.id}" class="storecard" data-store="${s.id}"><span class="avatar">${s.avatar?'<img alt="" src="'+esc(s.avatar)+'">':icons.store}</span>
              <strong>${esc(s.name)}</strong><small>${esc(s.campus)} ${s.verified?"✓ Verified":""} ${s.categories?'Sample shop · ':''}${entries.length} listing${entries.length===1?'':'s'}</small>
              <p>${esc(s.description)}</p><div class="strip">${entries.slice(0,3).map(i=>`<img ${picture(i)} alt="${esc(i.title)}">`).join('')}</div></a>`;
        }).join('')||`<div class="empty">${q?'No matching shops.':'Be the first to open a shop on campus.'}</div>`;
        document.querySelectorAll('#directory [data-store]').forEach(b=>b.onclick=e=>{e.preventDefault();go('shop/'+b.dataset.store)});
        loadPhotos();
    }
    $('#findShop').oninput=draw;
    draw();
    showCards(Array.from(document.querySelectorAll('.storecard')).slice(0,6));
}
async function navigate(target){
    document.body.classList.add('busy');
    try{await refresh();go(target);window.scrollTo(0,0)}catch(e){report(e)}finally{document.body.classList.remove('busy')}
}
function sell(){
    if(state.shopRemoved){
        openPanel('<h2 id="dialogtitle">Shop removed</h2><p>The marketplace owner took your shop offline. Your purchases and receipts are still available. Only the owner can restore the shop.</p><button id="showOrders">My orders</button>');
        $('#showOrders').onclick=()=>navigate('orders');
        return;
    }
    if(!state.user)return auth('register',sell);
    if(myShop()){section='Orders';return navigate('seller')}
    if(!state.whatsapp)return editPhone(editShop);
    editShop();
}
function editShop(){
    if(state.shopRemoved)return sell();
    if(!state.whatsapp)return editPhone(editShop);
    const s=myShop();
    openPanel(`<h2 id="dialogtitle">${s?'Edit shop':'Open a shop'}</h2>
      <p>Students will see your shop name and description on the marketplace.</p>
      <form><label>Shop name<input class="form-control" name="name" placeholder="e.g. Hodan Books" required minlength="2" maxlength="60" value="${esc(s?.name)}"></label>
      <label>Description<textarea class="form-control" name="description" rows="3" maxlength="240" placeholder="What do you sell?">${esc(s?.description)}</textarea></label>
      <label>University<input name="campus" required class="form-control" minlength="2" maxlength="80" value="${esc(s?.campus||state.university)}"></label>
      <label>Shop photo<input name="avatar" class="form-control" type="file" accept="image/jpeg,image/webp,image/png"></label>
      <label><input name="chat" type="checkbox" value="yes" ${s?.publicChat?'checked':''}> Allow signed-in shoppers to contact me before ordering</label>
      <button class="primary">${s?'Save changes':'Create shop'}</button></form>`);
    bindForm('/shop/','seller');
}

function age(iso) {
    const hours = Math.max(0,Math.floor((Date.now()-Date.parse(iso))/3600000));
    return hours >= 24 ? Math.floor(hours/24)+'d ago' : hours ? hours+'h ago' : 'Just now';
}
// Hosted photos also require the current session, including when cookies are blocked.
const photoUrls = new Map();
function picture(item,n=0) {
    if (!state.hosted || item.visible || item.sample) return 'src="'+esc(item.image+(n?'?n='+n:''))+'"';
    return 'data-photo="'+item.id+'" data-index="'+n+'"';
}
async function loadPhotos() {
    for (const img of document.querySelectorAll('img[data-photo]')) {
        const id=img.dataset.photo;
        const item=itemById(id);
        if (!item || !img.isConnected) continue;
        try {
            const url=item.image+(+img.dataset.index?'?n='+img.dataset.index:'');
            if (!photoUrls.has(url)) {
                const res=await fetch(url,{headers:sessionHeaders()});
                if (!res.ok) continue;
                photoUrls.set(url,URL.createObjectURL(await res.blob()));
            }
            img.src=photoUrls.get(url);
            delete img.dataset.photo;
        } catch { /* Keep the descriptive alt text if the transfer fails. */ }
    }
}
function render(motion) {
    const before=motion==='reorder'?positions('#grid article'):null;
    reveals?.disconnect();
    counters();
    const q = $('#query').value.trim().toLowerCase();
    const filters=Object.fromEntries([...document.querySelectorAll('#facets [data-field]')].map(f=>[f.dataset.field,f.value]));
    let items = state.items.filter(item => {
        if(page==='browse'&&!matchesFacets(item,filters))return false;
        if (!item.visible || (viewed && viewed.id!==item.shopId)) return false;
        if (page === 'saved' && !item.saved) return false;
        if (category !== 'All items' && item.category !== category) return false;
        return [item.title,item.description,item.pickup,item.category,item.seller].join(' ').toLowerCase().includes(q);
    });
    const sort = $('#sort').value;
    if (sort === 'low') items.sort((a,b)=>a.price-b.price);
    if (sort === 'high') items.sort((a,b)=>b.price-a.price);
    if (sort === 'old') items.reverse();
    items.sort((a,b)=>Number(!!a.sample)-Number(!!b.sample));
    $('#title').textContent = q ? 'Search results' : category==='All items' ? (viewed?'Shop listings':pages[page]) : category;
    $('#count').textContent = items.length;
    document.querySelectorAll('[data-category]').forEach(b => {
        b.classList.toggle('active',b.dataset.category===category);
        b.setAttribute('aria-pressed',b.dataset.category===category);
    });
    $('#grid').innerHTML = items.map(item => `
        <article data-key="${item.id}">
            <div class="cover">
                <img loading="lazy" ${picture(item)} alt="${esc(item.title)}">
                <button class="save ${item.saved?'chosen':''}" data-save="${item.id}" aria-label="${item.saved?'Unsave':'Save'} ${esc(item.title)}" aria-pressed="${item.saved}">${icons.heart}</button>
                <span class="tag">${item.sold?'Sold':item.locked?'Reserved':esc(item.condition)}</span>
            </div>
            <div class="product-label"><span>${esc(item.category)}</span><span>${item.sample?'Sample':age(item.date)}</span></div>
            <div class="line"><a href="/product/${item.id}/" class="item" data-id="${item.id}">${esc(item.title)}</a></div>
            <div class="meta">${icons['map-pin']}<span>${esc(item.pickup)}</span></div>
            <span class="cc-label">${item.sample?'Practice only':esc(item.campus||'Campus unspecified')+(item.verified?' · ✓ Verified':'')+(item.locked?' · Reserved':' · Available')}</span>
            <div class="purchase"><span class="price">${price(item)}</span>${cartButton(item)}</div>
        </article>`).join('');
    loadPhotos();
    if(motion==='enter')revealGrid();
    else if(before)rearrange('#grid article',before);
    if (!items.length) {
        const message = {browse:'Try another keyword or category.',saved:'Tap the heart on a listing to save it here.',};
        $('#grid').innerHTML = `<div class="empty"><h2>${page==='browse'?'No matches':'Nothing here yet'}</h2><p>${viewed?'This shop has no active listings.':message[page]}</p>
            <button class="primary" id="reset">${page==='browse'?'Clear filters':'Browse listings'}</button></div>`;
        $('#reset').onclick = () => go('browse');
    }
}
dialog.addEventListener('close',()=>{
    if(!dialog.open)titleForPage();
    if(location.pathname.startsWith('/product/')&&!dialog.open){
        titleForPage();
        if(history.state?.productFrom===pageURL())history.back();
        else history.replaceState(null,'',pageURL());
    }
});
function detail(item) {
    if(item.visible&&!replaying&&location.pathname!=='/product/'+item.id+'/')history.pushState({productFrom:pageURL()},'','/product/'+item.id+'/');
    document.title=item.title+' | CampusConnect';
    let controls;
    if (item.mine) controls = `<div class="buttons">
        ${item.locked?'<button class="soft" id="orders">View orders</button>':'<button class="soft" id="edit">Edit</button><button class="soft" id="sold">'+(item.sold?'Relist':'Mark as sold')+'</button>'}
        ${!item.locked&&!item.sold?`<button class="soft" id="hideItem">${item.hidden?'Show listing':'Hide listing'}</button>`:''}
        <button class="soft" id="delete">Remove</button></div>`;
    else if (item.sample) controls = '<small>Sample item · Try a practice purchase without sending money.</small>';
    else controls = `${item.locked || item.sold?'<p>Unavailable for new orders</p>':'<button class="primary" id="buy">Request purchase</button>'}
        ${state.user?whatsapp(item.whatsapp,'Hi '+item.seller+', I would like to buy '+item.title+' for '+price(item)+'. Is it available? '+publicLink('product/'+item.id),'Chat on WhatsApp'):'<button class="whatsapp" id="startChat">'+icons['message-circle']+'Chat on WhatsApp</button>'}
        <small>Request a purchase to reserve the item. Chat alone does not place an order.</small>`;
    if(item.mine&&item.moderation&&item.moderation!=='Active')controls='<p>Moderated listing · contact support for review.</p>';
    openPanel(`<div class="product-view">
        <div class="product-image gallery" tabindex="0" aria-label="Product photos">${gallery(item)}</div>
        <div class="product-info"><div class="product-label">${esc(item.category)}${item.sample?' · Sample':''}</div>
        <h2 id="dialogtitle">${esc(item.title)}</h2>
        <div class="line"><span class="price">${price(item)}</span><span class="tag">${item.sold?'Sold':item.locked?'Reserved':esc(item.condition)}</span></div>
        <p class="cc-label">${esc(item.campus)} ${item.verified?'✓ Verified student':''} · ${esc(item.condition)} ${item.extra?' · Scroll photos →':''}</p>
        <p>${esc(item.description)}</p>
        ${!item.mine&&!item.sample?reportButton('listing',item.id,'Report listing'):''}
        <p class="meta">${icons['map-pin']} Pickup at ${esc(item.pickup)}</p>
        <p class="meta">${icons.store} ${item.shopId?' <button class="textlink" id="storeLink">'+esc(item.seller)+'</button>':esc(item.seller)}</p><div class="detailcart">${cartButton(item)}</div>${controls}
        ${item.visible?'<div class="buttons">'+shareButton('product/'+item.id,'Copy product link')+'</div>':''}</div></div>`);
    if($('#startChat'))$('#startChat').onclick=()=>auth('login',()=>showProduct(item.id));
    loadPhotos();
    if ($('#storeLink'))$('#storeLink').onclick=()=>go('shop/'+item.shopId);
    if ($('#buy')) $('#buy').onclick=()=>{
        function request(){
            if(!state.whatsapp)return editPhone(request);
            const current=itemById(item.id);
            if(!current||current.locked||current.sold||current.mine)return notify('This product is no longer available to buy.');
            confirmAction('Request purchase?',current.title+' · '+price(current)+'. The seller will see your name and WhatsApp number. Arrange payment and pickup with the seller. No money is charged here.','Confirm request','/items/'+item.id+'/buy/','orders',current.price);
        }
        if(!state.user)return auth('register',request);
        request();
    };
    if (!item.mine||!$('#delete')) return;
    if($('#hideItem'))$('#hideItem').onclick=()=>change(item,item.hidden?'show':'hide');
    if ($('#orders')) $('#orders').onclick=()=>{section='Orders';go('seller')};
    if ($('#edit')) $('#edit').onclick = () => editor(item);
    if ($('#sold')) $('#sold').onclick = () => change(item,'sold');
    $('#delete').onclick = () => {
        openPanel(`<h2 id="dialogtitle">Remove listing?</h2><p>This removes the listing from sale and cancels open orders for “${esc(item.title)}”.</p>
            <button class="danger" id="confirm">Remove listing</button><button class="switch" id="cancel">Cancel</button>`);
        $('#confirm').onclick = () => change(item,'delete');
        $('#cancel').onclick = () => detail(item);
    };
}
async function change(item,action) {
    try {
        if(action==='save'&&!state.user){
            item.saved=!item.saved;
            localStorage.setItem('cc_saved',JSON.stringify(state.items.filter(i=>i.saved).map(i=>i.id)));
            savedFeedback(item);
            return notify(item.saved?'Saved on this device':'Removed from saved');
        }
        await post('/items/'+item.id+'/'+action+'/');
        if (action==='save') {
            item.saved = !item.saved;
            savedFeedback(item);
            notify(item.saved?'Saved to your list':'Removed from saved');
        } else {
            await refresh();
            go('seller');
            section='Products';
            dashboard();
        }
    } catch(error) { report(error); }
}
function report(error) {
    if (dialog.open) $('#panel .error').textContent = error.message;
    else notify(error.message);
}
function bindForm(url, destination) {
    panel.querySelector('form').onsubmit = async event => {
        event.preventDefault();
        const submit = event.target.querySelector('.primary');
        submit.disabled = true;
        try {
            await post(url,new FormData(event.target));
            await refresh();
            go(destination);
            if(url.startsWith('/items/')){
                section='Products';
                dashboard();
            }
            notify(url==='/shop/'?'Shop saved':'Saved successfully');
        } catch(error) {
            report(error);
            submit.disabled = false;
        }
    };
}
function editor(item={}) {
    if(state.user&&!state.whatsapp)return editPhone(()=>editor(item));
    if(myShop()&&!myShop().campus)return editShop();
    if (!state.user) return auth('login',sell);
    const options = (values,selected) => values.map(x=>`<option ${selected===x?'selected':''}>${esc(x)}</option>`).join('');
    openPanel(`<h2 id="dialogtitle">${item.id?'Edit listing':'Sell an item'}</h2>
        <form>
        <label>Item title<input name="title" class="form-control" required maxlength="80" value="${esc(item.title)}"></label>
        <div class="row gx-3"><label class="col-6">Price (USD)<input type="number" name="price" class="form-control" min="0.01" max="999999.99" step="0.01" required value="${esc(item.price)}"></label>
        <label class="col-6">Condition<select class="form-select" name="condition">${options(state.conditions,item.condition)}</select></label></div>
        <label>Category<select class="form-select" name="category">${options(state.categories,item.category)}</select></label>
        <label>Pickup location<input class="form-control" name="pickup" placeholder="Public campus location" required minlength="5" maxlength="60" value="${esc(item.pickup)}"></label>
        <label>Description<textarea name="description" class="form-control" required minlength="16" maxlength="1000" rows="2">${esc(item.description)}</textarea></label>
        <small>Open orders share your number ${esc(state.whatsapp)}. Change your number under Account.</small>
        <label>Photo ${item.id?'(leave blank to keep)':'(up to 5 MB)'}<input class="form-control" type="file" name="image" accept="image/jpeg,image/png,image/webp" ${item.id?'':'required'}></label>
        <small>Use 1–3 clear photos, at least 160 px per side. Choosing a new first photo replaces the gallery.</small>
        <label>More photos<input class="form-control" type="file" name="extra1" accept="image/jpeg,image/png,image/webp"><input aria-label="Third photo" class="form-control" type="file" name="extra2" accept="image/jpeg,image/png,image/webp"></label>
        <button class="primary">${item.id?'Save changes':'Post listing'}</button></form>`);
    bindForm(item.id?'/items/'+item.id+'/edit/':'/items/new/','seller');
}
function sessionHeaders(){
    const ticket=state.hosted && sessionStorage.getItem('cc_session');
    return {'X-Campus-Request':'1',...(ticket?{'X-CC-Session':ticket}:{})};
}
let refreshSerial=0, readingDashboard=false, lastRead=new Date();
function syncLabel(){
    const label=$('#syncLabel');
    if(label)label.textContent='Auto · 30s  /  Updated '+lastRead.toLocaleTimeString([],{
        hour:'2-digit',minute:'2-digit',second:'2-digit'
    });
}
function useState(next){
    const wasSigned=!!state.user;
    if(wasSigned&&next.email===state.email){
      const old=new Map(state.deals.map(d=>[d.id,d]));
      const update=next.deals.find(d=>(d.buying||d.selling)&&(!old.has(d.id)||stage(d)!==stage(old.get(d.id))||d.received!==old.get(d.id).received));
      if(update)notify('#'+update.id+' · '+update.title+' · '+(update.received?'Receipt confirmed':stage(update)));
    }
    photoUrls.forEach(url=>URL.revokeObjectURL(url));photoUrls.clear();
    state=next;
    lastRead=new Date();
    if(!state.user){
        sessionStorage.removeItem('cc_session');
        if(wasSigned)location.replace('/');
    }
}
async function readState(){
    const res=await fetch('/api/state/',{cache:'no-store',headers:sessionHeaders()});
    const next=await res.json();
    if(!res.ok)throw Error(next.error||'Please try again.');
    return next;
}
async function refresh(){
    ++refreshSerial;
    useState(await readState());
}
function dashboardVisible(){
    return ['admin','orders','seller'].includes(page)&&state.user&&!dialog.open&&!document.hidden;
}
async function syncDashboard(manual=false){
    if(readingDashboard||(!manual&&!dashboardVisible()))return;
    readingDashboard=true;
    const startPage=page,serial=refreshSerial;
    try{
        const next=await readState();
        if(serial!==refreshSerial||page!==startPage||dialog.open||(!manual&&!dashboardVisible()))return;
        prepareSamples(next.items);
        const same=JSON.stringify(state)===JSON.stringify(next);
        if(!next.user||next.email!==state.email){
            location.replace('/');
            return;
        }
        if(!manual&&document.activeElement?.matches('input:focus,select:focus,textarea:focus')&&state.admin===next.admin)return;
        useState(next);
        if(same&&!manual){syncLabel();return}
        if((page==='admin'&&!state.admin)||(page==='seller'&&!myShop()))return go('orders');
        const filter=$('#filterUser')?.value, status=$('#stage')?.value, period=$('#period')?.value;
        header();
        dashboard();
        if($('#filterUser')){
            if($('#stage'))$('#stage').value=status||'';
            if($('#period'))$('#period').value=period||'';
            $('#filterUser').value=filter||'';
            $('#filterUser').dispatchEvent(new Event('input'));
        }
    }catch(e){
        if($('#syncLabel'))$('#syncLabel').textContent='Offline · retrying';
        if(manual)notify(e.message);
    }finally{readingDashboard=false}
}
function updatePassword(loginData=null,resume=null){
    const reset=!!loginData;
    openPanel(`<h2 id="dialogtitle">${reset?'Set a new password':'Change password'}</h2>
        <p>${reset?'Your temporary password worked. Create your private password to continue.':'Changing your password signs you out of other sessions.'}</p>
        <form id="passwordForm">
        ${reset?'':'<label>Current password<input class="form-control" type="password" name="old_password" autocomplete="current-password" maxlength="128" required></label>'}
        <label>New password<input class="form-control" type="password" name="new_password1" autocomplete="new-password" minlength="12" maxlength="128" required></label>
        <small>Use at least 12 characters with letters and numbers.</small>
        <label>Confirm new password<input class="form-control" type="password" name="new_password2" autocomplete="new-password" minlength="12" maxlength="128" required></label>
        <button class="primary">${reset?'Save and sign in':'Save password'}</button></form>`);
    $('#passwordForm').onsubmit=async e=>{
        e.preventDefault();
        const button=e.target.querySelector('button');
        const data=new FormData(e.target);
        if(data.get('new_password1')!==data.get('new_password2'))return report(Error('Passwords do not match.'));
        if(reset){
            data.set('email',loginData.get('email'));
            data.set('password',loginData.get('password'));
        }
        button.disabled=true;
        try{
            const result=await post(reset?'/account/login/':'/account/password/',data);
            if(reset&&!result.ticket)throw Error('Please sign in again.');
            loginData=null;
            await refresh();
            if(reset)await mergeGuest();
            dialog.close();
            go(reset&&state.admin?'admin':page);
            if(resume)resume();
            notify('Password updated');
        }catch(error){report(error);button.disabled=false}
    };
}

function auth(mode='login',resume){
    const signup=mode==='register';
    openPanel('<div id="entry"></div>');
    $('#entry').innerHTML=`
        <h2 id="dialogtitle">${signup?'Create your account':'Welcome back'}</h2>
        <p>${signup?'Join the CampusConnect student marketplace.':'Sign in to your CampusConnect account.'}</p>
        <form>
        ${signup?'<label>Full name<input class="form-control" name="name" autocomplete="name" minlength="2" maxlength="60" required placeholder="Your name"></label>':''}
        <label>Email address<input type="email" class="form-control" name="email" autocomplete="email" maxlength="150" required placeholder="you@example.com"></label>
        ${signup?phoneField():''}
        <label for="ccPassword">Password</label>
        <div class="pw"><input class="form-control" id="ccPassword" aria-label="Password" name="${signup?'password1':'password'}" autocomplete="${signup?'new':'current'}-password" type="password" required maxlength="128" placeholder="${signup?'At least 8 characters':'Enter your password'}" ${signup?'minlength="8"':''}>
        <button type="button" id="reveal">Show</button></div>
        ${signup?'<label>Confirm password<input type="password" class="form-control" name="password2" autocomplete="new-password" maxlength="128" required placeholder="Repeat your password"></label><small>Use a new password just for CampusConnect.</small>':''}
        <div class="error" role="alert"></div>
        <button class="primary">${signup?'Create account':'Sign in'}</button></form>
        <p class="under">${signup?'Already registered?':'New to CampusConnect?'} <button class="textlink" id="switch">${signup?'Sign in':'Sign up'}</button></p>`;
    if(!signup)$('#entry').insertAdjacentHTML('beforeend','<button data-recover class="textlink">Recover account</button>');
    $('#switch').onclick=()=>auth(signup?'login':'register',resume);
    $('#reveal').onclick=()=>{
        const p=$('.pw input');
        p.type=p.type==='password'?'text':'password';
        $('#reveal').textContent=p.type==='password'?'Show':'Hide';
    };
    $('#entry form').onsubmit=async event=>{
        event.preventDefault();
        const button=$('#entry .primary');
        button.disabled=true;
        $('#entry .error').textContent='';
        try {
            const data=new FormData(event.target);
            const result=await post('/account/'+mode+'/',data);
            if(result.mustChange)return updatePassword(data,resume);
            await refresh();
            if(!state.user)throw Error('Your session could not be started. Allow site storage and try again.');
            await mergeGuest();
            dialog.close();
            header();
            go(resume?page:homeForRole());
            if(resume)resume();
        }catch(e){if($('#entry .error'))$('#entry .error').textContent=e.message;else report(e)}
        finally{button.disabled=false}
    };
}
const when=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
function confirmAction(title, text, label, url, destination,expectedPrice){
    openPanel(`<h2 id="dialogtitle">${esc(title)}</h2><p>${esc(text)}</p>
        <button class="primary" id="proceed">${esc(label)}</button><button class="switch" id="cancel">Go back</button>`);
    $('#cancel').onclick=()=>dialog.close();
    $('#proceed').onclick=async event=>{
        const btn=event.currentTarget;btn.disabled=true;
        try {
            const form=new FormData();
            if(expectedPrice!==undefined)form.set('price',expectedPrice);
            await post(url,form);
            await refresh();
            dialog.close();
            if(destination==='orders'&&url.endsWith('/buy/')){
                sessionStorage.setItem('cc_tab_orders','My orders');
                section='My orders';
            }
            go(destination);
            if(url.endsWith('/buy/')){
                const order=state.deals.find(d=>d.buying&&d.status==='Pending'&&d.listing===Number(url.split('/')[2]));
                if(order){
                    openPanel(`<h2 id="dialogtitle">Request sent</h2><p>Order #${order.id} · ${esc(order.title)} · ${price(order)}</p>
                    <p>Your item is reserved. Arrange payment and pickup at ${esc(order.pickup)} with the seller. No payment has been taken.</p>
                    ${orderChat(order)}<button id="doneOrder" class="switch">View my orders</button>`);
                    adjust(order.listing,0);
                    $('#doneOrder').insertAdjacentHTML('beforebegin','<button class="primary" id="orderSlip">View receipt</button>');
                    $('#orderSlip').onclick=()=>showReceipt(order.receipt||'order-'+order.id);
                    $('#doneOrder').onclick=()=>dialog.close();
                    return;
                }
            }
            if(url.startsWith('/shops/'))notify(url.endsWith('/restore/')?'Shop restored':'Shop removed · View it under Removed');
            else notify('Updated successfully');
        }catch(e){report(e);btn.disabled=false}
    };
}
let shopOnly=false;
let showRemoved=false;
function shopWarning(s,sample){
    return sample?'The sample shop and its practice listings will be hidden.':
        'The shop and its listings will be hidden. Pending and accepted sales will be cancelled. The account, completed sales and receipts stay intact.';
}
const countLabel=(n,word)=>n+' '+word+(n===1?'':'s');
const stages=['Pending','Accepted','Completed','Cancelled','Expired'];
const stage=d=>d.status==='Pending'&&d.accepted?'Accepted':d.status;
function orderTools(rows,report){
    const options=['All statuses',...stages].map((s,i)=>
        `<option value="${i?s:''}">${s} (${i?rows.filter(d=>stage(d)===s).length:rows.length})</option>`);
    return `<select class="form-select" id="stage" aria-label="Order status">${options.join('')}</select>
        <select class="form-select" id="period" aria-label="Order date">
        <option value="">All dates</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option></select>
        ${report?'<button id="downloadOrders">Export CSV</button>':''}
        <small role="status" id="reportTotal"></small>`;
}
function downloadOrders(rows){
    // Quote every field and prevent user-supplied names from becoming spreadsheet formulas.
    const cell=value=>{
        const s=String(value??'').replace(/[\r\n\t]/g,' ');
        return '"'+(/^\s*[+\-=@]/.test(s)?"'":"")+s.replaceAll('"','""')+'"';
    };
    const table=[['Order','Placed (UTC)','Item','Buyer','Seller','Status','Amount (USD)'],
        ...rows.map(d=>[d.id,d.date,d.title,d.buyer,d.seller,stage(d),Number(d.price).toFixed(2)])];
    const csv=table.map(line=>line.map(cell).join(',')).join('\r\n');
    const a=document.createElement('a');
    a.href=URL.createObjectURL(new Blob(['\uFEFF',csv],{type:'text/csv;charset=utf-8'}));
    a.download='CampusConnect-'+(page==='admin'?'market':'shop')+'-orders.csv';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
// Group purchases by order date in Mogadishu, independently of the viewer's time zone.
let trendMetric='orders', trendPeriod='7';
function ownerTrend(orders){
    const root=$('#marketTrend');
    const day=86400000, offset=3*3600000;
    const today=new Date(Date.now()+offset);
    const monthly=trendPeriod==='months', count=monthly?6:Number(trendPeriod);
    const key=date=>date.toISOString().slice(0,monthly?7:10);
    const buckets=new Map();
    const label=new Intl.DateTimeFormat('en-GB',{timeZone:'UTC',month:'short',...(monthly?{year:'numeric'}:{day:'numeric'})});
    for(let i=count-1;i>=0;i--){
        const date=monthly?new Date(Date.UTC(today.getUTCFullYear(),today.getUTCMonth()-i,1)):new Date(today-i*day);
        buckets.set(key(date),{date,label:label.format(date),value:0});
    }
    const sales=trendMetric==='sales', accounts=trendMetric==='accounts';
    for(const row of accounts?state.members:orders){
        if(sales&&row.status!=='Completed')continue;
        const time=Date.parse(row.date);
        if(!Number.isFinite(time))continue;
        const bucket=buckets.get(key(new Date(time+offset)));
        if(bucket)bucket.value+=sales?Math.round(100*Number(row.price)):1;
    }
    const data=[...buckets.values()];
    const total=data.reduce((sum,d)=>sum+d.value,0);
    const peak=Math.max(...data.map(d=>d.value));
    const format=value=>sales?price({price:value/100}):String(value);
    const detail=d=>d.label+' · '+(sales?format(d.value)+' in completed sales':countLabel(d.value,accounts?'new account':'order'));
    root.innerHTML=`
        <div class="trend-head"><h2>Market activity</h2>
        <select id="trendRange" aria-label="Chart period" class="form-select">
        <option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="months">Last 6 months</option></select></div>
        <div class="metric-switch" role="group" aria-label="Chart metric">
        ${[['orders','Orders'],['sales','Sales'],['accounts','Accounts']].map(([k,name])=>`<button type="button" data-metric="${k}" aria-pressed="${k===trendMetric}">${name}</button>`).join('')}</div>
        <div class="trend-summary"><b>${format(total)}</b><span>${sales?'Completed sales by order date':accounts?'New accounts':'Orders placed, all statuses'}</span></div>
        <div class="trend-wrap"><div class="trend-scale" aria-hidden="true"><span>${format(peak||(sales?100:1))}</span><span>${format(0)}</span></div>
        <div class="trend-bars" role="group" aria-label="Activity by ${monthly?'month':'day'} in Mogadishu">
        ${data.map((d,i)=>`<button class="trend-point" type="button" aria-label="${detail(d)}" aria-pressed="false" data-index="${i}"><span style="height:${peak?100*d.value/peak:0}%;min-height:${d.value?2:0}px"></span></button>`).join('')}
        </div><div class="trend-ticks" aria-hidden="true">${data.map((d,i)=>`<span>${count===30&&![0,7,14,21,29].includes(i)?'':monthly?d.label.split(' ')[0]:count===7?d.label:d.date.getUTCDate()}</span>`).join('')}</div></div>
        <output aria-live="polite" id="trendReadout"></output>`;
    const range=$('#trendRange');
    range.value=trendPeriod;
    range.onchange=()=>{trendPeriod=range.value;ownerTrend(orders);$('#trendRange').focus({preventScroll:true})};
    root.querySelectorAll('[data-metric]').forEach(b=>b.onclick=()=>{
        trendMetric=b.dataset.metric;ownerTrend(orders);
        root.querySelector('[data-metric][aria-pressed="true"]').focus({preventScroll:true});
    });
    const points=[...root.querySelectorAll('.trend-point')];
    function highlight(i){
        points.forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
        $('#trendReadout').textContent=detail(data[i]);
    }
    points.forEach((b,i)=>{
        b.onfocus=b.onclick=b.onmouseenter=()=>highlight(i);
        b.onkeydown=e=>{
            if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
            e.preventDefault();
            points[(i+count+(e.key==='ArrowLeft'?-1:1))%count].focus();
        };
    });
    if(total)highlight(data.findLastIndex(d=>d.value>0));
    else $('#trendReadout').textContent=sales?'No completed sales for this period.':accounts?'No registrations for this period.':'No orders for this period.';
}
function statusRing(counts){
    const total=counts.reduce((n,c)=>n+c,0);
    let edge=0;
    const stops=counts.map((count,i)=>{
        const start=edge;
        edge+=total?count/total*100:0;
        return 'var(--slice'+i+') '+start+'% '+edge+'%';
    });
    return `<div class="order-ring" aria-hidden="true" style="background:${total?'conic-gradient('+stops.join(',')+')':'#e4ece8'}"><div><b>${total}</b><span>Total orders</span></div></div>`;
}
function openOwnerShops(){
    if(!state.admin)return;
    section='Shops';showRemoved=false;selectedMember='';
    dashboard();
    $('#oTable')?.scrollIntoView?.({block:'start'});
}

function overview(orders,shops,entries){
    const table=$('#dataTable');
    const counts=stages.map(s=>orders.filter(d=>stage(d)===s).length);
    const recent=[
        ...orders.map(d=>[d.date,'All orders',d.title,`Order #${d.id} · ${stage(d)} · ${price(d)}`]),
        ...shops.map(s=>[s.date,'Shops',s.name,'Shop registered']),
        ...entries.map(i=>[i.date,'Listings',i.title,'Listed by '+i.seller]),
        ...state.members.map(m=>[m.date,'Accounts',m.name,'Account registered'])
    ].filter(([date])=>date).sort((a,b)=>Date.parse(b[0])-Date.parse(a[0])).slice(0,8);
    const sales=new Map();
    for(const d of orders.filter(d=>d.status==='Completed')){
        const total=sales.get(d.sellerId)||{count:0,cents:0,name:d.seller};
        total.count++;
        total.cents+=Math.round(Number(d.price)*100);
        sales.set(d.sellerId,total);
    }
    const leaders=[...sales].sort((a,b)=>b[1].cents-a[1].cents).slice(0,5);
    const open=entries.filter(i=>i.visible&&!i.locked).length;
    table.innerHTML=`<div class="overview">
      <section class="summary-card" id="marketTrend"></section>
      <section class="summary-card order-mix"><h2>Order status</h2>
      <p>All time · ${countLabel(open,'available listing')}</p>
      ${statusRing(counts)}
      ${stages.map((s,i)=>`<button class="jump" data-stage="${s}"><span>${s}</span><b>${counts[i]} <small>${orders.length?Math.round(counts[i]/orders.length*100):0}%</small></b></button>`).join('')}
      </section>
      <section class="summary-card"><h2>Top shops</h2><p>Ranked by completed sales in USD</p>
      ${leaders.map(([id,s],i)=>`<button class="jump" data-shop-history="${esc(id)}"><span>${i+1}. ${esc(shops.find(shop=>shop.owner===id)?.name||s.name)}<small>${s.count} sold</small></span><b>${price({price:s.cents/100})} ›</b></button>`).join('')||'<p>Shops appear here after their first completed sale.</p>'}
      </section>
      <section class="summary-card latest-activity"><h2>Recent activity</h2><p>Latest registrations, listings and orders by creation date</p>
      ${recent.map(([date,tab,name,detail])=>`<button class="jump" data-jump="${tab}"><span>${esc(name)}<small>${esc(detail)}</small></span><small>${when(date)} ›</small></button>`).join('')||'<p>No activity yet.</p>'}
      </section></div>`;
    ownerTrend(orders);
    table.querySelectorAll('.jump').forEach(b=>b.onclick=()=>{
        section=b.dataset.jump||'All orders';
        selectedMember=b.dataset.shopHistory||'';
        shopOnly=!!selectedMember;
        dashboard();
        if(b.dataset.stage){
            $('#stage').value=b.dataset.stage;
            $('#stage').dispatchEvent(new Event('change'));
        }
    });
}

function dashboard(){
    if(page==='admin'&&typeof ownerWorkspace==='function')return ownerWorkspace();
    const admin=page==='admin',seller=page==='seller',store=myShop();
    if((admin&&!state.admin)||(seller&&!store))return go('orders');
    const shops=state.shops;
    const entries=state.items.filter(i=>!i.sample&&(admin||i.mine));
    const orders=state.deals.filter(d=>admin||(seller?d.selling:d.buying));
    const completed=orders.filter(d=>d.status==='Completed');
    const value=ds=>ds.reduce((n,d)=>n+Math.round(100*Number(d.price)),0)/100;
    const usd=n=>price({price:n});
    const pending=orders.filter(d=>d.status==='Pending').length;
    const stats=admin?[
       ['user-round','Accounts',state.members.length],['store','Open shops',shops.filter(s=>s.active).length],
       ['package','Completed sales',completed.length],['check','Sales value',usd(value(completed))]
    ]:seller?[
       ['package','Active listings',entries.filter(i=>i.visible&&!i.locked).length],['arrow-down-up','Open orders',pending],
       ['package','Reserved',entries.filter(i=>i.locked&&!i.sold).length],['check','Items sold',entries.filter(i=>i.sold).length],['store','Sales value',usd(value(completed))]
    ]:[
       ['heart','Saved items',state.items.filter(i=>i.saved&&i.visible).length],['package','Open orders',pending],
       ['check','Items bought',completed.length],['store','Total spent',usd(value(completed))]
    ];
    const tabs=admin?['Overview','Shops','All orders','Accounts','Listings','Top sellers','Top buyers']:seller?['Orders','Products','Sales']:['My orders','Purchases','Receipts'];
    if(typeof syncDashboard==='function'&&!section&&page==='orders')section=sessionStorage.getItem('cc_tab_orders')||'';
    if(!tabs.includes(section))section=tabs[0];
    if(section!=='Shops')showRemoved=false;
    if(typeof syncDashboard==='function'&&page==='orders')sessionStorage.setItem('cc_tab_orders',section);
    const heading=admin?'Owner dashboard':seller?store.name:'My orders';
    const sub=admin?'CampusConnect · All shops':seller?'Shop dashboard · Your sales':'Buyer · '+state.user;
    $('#dash').innerHTML=`<div class="topline"><div><p class="kicker">${esc(sub)}</p><h1>${esc(heading)}</h1></div>
       <div class="tools"><button class="soft" data-notifications>Notifications</button><button class="soft" data-help>Help</button>${typeof syncDashboard==='function'?'<small id="syncLabel" class="kicker"></small>':''}<button class="soft" id="reload">Refresh</button>
       ${seller?'<button class="soft" id="editStore">Edit shop</button><button class="soft" id="visit">View shop</button><button class="primary" id="product">Add product</button>':
       admin?shareButton('','Copy public link')+'<button class="remove-shop" id="manageRemovals">Remove shop</button>':'<button class="primary" id="manage">'+(state.shopRemoved?'Shop status':store?'Manage shop':'Open a shop')+'</button>'}</div></div>
       ${!state.whatsapp?'<div class="promptPhone">Add a WhatsApp number to trade on CampusConnect. <button id="addPhone" class="textlink">Add number</button></div>':''}
       <div class="stats">${stats.map(([icon,label,n])=>`<div><span>${icons[icon]}${label}</span><b>${n}</b></div>`).join('')}</div>
       <div class="tabs">${tabs.map(t=>`<button data-tab="${t}" aria-pressed="${section===t}" class="${section===t?'on':''}">${t}${['Orders','My orders','All orders'].includes(t)&&pending?' ('+pending+' open)':''}</button>`).join('')}</div>
       <div id="dataTable"></div>`;
    if(typeof animateStats==='function')animateStats();
    if($('#addPhone'))$('#addPhone').onclick=()=>editPhone();
    if(typeof syncDashboard==='function'){
        syncLabel();
        $('#reload').onclick=()=>syncDashboard(true);
    }else $('#reload').onclick=()=>navigate(page);
    if(seller){
        $('#editStore').onclick=editShop;
        $('#visit').onclick=()=>go('shop/'+store.id);
        $('#product').onclick=()=>editor();
    }
    if($('#manage'))$('#manage').onclick=sell;
    if(admin){
        $('#manageRemovals').onclick=openOwnerShops;
        if(typeof go==='function')history.replaceState(null,'',section==='Shops'?'/#owner/shops':'/#owner');
    }
    document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{section=b.dataset.tab;selectedMember='';dashboard();lift($('#dataTable'))});
    if(section==='Receipts')return receiptList();
    if(section==='Overview')return overview(orders,shops,entries);
    const buyers=section==='Top buyers', ranked=buyers||section==='Top sellers';
    const users=section==='Accounts',stores=section==='Shops',products=['Products','Listings'].includes(section);
    const people=new Map(state.members.map(m=>[String(m.id),m]));
    const byOwner=new Map(shops.map(s=>[String(s.owner),s]));
    const filtered=admin&&selectedMember&&people.get(selectedMember);
    const totals=new Map();
    for(const order of completed){
        for(const [key,field] of [['sellerId','sales'],['buyerId','buys']]){
            const id=String(order[key]);
            if(!totals.has(id))totals.set(id,{sales:[],buys:[]});
            totals.get(id)[field].push(order);
        }
    }
    function summary(m){
        const id=String(m.id),shop=byOwner.get(id);
        const {sales=[],buys=[]}=totals.get(id)||{};
        const items=buyers?buys:sales;
        return {...m,shop,count:items.length,value:value(items),sales,buys};
    }
    let rows;
    if(users||stores||ranked){
        rows=state.members.map(summary).filter(r=>users||(stores?r.shop:r.count>0));
        if(stores&&state.removedSamples){
            for(const sample of samples){
                const removed=state.removedSamples.includes(sample.id);
                if(removed||state.items.some(i=>i.sample&&i.shopId===sample.id))
                    rows.push({sample:true,shop:{...sample,removed,active:!removed}});
            }
        }
        if(ranked)rows.sort((a,b)=>b[sortBy]-a[sortBy]||b.count-a.count||b.value-a.value);
    }else if(products)rows=entries;
    else rows=(['Purchases','Sales'].includes(section)?completed:orders).filter(d=>!filtered||String(d.sellerId)===selectedMember||(!shopOnly&&String(d.buyerId)===selectedMember));
    const tag=(name,cls='')=>`<span class="status ${cls}">${esc(name)}</span>`;
    const button=(label,url,question)=>`<button class="soft" data-act="${url}" data-prompt="${esc(question)}">${label}</button>`;
    const historyBtn=id=>`<button class="soft" data-member="${id}" data-store="${stores}">Orders</button>`;
    function row(r,index){
        let title,caption,more,info,badge,actions='';
        if(ranked){
            title=(index+1)+'. '+(buyers?r.name:r.shop?.name||r.name);
            caption=buyers?r.email:r.name+' · '+r.email;
            more=usd(r.value);info=buyers?'Spent':'Sales value';
            badge=tag(r.count+(buyers?' bought':' sold'),'good');
            actions=historyBtn(r.id);
            if(r.active&&!r.admin)actions+=whatsapp(r.whatsapp,'Hi '+r.name+', this is CampusConnect support.');
        }else if(users){
            title=r.name;caption=(r.email||'No email')+' · '+(r.whatsapp||'No WhatsApp yet');
            more=r.admin?'Owner':r.shop?.removed?'Buyer · Shop removed':r.shop?'Seller':'Buyer';
            info='Joined '+when(r.date);badge=tag(r.active?'Active':'Suspended',r.active?'good':'');
            actions=historyBtn(r.id);
            if(r.active&&!r.admin)actions+=whatsapp(r.whatsapp,'Hi '+r.name+', this is CampusConnect support.');
            if(!r.admin)actions+=button(r.active?'Suspend':'Restore','/members/'+r.id+'/toggle/',(r.active?'Suspend ':'Restore ')+r.email+(r.active?'? Pending orders will be cancelled.':'?'));
        }else if(stores){
            const s=r.shop;
            title=s.name;caption=r.sample?'Sample shop':r.name+' · '+r.email;
            more=r.sample?'Practice only':usd(r.value);
            info=s.removed?'Offline':(r.sample?'':r.count+' sold · ')+countLabel(state.items.filter(i=>i.visible&&i.shopId===s.id).length,'listing');
            badge=tag(s.removed?'Removed':s.active?'Open':'Suspended',s.active?'good':'');
            if(!r.sample)actions=historyBtn(r.id);
            if(s.active)actions+=`<button class="soft" data-visit="${esc(s.id)}">Visit</button>`;
            const action=s.removed?'restore':'remove';
            const warning=s.removed?
                (r.sample?'The sample items will return.':(r.active?'Available listings will return.':'The account is still suspended. Its listings will stay hidden.')+' Cancelled orders stay cancelled.'):
                shopWarning(s,r.sample);
            actions+=button(s.removed?'Restore shop':'Remove shop','/shops/'+encodeURIComponent(s.id)+'/'+action+'/',
                (s.removed?'Restore “':'Remove “')+s.name+'”? '+warning);
        }else if(products){
            title=r.title;caption=r.seller;more=price(r);info=r.category;
            badge=tag(r.sold?'Sold':!r.visible?'Hidden':r.locked?'Reserved':'Available',r.sold?'':'good');
            actions=`<button class="soft" data-open="${r.id}">${seller?'Manage':'View'}</button>`;
            if(admin)actions+=button('Remove','/items/'+r.id+'/delete/','Remove '+r.title+'? Pending orders will be cancelled.');
        }else{
            title=r.title;
            caption=admin?'Buyer: '+r.buyer+' · Seller: '+r.seller:r.buying?'From '+r.seller:'Buyer: '+r.buyer;
            if(r.contact)caption+=' · '+r.contact;
            if(r.pickup)caption+=' · Pickup: '+r.pickup;
            more=price(r);info=when(r.date)+' · #'+r.id;
            badge=tag(r.status==='Pending'&&r.accepted?'Accepted':r.status,r.status==='Completed'?'good':r.status==='Pending'?'pending':'');
            if(r.status==='Pending'){
                if(seller&&r.selling&&!r.accepted)actions+=button('Accept','/deals/'+r.id+'/accept/','Accept this order for '+r.title+'? The item stays reserved until pickup or cancellation.');
                if(seller&&r.selling&&r.accepted)actions+=button('Complete','/deals/'+r.id+'/complete/','Confirm that you received '+price(r)+' and handed over '+r.title+'? No payment is collected here.');
                actions+=button(seller&&!r.accepted?'Decline':'Cancel','/deals/'+r.id+'/cancel/','Cancel the order for '+r.title+'?');
                if(itemById(r.listing))actions+=`<button class="textlink" data-open="${r.listing}">View</button>`;
            }
            if(!admin){
             if(r.buying&&r.status==='Completed'&&!r.received)actions+=button('Confirm receipt','/deals/'+r.id+'/receive/','Confirm that you picked up this item?');
             actions+=orderChat(r)+'<button class="soft" data-timeline="'+r.id+'">Timeline</button>';
            }
            if(!actions)actions='Order #'+r.id;
        }
        return `<div class="record"><div><strong>${esc(title)}</strong><small>${esc(caption)}</small></div><div><strong>${esc(more)}</strong><small>${esc(info)}</small></div>${badge}<div class="tools">${actions}</div></div>`;
    }
    const orderList=['Orders','All orders','My orders','Sales','Purchases'].includes(section);
    const table=$('#dataTable');
    let hint=ranked?'Ranked by confirmed orders. Practice purchases are excluded.':
        users?'Only the marketplace owner can see this directory.':stores?'Choose a shop below. Removal hides its listings and cancels open sales. Restore it under Removed.':
        products?'Select a listing to view details.':seller?'Accept a request to arrange pickup. Complete it only after payment and handover.':admin?'One row per item. Completed sales exclude cancellations and practice orders.':'Check the item and pay the seller in person at pickup.';
    table.innerHTML=`<p class="hint">${hint}</p>${ranked?'<select id="ranking" aria-label="Rank by" class="form-select"><option value="value">Highest total value</option><option value="count">Most items</option></select>':''}
        ${filtered?`<div class="memberView"><strong>${esc(shopOnly?byOwner.get(selectedMember)?.name:filtered.name)} · ${esc(filtered.email)}</strong><p>Sold ${summary(filtered).sales.length} for ${usd(value(summary(filtered).sales))}${shopOnly?'':' · Bought '+summary(filtered).buys.length+' for '+usd(value(summary(filtered).buys))}</p><button class="textlink" id="clearMember">See all orders</button></div>`:''}
        <div class="report-filters"><input class="form-control" type="search" id="filterUser" aria-label="Filter records" placeholder="Search ${section.toLowerCase()}">
        ${stores?`<div class="shop-switch" role="group" aria-label="Shop visibility">
          <button data-shop-filter="current" aria-pressed="${!showRemoved}">Current</button>
          <button data-shop-filter="removed" aria-pressed="${showRemoved}">Removed (${rows.filter(r=>r.shop.removed).length})</button>
        </div>`:''}
        ${orderList?orderTools(rows,admin||seller):''}</div>
        <div class="records${stores?' shop-records':''}"></div>`;
    table.querySelectorAll('[data-shop-filter]').forEach(b=>b.onclick=()=>{
        showRemoved=b.dataset.shopFilter==='removed';dashboard();
    });
    if(filtered)$('#clearMember').onclick=()=>{selectedMember='';dashboard()};
    if(ranked){
        $('#ranking').value=sortBy;
        $('#ranking').onchange=e=>{sortBy=e.target.value;dashboard()};
    }
    function draw(list){
        const message=stores&&!$('#filterUser').value?(showRemoved?'No removed shops.':'No current shops.'):list.length!==rows.length?'No matches found.':ranked?'No confirmed sales yet.':stores?'No shops yet.':products?'No products yet.':'No orders yet.';
        $('.records').innerHTML=list.length?list.map(row).join(''):`<div class="empty">${message}
          ${admin||rows.length?'':'<div class="mt-3"><button class="soft" id="browseMore">'+(seller?'Add product':'Browse marketplace')+'</button></div>'}</div>`;
        if($('#browseMore'))$('#browseMore').onclick=()=>{
            if(seller)return editor();
            go('browse');
        };
        document.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>confirmAction(b.textContent,b.dataset.prompt,b.textContent,b.dataset.act,page));
        document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>detail(itemById(b.dataset.open)));
        document.querySelectorAll('[data-member]').forEach(b=>b.onclick=()=>{selectedMember=b.dataset.member;shopOnly=b.dataset.store==='true';section='All orders';dashboard()});
        document.querySelectorAll('[data-visit]').forEach(b=>b.onclick=()=>go('shop/'+b.dataset.visit));
    }
    const applyFilters=()=>{
        const query=$('#filterUser').value.toLowerCase().trim();
        const status=$('#stage')?.value;
        const days=Number($('#period')?.value);
        const list=rows.filter(r=>{
            if(stores&&!!r.shop.removed!==showRemoved)return false;
            if(status&&stage(r)!==status)return false;
            if(days&&Date.parse(r.date)<Date.now()-days*86400000)return false;
            return [r.name,r.email,r.whatsapp,r.shop?.name,r.seller,r.buyer,r.title,r.contact,r.category,
                stage(r),'#'+r.id,orderList&&byOwner.get(String(r.sellerId))?.name]
                .join(' ').toLowerCase().includes(query);
        });
        if(orderList){
            $('#reportTotal').textContent=countLabel(list.length,'order')+' · Completed value '+usd(value(list.filter(d=>d.status==='Completed')));
            if($('#downloadOrders')){
                $('#downloadOrders').disabled=!list.length;
                $('#downloadOrders').onclick=()=>downloadOrders(list);
            }
        }
        draw(list);
    };
    $('#filterUser').oninput=applyFilters;
    if(orderList)$('#stage').onchange=$('#period').onchange=applyFilters;
    applyFilters();
}

function accountPanel(){
    openPanel(`<h2 id="dialogtitle">${esc(state.user)}</h2><p>${esc(state.email)}</p>
       <p>WhatsApp · ${esc(state.whatsapp||'Not added')}</p>
       <div class="buttons"><button class="soft" id="phone">${state.whatsapp?'Update':'Add'} number / university</button>
       <small>${esc(state.university)} ${state.verified?'✓ Verified':''}</small>
       ${shareButton('','Copy public link')}</div>
       <div class="buttons">${state.admin?'<button class="primary" id="manageSite">Owner dashboard</button>':''}
       ${myShop()?'<button id="myStore">Shop dashboard</button>':''}
       <button id="personalOrders">My orders</button>
       <button data-notifications>Notifications</button><button data-help>Help &amp; policies</button><button data-recover>Create recovery code</button>
       <button id="changePassword" class="soft">Change password</button><button id="out" class="soft">${icons['log-out']} Sign out</button></div>
       ${state.canClaim?'<button class="switch" id="claim">Activate admin access</button>':''}`);
    $('#phone').onclick=()=>editPhone();
    $('#personalOrders').onclick=()=>navigate('orders');
    if($('#myStore'))$('#myStore').onclick=()=>navigate('seller');
    if($('#manageSite'))$('#manageSite').onclick=()=>navigate('admin');
    $('#changePassword').onclick=()=>updatePassword();
    $('#out').onclick=async()=>{
        try {await post('/account/logout/');sessionStorage.removeItem('cc_session');location.replace('/')}catch(e){report(e)}
    };
    if($('#claim'))$('#claim').onclick=()=>{
        openPanel('<h2 id="dialogtitle">Activate admin access</h2><form><label>One-time owner key<input type="password" name="key" required class="form-control" autocomplete="off"></label><button class="primary">Activate</button></form>');
        bindForm('/account/claim/','admin');
    };
}
// Decorative effects never block a purchase or change a product price.
function requestAnimationFrameSafe(fn){
    if(motionOK()&&window.requestAnimationFrame)requestAnimationFrame(fn);
}
function burst(target,celebrate=false){
    if(!target||!motionOK())return;
    const r=target.getBoundingClientRect();
    if(!r.width||r.bottom<0||r.top>innerHeight)return;
    const layer=target.closest('dialog')||document.body;
    const amount=celebrate?26:10;
    for(let n=0;n<amount;n++){
        const angle=n*Math.PI*2/amount;
        const size=(celebrate?104:39)*(1+Math.random()*.65);
        const chip=document.createElement('span');
        chip.className='confetti';
        chip.setAttribute('aria-hidden','true');
        chip.style.cssText=`left:${r.x+r.width/2}px;top:${r.y+r.height/2}px;background:${['#ff681c','#139672','#f5b723','#135446'][n%4]}`;
        layer.appendChild(chip);
        const x=Math.cos(angle)*size, y=Math.sin(angle)*size;
        const effect=play(chip,[
            {opacity:0,transform:'scale(0)'},
            {opacity:1,transform:`translate(${x*.72}px,${y*.72}px) rotate(130deg)`,offset:.38},
            {opacity:0,transform:`translate(${x}px,${y+(celebrate?115:14)}px) rotate(370deg) scale(.4)`}
        ],celebrate?1100:580,0,'ease-out');
        if(!effect)chip.remove();
        else effect.finished.then(()=>chip.remove(),()=>chip.remove());
    }
}
function animateStats(){
    if(!motionOK())return;
    document.querySelectorAll('#dash .stats>div').forEach((el,i)=>{
        play(el,[{opacity:0,translate:'0 26px',rotate:'-2deg'},{opacity:1,translate:'0 0',rotate:'0deg'}],470,i*60);
        play(el.querySelector('b'),[{opacity:0,translate:'0 13px',scale:'.85'},{opacity:1,translate:'0 0',scale:'1'}],480,130+i*65);
    });
}
function scrollToListings(){
    $('#categories').scrollIntoView?.({behavior:motionOK()?'smooth':'instant',block:'start'});
}
function initShowcase(){
    const hero=$('#hero'), shots=hero.querySelectorAll('.scenes img');
    const steps=hero.querySelectorAll('#slideSteps button'), toggle=$('#toggleSlides');
    const collections=[
        ['Campus finds.','Student prices.','Buy and sell books, tech and everyday essentials with students near you.','Browse items','All items'],
        ['Tech for class.','And after.','Find laptops, headphones and tablets from students on your campus.','Shop tech','Electronics'],
        ['New semester.','Used books.','Find textbooks for your next course and pass on the ones you’ve finished.','Shop books','Textbooks']
    ];
    let active=0,paused=false;
    const setPlayback=()=>{
        toggle.hidden=!motionOK();
        toggle.setAttribute('aria-label',paused?'Play slideshow':'Pause slideshow');
        hero.classList.toggle('paused',paused||document.hidden||!motionOK());
        hero.classList.toggle('manual',paused);
    };
    function changeSlide(n,manual=true){
        const next=(n+shots.length)%shots.length;
        if(manual){paused=true;setPlayback()}
        if(active===next)return;
        shots[active].classList.remove('current');
        steps[active].setAttribute('aria-pressed','false');
        const direction=next===(active+1)%shots.length?1:-1;
        active=next;
        hero.dataset.scene=String(active);
        shots[active].classList.add('current');
        steps[active].setAttribute('aria-pressed','true');
        const [first,last,copy,label]=collections[active];
        const lines=[$('#hero h1 span'),$('#hero h1 strong'),$('#hero .story p'),$('#explore span')];
        lines.forEach((el,i)=>{
            el.textContent=[first,last,copy,label][i];
            play(el,[{opacity:0,translate:`${direction*26}px 45%`},{opacity:1,translate:'0 0'}],560,i*65);
        });
        play(shots[active],[
            {clipPath:`circle(0% at ${direction>0?'85%':'20%'} 52%)`},
            {clipPath:`circle(125% at ${direction>0?'85%':'20%'} 52%)`}
        ],860);
    }
    $('#nextSlide').onclick=()=>changeSlide(active+1);
    $('#previousSlide').onclick=()=>changeSlide(active-1);
    steps.forEach((b,i)=>{
        b.onclick=()=>changeSlide(i);
        b.onanimationend=e=>{
            if(e.animationName==='collection-time'&&active===i&&!paused&&motionOK())changeSlide(i+1,false);
        };
    });
    toggle.onclick=()=>{paused=!paused;setPlayback()};
    document.addEventListener('visibilitychange',setPlayback);
    $('#explore').onclick=()=>{
        const name=collections[active][4];
        category=state.categories.includes(name)?name:'All items';
        $('#query').value='';
        render('reorder');
        const choice=$('#categories .active'),rail=$('#categories');
        if(choice)rail.scrollLeft=choice.offsetLeft-rail.offsetLeft-(rail.clientWidth-choice.offsetWidth)/2;
        scrollToListings();
    };
    let touch;
    hero.addEventListener('touchstart',e=>{touch=e.touches[0]},{passive:true});
    hero.addEventListener('touchend',e=>{
        if(!touch||e.target.closest('button,a'))return;
        const dx=e.changedTouches[0].clientX-touch.clientX;
        const dy=e.changedTouches[0].clientY-touch.clientY;
        if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy)*1.5)changeSlide(active+(dx<0?1:-1));
        touch=null;
    },{passive:true});
    const motionButton=$('#motionSwitch'),root=document.documentElement;
    const updateMotion=()=>{
        root.classList.toggle('still',localStorage.getItem('cc_motion')==='off');
        motionButton.hidden=!motionPreference?.matches;
        motionButton.textContent=motionOK()?'Reduce motion':'Enable motion';
        if(!motionOK())for(const effect of effects)effect.cancel();
        setPlayback();
    };
    motionButton.onclick=()=>{
        localStorage.setItem('cc_motion',motionOK()?'off':'on');
        updateMotion();
    };
    motionPreference?.addEventListener?.('change',updateMotion);
    updateMotion();
    if(typeof IntersectionObserver==='function'){
        const watcher=new IntersectionObserver(items=>{
            for(const item of items){
                if(item.target===hero)hero.classList.toggle('offscreen',!item.isIntersecting);
                else if(item.isIntersecting){lift(item.target);watcher.unobserve(item.target)}
            }
        });
        [hero,$('.sell-strip'),$('.benefits'),$('footer')].forEach(el=>watcher.observe(el));
    }
    // Pointer response follows only a fine cursor. Touch navigation uses swipe.
    if(window.matchMedia?.('(hover: hover) and (pointer: fine)').matches){
        hero.addEventListener('pointermove',event=>{
            if(!motionOK())return;
            const r=hero.getBoundingClientRect();
            hero.style.setProperty('--aim-x',(event.clientX-r.x)/r.width*100+'%');
            hero.style.setProperty('--aim-y',(event.clientY-r.y)/r.height*100+'%');
        });
    }
}

async function start(){
    document.querySelectorAll('[data-lucide]').forEach(el=>el.outerHTML=icons[el.dataset.lucide]);

    $('#heroSell').onclick=e=>{e.preventDefault();sell()};
    $('#joinTab').onclick=()=>auth('register');
    const symbols={'All items':'layout-grid',Electronics:'laptop',Textbooks:'book-open',Supplies:'pencil-ruler',Fashion:'shirt',Dorm:'lamp',Other:'ellipsis'};
    $('#categories').innerHTML = ['All items',...state.categories].map(c=>{
        return `<button data-category="${esc(c)}">${icons[symbols[c]||'package']}${esc(c)}</button>`;
    }).join('');
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{
        if(category===b.dataset.category)return;
        category=b.dataset.category;
        render('reorder');
        pulse(b.querySelector('svg'));
        if($('#grid').getBoundingClientRect().top>innerHeight-130)scrollToListings();
    });
    document.querySelectorAll('[data-page]').forEach(b=>b.onclick=async e=>{
        e.preventDefault();await navigate(b.dataset.page)
    });
    initShowcase();
    $('#search').onsubmit=event=>{
        event.preventDefault();
        const value=$('#query').value;
        if(page!=='browse')go('browse');
        $('#query').value=value;
        render('reorder');
        scrollToListings();
    };
    $('#query').oninput=()=>{if(page==='browse')render()};
    $('#sort').onchange = ()=>render('reorder');
    $('#startSelling').onclick=$('#sell').onclick=sell;
    $('#account').onclick = ()=>state.user?accountPanel():auth();
    $('#grid').onclick = event => {
        const button = event.target.closest('button,a');
        if (!button) return;
        if (button.dataset.id){event.preventDefault();detail(itemById(button.dataset.id))}
        if (button.dataset.save) change(itemById(button.dataset.save),'save');
    };
    if(state.hosted&&sessionStorage.getItem('cc_session')){
        try{await refresh()}catch(e){report(e)}
    }
    function restoreRoute(){
        replaying=true;
        try{
            const target=location.hash.slice(1)||location.pathname.slice(1).replace(/\/$/,'');
            if(/^product\/[0-9]+$/.test(target)){
              const from=history.state?.productFrom;
              go(from?.startsWith('/#')?from.slice(2):'browse');
              showProduct(target.slice(8));
            }else{
              go(target||'browse');
              if(location.pathname+location.hash!==pageURL()&&!dialog.open)history.replaceState(null,'',pageURL());
            }
        }finally{replaying=false}
    }
    window.addEventListener('popstate',restoreRoute);
    window.setInterval(()=>syncDashboard(),30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncDashboard()});
    window.addEventListener('pageshow',e=>{if(e.persisted)syncDashboard()});
    const initial=location.hash.slice(1)||location.pathname.slice(1).replace(/\/$/,'');
    if(/^product\/[0-9]+$/.test(initial)){
        return restoreRoute();
    }
    if(['signup','signin'].includes(initial)&&!state.user){
        go('browse');
        return auth(initial==='signup'?'register':'login');
    }
    if(!state.user&&['orders','seller','admin','dashboard','owner','owner/shops'].includes(initial)){
        go('browse');
        history.replaceState(null,'','/#'+initial);
    }
    go(initial||'browse');
}

// A cart survives refreshes on this device. Never store trusted prices here.
const cartKey=()=> 'cc_bag_'+(state.email||(state.user?'user-'+state.user:'guest'));
const bag=()=>JSON.parse(localStorage.getItem(cartKey())||'{}');
const money=cents=>'$'+(cents/100).toFixed(2);
const cents=r=>Math.round(Number(r.price)*100)*(r.qty||1);
const total=rows=>rows.reduce((sum,r)=>sum+(['Cancelled','Expired'].includes(r.status)?0:cents(r)),0);
const available=i=>i?.visible&&!i.mine&&!i.locked&&!i.sold;
function counters(){
    $('#cartCount').textContent=Object.values(bag()).reduce((a,b)=>a+b,0);
    const n=state.items.filter(i=>i.visible&&i.saved).length;
    $('#favCount').textContent=n||'';
}
async function mergeGuest(){
    const guest=JSON.parse(localStorage.getItem('cc_bag_guest')||'{}');
    const cart=bag();
    for(const [id,n] of Object.entries(guest)){
        if(available(itemById(id)))cart[id]=Math.max(cart[id]||0,n);
    }
    localStorage.setItem(cartKey(),JSON.stringify(cart));
    localStorage.removeItem('cc_bag_guest');
    const failed=[];
    for(const id of JSON.parse(localStorage.getItem('cc_saved')||'[]')){
        const item=itemById(id);
        if(!item?.visible||item.saved)continue;
        try{await post('/items/'+id+'/save/');item.saved=true}catch{failed.push(id)}
    }
    localStorage.setItem('cc_saved',JSON.stringify(failed));
}
function cartButton(i){
    if(!available(i))return '';
    const inBag=!!bag()[i.id];
    return `<button data-add="${i.id}" aria-label="${inBag?'View cart':'Add to cart'} · ${esc(i.title)}">${inBag?icons.check:icons.plus}${inBag?'View cart':'Add to cart'}</button>`;
}
function adjust(id,qty){
    const cart=bag();
    if(!qty)delete cart[id];
    else{
        const item=itemById(id);
        if(!available(item))return notify('Item unavailable');
        if(!cart[id]&&Object.keys(cart).length>=50)return notify('Check out your first 50 products before adding more.');
        cart[id]=Math.min(item.sample?20:1,qty);
    }
    localStorage.setItem(cartKey(),JSON.stringify(cart));
    counters();
    if(page==='cart'){
        const before=positions('.basketLine');
        renderCart();
        rearrange('.basketLine',before);
        pulse($('#cartCount'));
        play($('#cartTotal'),[{color:'#114838',translate:'0 4px'},{color:'var(--forest)',translate:'0 0'}],370);
    }else if(!$('#shop').hidden){
        const old=$('#grid [data-add="'+id+'"]');
        const hadFocus=old===document.activeElement;
        if(old)old.outerHTML=cartButton(itemById(id));
        if(hadFocus)$('#grid [data-add="'+id+'"]')?.focus({preventScroll:true});
    }
    return true;
}
function cartRows(){
    return Object.entries(bag()).map(([id,qty])=>({id:Number(id),qty,...itemById(id)}));
}
function renderCart(){
    const rows=cartRows();
    const groups=[false,true].map(demo=>{
        const list=rows.filter(i=>available(i)&&!!i.sample===demo);
        if(!list.length)return '';
        return `<div class="checkoutBox"><h2>${demo?'Practice checkout':'Order summary'}</h2>
            <p>${demo?'Sample items only. No payment or seller request.':'Pay each seller in person at pickup. No platform fees.'}</p>
            <div class="split"><span>${list.reduce((s,r)=>s+r.qty,0)} item(s)</span><b>${money(total(list))}</b></div>
            <button class="primary" data-checkout="${demo?'practice':'live'}">${demo?'Try checkout':'Checkout'}</button></div>`;
    }).join('');
    $('#cart').innerHTML=`<div class="topline"><h1>Shopping cart</h1><button id="more">Continue shopping</button></div>`+
        (!rows.length?'<div class="empty"><h2>Your cart is empty</h2><p>Add a product from the marketplace to get started.</p></div>':
        `<div class="basket"><div>${rows.map(i=>`<div class="basketLine" data-key="${i.id}">
        ${i.image?`<img ${picture(i)} alt="">`:''}
        <div><strong>${esc(i.title||'Unavailable listing')}</strong>
        <p>${available(i)?esc(i.seller)+' · '+esc(i.pickup):'Unavailable · excluded from total'}</p>
        ${available(i)?`<div class="stepper">${i.sample?`<button aria-label="Decrease quantity" data-qty="${i.qty-1}" data-line="${i.id}">−</button>${i.qty}<button aria-label="Increase quantity" data-qty="${i.qty+1}" data-line="${i.id}" ${i.qty>=20?'disabled':''}>+</button>`:'1 unique item'} × ${price(i)}</div>`:''}</div>
        <div>${available(i)?`<b>${money(cents(i))}</b>`:''}<button data-line="${i.id}" data-qty="0">Remove</button></div>
        </div>`).join('')}</div>
        <aside><div class="split"><strong>Cart total</strong><strong id="cartTotal">${money(total(rows.filter(available)))}</strong></div>${groups}</aside></div>`);
    $('#more').onclick=()=>navigate('browse');
    loadPhotos();
}
function review(mode){
    if(!state.user)return auth('register',()=>review(mode));
    if(!state.whatsapp)return editPhone(()=>review(mode));
    const demo=mode==='practice';
    const rows=cartRows().filter(r=>available(r)&&!!r.sample===demo);
    if(!rows.length)return notify('Please check availability in your cart.');
    openPanel(`<h2 id="dialogtitle">${demo?'Practice checkout':'Review your order'}</h2>
        ${rows.map(r=>`<div class="slipLine"><div>${r.qty} × ${esc(r.title)}<small>${esc(r.pickup)}</small></div><b>${money(cents(r))}</b></div>`).join('')}
        <div class="split"><b>Total · USD</b><strong>${money(total(rows))}</strong></div>
        <p>${demo?'These samples are for practice. No payment or order will be sent.':'Your name and WhatsApp will be shared with the respective sellers. Confirm pickup on WhatsApp and pay in person.'}</p>
        <button id="place" class="primary">${demo?'Create practice receipt':'Place order'}</button><button id="backCart" class="switch">Back to cart</button>`);
    $('#backCart').onclick=()=>dialog.close();
    $('#place').onclick=async e=>{
        const btn=e.currentTarget;btn.disabled=true;
        const form=new FormData();
        form.set('mode',mode);
        form.set('lines',JSON.stringify(rows.map(({id,price,qty})=>({id,price,qty}))));
        try{
            const result=await post('/checkout/',form);
            const cart=bag();
            rows.forEach(r=>delete cart[r.id]);
            localStorage.setItem(cartKey(),JSON.stringify(cart));
            await refresh();
            go('orders');section='Receipts';dashboard();
            showReceipt(result.receipt);
            requestAnimationFrameSafe(()=>burst($('.receipt-mark'),true));
        }catch(error){
            dialog.close();
            try{await refresh()}catch{}
            go('cart');notify(error.message+' Check Dashboard → Receipts before retrying.');
        }
    };
}
function receipts(){
    const groups=new Map();
    for(const d of state.deals.filter(r=>r.buying)){
        const code=d.receipt||'order-'+d.id;
        if(!groups.has(code))groups.set(code,{code,date:d.date,lines:[]});
        groups.get(code).lines.push(d);
    }
    return [...groups.values(),...(state.practice||[]).map(r=>({...r,demo:true}))].sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
}
function receiptList(){
    $('#dataTable').innerHTML=receipts().map(r=>`<div class="slipLine">
        <div><strong>${r.demo?'Practice':'Order'} #${esc(r.code.slice(0,10))}</strong>
        <p>${when(r.date)} · ${esc(r.lines.map(i=>i.title).join(', '))}</p></div>
        <b>${money(total(r.lines))}</b><button data-receipt="${esc(r.code)}">View receipt</button></div>`).join('')||'<p>Receipts will appear here after checkout.</p>';
}
function showReceipt(code){
    const r=receipts().find(r=>r.code===code);
    if(!r)return notify('Refresh your dashboard to see this receipt.');
    const unpaid=r.lines.filter(i=>i.status==='Pending');
    openPanel(`<div id="slip"><svg class="receipt-mark" aria-hidden="true" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="20" pathLength="1"/><path d="m15 24 6 6 12-13" pathLength="1"/></svg><strong>CampusConnect · Mogadishu</strong>
        <h2 id="dialogtitle">${r.demo?'Practice receipt':'Order receipt'}</h2>
        <p>#${esc(code.slice(0,10))} · ${when(r.date)}<br>${esc(state.user)}</p>
        ${r.lines.map(i=>`<div class="slipLine"><div>${i.qty||1} × ${esc(i.title)}<small>${i.id?'#'+i.id+' · '+esc(i.seller)+' · ':''}${esc(i.pickup)}</small>
        <small>${r.demo?'Sample':i.status==='Pending'&&i.accepted?'Accepted':esc(i.status)}</small></div>
        <b>${money(total([i]))}</b></div>`).join('')}
        <div class="split"><b>Total · USD</b><strong>${money(total(r.lines))}</strong></div>
        <p>${r.demo?'DEMO · No payment or real purchase.':'Open orders: '+money(total(unpaid))+'. Payment is arranged directly with sellers. This receipt confirms the order only.'}</p></div>
        <button class="primary" id="printSlip">Print / Save PDF</button>
        ${unpaid.map(i=>orderChat(i).replace('Chat with seller','Chat about #'+i.id)).join('')}
        <button class="switch" id="doneSlip">Done</button>`);
    $('#printSlip').onclick=()=>window.print();
    $('#doneSlip').onclick=()=>dialog.close();
}
document.addEventListener('click',event=>{
    const b=event.target.closest('button');
    if(!b)return;
    const {add,line,qty,checkout,receipt}=b.dataset;
    if(add){
        if(bag()[add])return navigate('cart');
        const source=b.closest('article,.product-view')?.querySelector('img');
        const start=b.getBoundingClientRect();
        if(!adjust(Number(add),1))return;
        if(dialog.open)dialog.close();
        cartFeedback(add,start,source);
        notify('Added to cart');
    }
    if(line){
        const keepFocus=document.activeElement===b;
        const label=b.getAttribute('aria-label');
        adjust(Number(line),Number(qty));
        if(keepFocus){
            const same=label&&$('#cart [data-line="'+line+'"][aria-label="'+label+'"]:not(:disabled)');
            (same||$('#cart [data-line="'+line+'"]')||$('#cart [data-line]')||$('#more'))?.focus({preventScroll:true});
        }
    }
    if(checkout)review(checkout);
    if(receipt)showReceipt(receipt);
});
start();
