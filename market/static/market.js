const $ = selector => document.querySelector(selector);
let state = JSON.parse($('#initial').textContent);
const dialog = $('dialog');
const panel = $('#panel');
const pages={browse:'Latest listings',saved:'Saved items'};
let page = 'browse', category = 'All items', timer;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const price = item => '$' + Number(item.price).toFixed(2).replace(/\.00$/, '');
const itemById = id => state.items.find(item => item.id === Number(id));

function notify(message) {
    $('#toast').textContent = message;
    $('#toast').hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => $('#toast').hidden = true, 2800);
}
function openPanel(html) {
    panel.innerHTML = html + '<div role="alert" class="error"></div>';
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    panel.querySelector('input')?.focus();
}
$('#close').onclick = () => dialog.close();
dialog.onclick = event => {
    if (event.target === dialog) dialog.close();
};

async function post(url, data = new FormData()) {
    if (state.hosted && data.get("image")?.size) {
        const file=data.get('image');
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
        data.set('image',jpeg,'upload.jpg');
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

const myShop=()=>state.shops.find(s=>s.mine);
const samples=[
    {id:'sample-tech',name:'Campus Tech',description:'Laptops, tablets and audio.',categories:['Electronics']},
    {id:'sample-books',name:'Study Corner',description:'Textbooks and classroom supplies.',categories:['Textbooks','Supplies','Dorm']},
    {id:'sample-daily',name:'Everyday Finds',description:'Bags, shoes and accessories.',categories:['Fashion','Other']}
];
const lookup=id=>state.shops.find(s=>s.id===id)||samples.find(s=>s.id===id);
function prepareSamples(){
    for(const item of state.items.filter(i=>i.sample)){
        const store=samples.find(s=>s.categories.includes(item.category));
        if(store){item.shopId=store.id; item.seller=store.name+' · Sample shop'}
    }
}

let viewed=null,section='',selectedMember='',sortBy='value';
function header(){
    prepareSamples();
    const signed=!!state.user;
    $('#joinTab').hidden=signed;
    $('#account').innerHTML=icons['user-round']+(signed?'Account':'Sign in');
    $('[data-page="admin"]').hidden=!state.admin;
    $('[data-page="dashboard"]').hidden=!signed;
    $('#sell span').textContent=myShop()?'My shop':'Open a shop';
    if(!signed){
        const ids=JSON.parse(localStorage.getItem('cc_saved')||'[]');
        state.items.forEach(i=>i.saved=ids.includes(i.id));
    }
}
function go(next){
    if(dialog.open)dialog.close();
    header();
    if(next==='mine')next='seller';
    if(!state.user && ['seller','admin','dashboard'].includes(next)){
        return auth('login',()=>go(next));
    }
    if(next==='admin'&&!state.admin)next='dashboard';
    if(next==='seller'&&!myShop())return editShop();
    if(!['seller','dashboard','admin','shops','saved','browse'].includes(next)&&!next.startsWith('shop/'))next='browse';
    viewed=next.startsWith('shop/')?lookup(next.slice(5)):null;
    if(!viewed&&next.startsWith('shop/'))next='shops';
    if(page!==next){section='';selectedMember=''}
    page=next;
    const isDash=['admin','seller','dashboard'].includes(next);
    $('#dash').hidden=!isDash;
    $('#directory').hidden=next!=='shops';
    $('#shop').hidden=isDash||next==='shops';
    $('#hero').hidden=page!=='browse';
    $('#profile').hidden=!viewed;
    $('#categories').hidden=page!=='browse';
    $('#query').value='';
    $('#sort').value='new';
    category='All items';
    document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===(viewed?'shops':page)));
    history.replaceState(null,'',page==='browse'?'/':'#'+page);
    if(isDash)return dashboard();
    if(page==='shops')return directory();
    if(viewed){
        $('#profile').innerHTML=`<button class="textlink" id="allShops">All shops</button>
            <h1>${esc(viewed.name)}</h1>${viewed.categories?'<small>Sample shop</small>':''}<p>${esc(viewed.description)}</p>`;
        $('#allShops').onclick=()=>go('shops');
    }
    render();
}
function directory(){
    const shops=state.shops.filter(s=>s.active).concat(samples.filter(s=>state.items.some(i=>i.shopId===s.id)));
    $('#directory').innerHTML=`<div class="topline"><h1>Campus shops</h1><button class="primary" id="openStore">${myShop()?'My shop':'Open a shop'}</button></div>
      <input id="findShop" class="form-control" placeholder="Search shops" type="search" aria-label="Search shops"><div class="shopcards"></div>`;
    $('#openStore').onclick=sell;
    function draw(){
        const q=$('#findShop').value.toLowerCase().trim();
        $('.shopcards').innerHTML=shops.filter(s=>(s.name+' '+s.description).toLowerCase().includes(q)).map(s=>{
            const entries=state.items.filter(i=>i.visible&&i.shopId===s.id);
            return `<button class="storecard" data-store="${s.id}"><span class="avatar">${icons.store}</span>
              <strong>${esc(s.name)}</strong><small>${s.categories?'Sample shop · ':''}${entries.length} listing${entries.length===1?'':'s'}</small>
              <p>${esc(s.description)}</p><div class="strip">${entries.slice(0,3).map(i=>`<img ${picture(i)} alt="${esc(i.title)}">`).join('')}</div></button>`;
        }).join('')||`<div class="empty">${q?'No matching shops.':'Be the first to open a shop on campus.'}</div>`;
        document.querySelectorAll('[data-store]').forEach(b=>b.onclick=()=>go('shop/'+b.dataset.store));
        loadPhotos();
    }
    $('#findShop').oninput=draw;
    draw();
}
async function navigate(target){
    try{await refresh();go(target);window.scrollTo(0,0)}catch(e){report(e)}
}
function sell(){
    if(!state.user)return auth('register',sell);
    if(myShop())return navigate('seller');
    editShop();
}
function editShop(){
    const s=myShop();
    openPanel(`<h2 id="dialogtitle">${s?'Edit shop':'Open a shop'}</h2>
      <p>Students will see your shop name and description on the marketplace.</p>
      <form><label>Shop name<input class="form-control" name="name" placeholder="e.g. Hodan Books" required minlength="2" maxlength="60" value="${esc(s?.name)}"></label>
      <label>Description<textarea class="form-control" name="description" rows="3" maxlength="240" placeholder="What do you sell?">${esc(s?.description)}</textarea></label>
      <button class="primary">${s?'Save changes':'Create shop'}</button></form>`);
    bindForm('/shop/','seller');
}

function age(iso) {
    const hours = Math.max(0,Math.floor((Date.now()-Date.parse(iso))/3600000));
    return hours >= 24 ? Math.floor(hours/24)+'d ago' : hours ? hours+'h ago' : 'Just now';
}
// Hosted photos also require the current session, including when cookies are blocked.
const photoUrls = new Map();
function picture(item) {
    if (!state.hosted || item.visible || item.sample) return 'src="'+esc(item.image)+'"';
    return 'data-photo="'+item.id+'"';
}
async function loadPhotos() {
    for (const img of document.querySelectorAll('img[data-photo]')) {
        const id=img.dataset.photo;
        const item=itemById(id);
        if (!item || !img.isConnected) continue;
        try {
            if (!photoUrls.has(id)) {
                const res=await fetch(item.image,{headers:sessionHeaders()});
                if (!res.ok) continue;
                photoUrls.set(id,URL.createObjectURL(await res.blob()));
            }
            img.src=photoUrls.get(id);
            delete img.dataset.photo;
        } catch { /* Keep the descriptive alt text if the transfer fails. */ }
    }
}
function render() {
    const q = $('#query').value.trim().toLowerCase();
    let items = state.items.filter(item => {
        if (!item.visible || (viewed && viewed.id!==item.shopId)) return false;
        if (page === 'saved' && !item.saved) return false;
        if (category !== 'All items' && item.category !== category) return false;
        return [item.title,item.description,item.pickup,item.category,item.seller].join(' ').toLowerCase().includes(q);
    });
    const sort = $('#sort').value;
    if (sort === 'low') items.sort((a,b)=>a.price-b.price);
    if (sort === 'high') items.sort((a,b)=>b.price-a.price);
    if (sort === 'old') items.reverse();
    $('#title').textContent = q ? 'Search results ('+items.length+')' : category==='All items' ? (viewed?'Shop listings':pages[page]) : category;
    document.querySelectorAll('[data-category]').forEach(b => {
        b.classList.toggle('active',b.dataset.category===category);
        b.setAttribute('aria-pressed',b.dataset.category===category);
    });
    $('#grid').innerHTML = items.map(item => `
        <article>
            <div class="cover">
                <img ${picture(item)} alt="${esc(item.title)}">
                <button class="save ${item.saved?'chosen':''}" data-save="${item.id}" aria-label="${item.saved?'Unsave':'Save'} ${esc(item.title)}" aria-pressed="${item.saved}">${icons.heart}</button>
                <span class="tag">${item.sold?'Sold':item.locked?'Reserved':esc(item.condition)}</span>
            </div>
            <div class="line"><button class="item" data-id="${item.id}">${esc(item.title)}</button><span class="price">${price(item)}</span></div>
            <div class="meta">${icons['map-pin']}${esc(item.pickup)} <time>· ${item.sample?'Sample':age(item.date)}</time></div>
        </article>`).join('');
    loadPhotos();
    if (!items.length) {
        const message = {browse:'Try another keyword or category.',saved:'Tap the heart on a listing to save it here.',};
        $('#grid').innerHTML = `<div class="empty"><h2>${page==='browse'?'No matches':'Nothing here yet'}</h2><p>${viewed?'This shop has no active listings.':message[page]}</p>
            <button class="primary" id="reset">${page==='browse'?'Clear filters':'Browse listings'}</button></div>`;
        $('#reset').onclick = () => go('browse');
    }
}
function detail(item) {
    let controls;
    if (item.mine) controls = `<div class="buttons">
        ${item.locked?'<button class="soft" id="orders">View orders</button>':'<button class="soft" id="edit">Edit</button><button class="soft" id="sold">'+(item.sold?'Relist':'Mark as sold')+'</button>'}
        <button class="soft" id="delete">Delete</button></div>`;
    else if (item.sample) controls = '<small>Sample item · Try a practice purchase without sending money.</small><button id="practice" class="primary">Try demo purchase</button>';
    else controls = `${item.locked || item.sold?'<p>Unavailable for new orders</p>':'<button class="primary" id="buy">Request purchase</button>'}
        ${item.whatsapp?'<a class="soft mt-3" target="_blank" rel="noopener noreferrer" href="https://wa.me/'+item.whatsapp.replace(/\D/g,'')+'?text='+encodeURIComponent('Hi, is '+item.title+' still available on CampusConnect?')+'">Contact on WhatsApp</a>':''}`;
    openPanel(`<img ${picture(item)} alt="${esc(item.title)}"><h2 id="dialogtitle">${esc(item.title)}</h2>
        <div class="line"><span class="price">${price(item)}</span><span class="tag">${esc(item.category)} · ${item.sold?'Sold':item.locked?'Reserved':esc(item.condition)}</span></div>
        <p>${esc(item.description)}</p>
        <p class="meta">${icons['map-pin']} Pickup at ${esc(item.pickup)}</p>
        <p class="meta">${icons.store} ${item.shopId?' <button class="textlink" id="storeLink">'+esc(item.seller)+'</button>':esc(item.seller)}</p>${controls}`);
    loadPhotos();
    if ($('#storeLink'))$('#storeLink').onclick=()=>go('shop/'+item.shopId);
    if ($('#practice')) $('#practice').onclick=()=>{
        if(!state.user)return auth('register',()=>{const current=itemById(item.id);if(current)detail(current)});
        const rows=practiceRows();
        if(!rows.some(x=>x.title===item.title)) rows.unshift({title:item.title,price:item.price,date:new Date().toISOString(),buyer:'Demo buyer',seller:'Demo seller',status:'Completed'});
        localStorage.setItem('cc_practice',JSON.stringify(rows));
        dialog.close();go('dashboard');section='Examples';dashboard();
    };
    if ($('#buy')) $('#buy').onclick=()=>{
        function request(){
            const current=itemById(item.id);
            if(!current||current.locked||current.sold||current.mine)return notify('This product is no longer available to buy.');
            confirmAction('Request purchase?',current.title+' · '+price(current)+'. The seller will see your name and email. Arrange payment and pickup with the seller. No money is charged here.','Confirm request','/items/'+item.id+'/buy/','dashboard');
        }
        if(!state.user)return auth('register',request);
        request();
    };
    if (!item.mine) return;
    if ($('#orders')) $('#orders').onclick=()=>{section='Orders';go('seller')};
    if ($('#edit')) $('#edit').onclick = () => editor(item);
    if ($('#sold')) $('#sold').onclick = () => change(item,'sold');
    $('#delete').onclick = () => {
        openPanel(`<h2 id="dialogtitle">Delete listing?</h2><p>This permanently removes “${esc(item.title)}”.</p>
            <button class="danger" id="confirm">Delete listing</button><button class="switch" id="cancel">Cancel</button>`);
        $('#confirm').onclick = () => change(item,'delete');
        $('#cancel').onclick = () => detail(item);
    };
}
async function change(item,action) {
    try {
        if(action==='save'&&!state.user){
            item.saved=!item.saved;
            localStorage.setItem('cc_saved',JSON.stringify(state.items.filter(i=>i.saved).map(i=>i.id)));
            render();
            return notify(item.saved?'Saved on this device':'Removed from saved');
        }
        await post('/items/'+item.id+'/'+action+'/');
        if (action==='save') {
            item.saved = !item.saved;
            render();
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
    if (!state.user) return auth('login',sell);
    const options = (values,selected) => values.map(x=>`<option ${selected===x?'selected':''}>${esc(x)}</option>`).join('');
    openPanel(`<h2 id="dialogtitle">${item.id?'Edit listing':'Sell an item'}</h2>
        <form>
        <label>Item title<input name="title" class="form-control" required maxlength="80" value="${esc(item.title)}"></label>
        <div class="row gx-3"><label class="col-6">Price (USD)<input type="number" name="price" class="form-control" min="0.01" max="999999.99" step="0.01" required value="${esc(item.price)}"></label>
        <label class="col-6">Condition<select class="form-select" name="condition">${options(state.conditions,item.condition)}</select></label></div>
        <label>Category<select class="form-select" name="category">${options(state.categories,item.category)}</select></label>
        <label>Pickup location<input class="form-control" name="pickup" placeholder="e.g. University Library" required maxlength="60" value="${esc(item.pickup)}"></label>
        <label>Description<textarea name="description" class="form-control" required maxlength="1000" rows="2">${esc(item.description)}</textarea></label>
        <label>WhatsApp number<input name="whatsapp" class="form-control" type="tel" required placeholder="+252…" pattern="[+]?[1-9][0-9]{7,14}" value="${esc(item.whatsapp)}"></label>
        <small>Include the country code. Signed-in buyers can see this number.</small>
        <label>Photo ${item.id?'(leave blank to keep)':'(up to 5 MB)'}<input class="form-control" type="file" name="image" accept="image/jpeg,image/png,image/webp" ${item.id?'':'required'}></label>
        <button class="primary">${item.id?'Save changes':'Post listing'}</button></form>`);
    bindForm(item.id?'/items/'+item.id+'/edit/':'/items/new/','seller');
}
function sessionHeaders(){
    const ticket=state.hosted && sessionStorage.getItem('cc_session');
    return {'X-Campus-Request':'1',...(ticket?{'X-CC-Session':ticket}:{})};
}
async function refresh(){
    const res=await fetch('/api/state/',{cache:'no-store',headers:sessionHeaders()});
    const next=await res.json();
    if (!res.ok) throw Error(next.error||'Please try again.');
    const wasSigned=!!state.user;
    state=next;
    if(!state.user) {
        sessionStorage.removeItem('cc_session');
        if(wasSigned)location.replace('/');
    }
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
        <label for="ccPassword">Password</label>
        <div class="pw"><input class="form-control" id="ccPassword" aria-label="Password" name="${signup?'password1':'password'}" autocomplete="${signup?'new':'current'}-password" type="password" required maxlength="128" placeholder="${signup?'At least 8 characters':'Enter your password'}" ${signup?'minlength="8"':''}>
        <button type="button" id="reveal">Show</button></div>
        ${signup?'<label>Confirm password<input type="password" class="form-control" name="password2" autocomplete="new-password" maxlength="128" required placeholder="Repeat your password"></label><small>Use a new password just for CampusConnect.</small>':''}
        <div class="error" role="alert"></div>
        <button class="primary">${signup?'Create account':'Sign in'}</button></form>
        <p class="under">${signup?'Already registered?':'New to CampusConnect?'} <button class="textlink" id="switch">${signup?'Sign in':'Sign up'}</button></p>`;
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
            await post('/account/'+mode+'/',new FormData(event.target));
            await refresh();
            if(!state.user)throw Error('Your session could not be started. Allow site storage and try again.');
            dialog.close();
            header();
            go(resume?page:state.admin?'admin':myShop()?'seller':'dashboard');
            if(resume)resume();
        }catch(e){if($('#entry .error'))$('#entry .error').textContent=e.message;else report(e)}
        finally{button.disabled=false}
    };
}
const when=iso=>new Date(iso).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'});
function practiceRows(){
    const rows=JSON.parse(localStorage.getItem('cc_practice')||'null');
    return rows||[['Scientific Calculator',12,'Student A','Student B'],['Canvas Backpack',18,'Student C','Student D'],['Wireless Headphones',45,'Student E','Student F']].map(([title,price,buyer,seller],i)=>({title,price,buyer,seller,status:'Completed',date:new Date(Date.now()-(i+1)*86400000).toISOString()}));
}
function confirmAction(title, text, label, url, destination){
    openPanel(`<h2 id="dialogtitle">${esc(title)}</h2><p>${esc(text)}</p>
        <button class="primary" id="proceed">${esc(label)}</button><button class="switch" id="cancel">Go back</button>`);
    $('#cancel').onclick=()=>dialog.close();
    $('#proceed').onclick=async event=>{
        const btn=event.currentTarget;btn.disabled=true;
        try {
            await post(url);
            await refresh();
            dialog.close();
            if(destination==='dashboard'&&url.endsWith('/buy/'))section='My orders';
            go(destination);
            notify('Updated successfully');
        }catch(e){report(e);btn.disabled=false}
    };
}
function dashboard(){
    const admin=page==='admin',seller=page==='seller',store=myShop();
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
       ['package','Active listings',entries.filter(i=>i.visible&&!i.locked).length],['arrow-down-up','Pending orders',pending],
       ['check','Items sold',completed.length],['store','Sales value',usd(value(completed))]
    ]:[
       ['heart','Saved items',state.items.filter(i=>i.saved&&i.visible).length],['package','Pending orders',pending],
       ['check','Items bought',completed.length],['store','Total spent',usd(value(completed))]
    ];
    const tabs=admin?['Top sellers','Shops','Accounts','Top buyers','All orders','Listings','Examples']:seller?['Orders','Products','Sales']:['My orders','Purchases','Examples'];
    if(!tabs.includes(section))section=tabs[0];
    const heading=admin?'Admin dashboard':seller?store.name:'Hi, '+state.user;
    const sub=admin?'Marketplace overview':seller?'Seller dashboard':state.email||'Buyer dashboard';
    $('#dash').innerHTML=`<div class="topline"><div><p class="kicker">${esc(sub)}</p><h1>${esc(heading)}</h1></div>
       <div class="tools"><button class="soft" id="reload">Refresh</button>
       ${seller?'<button class="soft" id="editStore">Edit shop</button><button class="soft" id="visit">View shop</button><button class="primary" id="product">Add product</button>':
       admin?'':'<button class="primary" id="manage">'+(store?'Manage shop':'Open a shop')+'</button>'}</div></div>
       <div class="stats">${stats.map(([icon,label,n])=>`<div><span>${icons[icon]}${label}</span><b>${n}</b></div>`).join('')}</div>
       <div class="tabs">${tabs.map(t=>`<button data-tab="${t}" class="${section===t?'on':''}">${t}${['Orders','My orders','All orders'].includes(t)&&pending?' ('+pending+')':''}</button>`).join('')}</div>
       <div id="dataTable"></div>`;
    $('#reload').onclick=()=>navigate(page);
    if(seller){
        $('#editStore').onclick=editShop;
        $('#visit').onclick=()=>go('shop/'+store.id);
        $('#product').onclick=()=>editor();
    }
    if($('#manage'))$('#manage').onclick=sell;
    document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{section=b.dataset.tab;selectedMember='';dashboard()});
    const examples=section==='Examples', buyers=section==='Top buyers', ranked=buyers||section==='Top sellers';
    const users=section==='Accounts',stores=section==='Shops',products=['Products','Listings'].includes(section);
    const people=new Map(state.members.map(m=>[String(m.id),m]));
    const byOwner=new Map(shops.map(s=>[String(s.owner),s]));
    const filtered=selectedMember&&people.get(selectedMember);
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
        if(ranked)rows.sort((a,b)=>b[sortBy]-a[sortBy]||b.count-a.count||b.value-a.value);
    }else if(products)rows=entries;
    else if(examples)rows=practiceRows();
    else rows=(['Purchases','Sales'].includes(section)?completed:orders).filter(d=>!filtered||[d.sellerId,d.buyerId].map(String).includes(selectedMember));
    const tag=(name,cls='')=>`<span class="status ${cls}">${esc(name)}</span>`;
    const button=(label,url,question)=>`<button class="soft" data-act="${url}" data-prompt="${esc(question)}">${label}</button>`;
    const historyBtn=id=>`<button class="soft" data-member="${id}">Orders</button>`;
    function row(r,index){
        let title,caption,more,info,badge,actions='';
        if(ranked){
            title=(index+1)+'. '+(buyers?r.name:r.shop?.name||r.name);
            caption=buyers?r.email:r.name+' · '+r.email;
            more=usd(r.value);info=buyers?'Spent':'Sales value';
            badge=tag(r.count+(buyers?' bought':' sold'),'good');
            actions=historyBtn(r.id);
        }else if(users){
            title=r.name;caption=r.email||'No email';
            more=r.admin?'Administrator':r.shop?'Seller':'Buyer';
            info='Joined '+when(r.date);badge=tag(r.active?'Active':'Suspended',r.active?'good':'');
            actions=historyBtn(r.id);
            if(!r.admin)actions+=button(r.active?'Suspend':'Restore','/members/'+r.id+'/toggle/',(r.active?'Suspend ':'Restore ')+r.email+(r.active?'? Pending orders will be cancelled.':'?'));
        }else if(stores){
            title=r.shop.name;caption=r.name+' · '+r.email;
            more=usd(r.value);info=r.count+' sold · '+entries.filter(i=>i.visible&&i.shopId===r.shop.id).length+' listings';
            badge=tag(r.active?'Open':'Suspended',r.active?'good':'');
            actions=historyBtn(r.id)+`<button class="soft" data-visit="${r.shop.id}">Visit</button>`;
        }else if(products){
            title=r.title;caption=r.seller;more=price(r);info=r.category;
            badge=tag(r.sold?'Sold':!r.visible?'Hidden':r.locked?'Reserved':'Available',r.sold?'':'good');
            actions=`<button class="soft" data-open="${r.id}">${seller?'Manage':'View'}</button>`;
            if(admin)actions+=button('Remove','/items/'+r.id+'/delete/','Remove '+r.title+'? Pending orders will be cancelled.');
        }else{
            title=r.title;
            caption=admin||examples?'Buyer: '+r.buyer+' · Seller: '+r.seller:r.buying?'From '+r.seller:'Buyer: '+r.buyer;
            if(r.contact)caption+=' · '+r.contact;
            more=price(r);info=when(r.date);
            badge=tag(r.status,r.status==='Completed'?'good':r.status==='Pending'?'pending':'');
            if(!examples&&r.status==='Pending'){
                if(r.selling)actions+=button('Complete','/deals/'+r.id+'/complete/','Confirm that you received '+price(r)+' and handed over '+r.title+'? No payment is collected here.');
                actions+=button('Cancel','/deals/'+r.id+'/cancel/','Cancel the order for '+r.title+'?');
                if(itemById(r.listing))actions+=`<button class="textlink" data-open="${r.listing}">View</button>`;
            }
            if(!actions)actions=examples?'Practice':'Order #'+r.id;
        }
        return `<div class="record"><div><strong>${esc(title)}</strong><small>${esc(caption)}</small></div><div><strong>${esc(more)}</strong><small>${esc(info)}</small></div>${badge}<div class="tools">${actions}</div></div>`;
    }
    const search=users||stores||products||admin&&!examples&&!ranked;
    const table=$('#dataTable');
    let hint=examples?'Practice sales on this device · '+usd(value(rows))+' total. Excluded from real sales.':
        ranked?'Ranked by confirmed orders. Practice purchases are excluded.':
        users?'Only admins can see this directory.':stores?'Sales include completed orders only.':
        products?'Select a listing to view details.':'Totals include completed orders only. Payment and pickup are arranged directly.';
    table.innerHTML=`<p class="hint">${hint}</p>${ranked?'<select id="ranking" aria-label="Rank by" class="form-select"><option value="value">Highest total value</option><option value="count">Most items</option></select>':''}
        ${filtered?`<div class="memberView"><strong>${esc(filtered.name)} · ${esc(filtered.email)}</strong><p>Sold ${summary(filtered).sales.length} for ${usd(value(summary(filtered).sales))} · Bought ${summary(filtered).buys.length} for ${usd(value(summary(filtered).buys))}</p><button class="textlink" id="clearMember">See all orders</button></div>`:''}
        ${search?'<input class="form-control" type="search" id="filterUser" aria-label="Filter records" placeholder="Search '+section.toLowerCase()+'">':''}<div class="records"></div>`;
    if(filtered)$('#clearMember').onclick=()=>{selectedMember='';dashboard()};
    if(ranked){
        $('#ranking').value=sortBy;
        $('#ranking').onchange=e=>{sortBy=e.target.value;dashboard()};
    }
    function draw(list){
        const message=list.length!==rows.length?'No matches found.':ranked?'No confirmed sales yet.':stores?'No shops yet.':products?'No products yet.':'No orders yet.';
        $('.records').innerHTML=list.length?list.map(row).join(''):`<div class="empty">${message}
          <div class="mt-3"><button class="soft" id="browseMore">${seller?'Add product':admin?'View examples':'Browse marketplace'}</button></div></div>`;
        if($('#browseMore'))$('#browseMore').onclick=()=>{
            if(seller)return editor();
            if(admin){section='Examples';selectedMember='';return dashboard()}
            go('browse');
        };
        document.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>confirmAction(b.textContent,b.dataset.prompt,b.textContent,b.dataset.act,page));
        document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>detail(itemById(b.dataset.open)));
        document.querySelectorAll('[data-member]').forEach(b=>b.onclick=()=>{selectedMember=b.dataset.member;section='All orders';dashboard()});
        document.querySelectorAll('[data-visit]').forEach(b=>b.onclick=()=>go('shop/'+b.dataset.visit));
    }
    draw(rows);
    if(search)$('#filterUser').oninput=e=>draw(rows.filter(r=>[r.name,r.email,r.shop?.name,r.seller,r.buyer,r.title,r.contact,r.category,r.status].join(' ').toLowerCase().includes(e.target.value.toLowerCase().trim())));
}
function accountPanel(){
    openPanel(`<h2 id="dialogtitle">${esc(state.user)}</h2><p>${esc(state.email)}</p>
       ${state.admin&&!state.hosted?'<a href="/admin/" class="soft">Django admin</a>':''}
       <button id="out" class="soft">${icons['log-out']} Sign out</button>
       ${state.canClaim?'<button class="switch" id="claim">Activate admin access</button>':''}`);
    $('#out').onclick=async()=>{
        try {await post('/account/logout/');sessionStorage.removeItem('cc_session');location.replace('/')}catch(e){report(e)}
    };
    if($('#claim'))$('#claim').onclick=()=>{
        openPanel('<h2 id="dialogtitle">Activate admin access</h2><form><label>One-time owner key<input type="password" name="key" required class="form-control" autocomplete="off"></label><button class="primary">Activate</button></form>');
        bindForm('/account/claim/','admin');
    };
}
async function start(){
    document.querySelectorAll('[data-lucide]').forEach(el=>el.outerHTML=icons[el.dataset.lucide]);

    $('#joinTab').onclick=()=>auth('register');
    const symbols = ['layout-grid','laptop','book-open','pencil-ruler','shirt','lamp','ellipsis'];
    $('#categories').innerHTML = ['All items',...state.categories].map((c,i)=>
        `<button data-category="${esc(c)}">${icons[symbols[i]]}${esc(c)}</button>`).join('');
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{category=b.dataset.category;render()});
    document.querySelectorAll('[data-page]').forEach(b=>b.onclick=async()=>{
        await navigate(b.dataset.page)
    });
    $('#search').onsubmit = event => { event.preventDefault(); render(); $('#title').scrollIntoView({block:'nearest'}); };
    $('#query').oninput = render;
    $('#sort').onchange = render;
    $('#sell').onclick = sell;
    $('#account').onclick = ()=>state.user?accountPanel():auth();
    $('#grid').onclick = event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.id) detail(itemById(button.dataset.id));
        if (button.dataset.save) change(itemById(button.dataset.save),'save');
    };
    if(state.hosted&&sessionStorage.getItem('cc_session')){
        try{await refresh()}catch(e){report(e)}
    }
    const initial=location.hash.slice(1);
    if(['signup','signin'].includes(initial)&&!state.user){
        go('browse');
        return auth(initial==='signup'?'register':'login');
    }
    if(!state.user&&['dashboard','seller','admin'].includes(initial))go('browse');
    go(initial||'browse');
}
start();
