const $ = selector => document.querySelector(selector);
let state = JSON.parse($('#initial').textContent);
const dialog = $('dialog');
const panel = $('#panel');
const pages = {browse:'Latest listings',saved:'Saved items',mine:'My listings'};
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

function go(next) {
    if (!state.user) return auth();
    if (next==='admin' && !state.admin) next='dashboard';
    const isDash = next==='dashboard' || next==='admin';
    $('#dash').hidden = !isDash;
    $('#shop').hidden = isDash;
    if (page!==next) section=next==='admin'?'Members':'Orders';
    history.replaceState(null,'','#'+next);
    page = next;
    category = 'All items';
    $('#query').value = '';
    $('#sort').value = 'new';
    $('#hero').hidden = page !== 'browse';
    $('#categories').hidden = page !== 'browse';
    document.querySelectorAll('[data-page]').forEach(b => b.classList.toggle('active',b.dataset.page===page));
    if (isDash) dashboard(); else render();
}
function age(iso) {
    const hours = Math.max(0,Math.floor((Date.now()-Date.parse(iso))/3600000));
    return hours >= 24 ? Math.floor(hours/24)+'d ago' : hours ? hours+'h ago' : 'Just now';
}
// Hosted photos also require the current session, including when cookies are blocked.
const photoUrls = new Map();
function picture(item) {
    if (!state.hosted || item.sample) return 'src="'+esc(item.image)+'"';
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
        if (page === 'mine' ? !item.mine : item.sold) return false;
        if (page === 'saved' && !item.saved) return false;
        if (category !== 'All items' && item.category !== category) return false;
        return [item.title,item.description,item.pickup,item.category].join(' ').toLowerCase().includes(q);
    });
    const sort = $('#sort').value;
    if (sort === 'low') items.sort((a,b)=>a.price-b.price);
    if (sort === 'high') items.sort((a,b)=>b.price-a.price);
    if (sort === 'old') items.reverse();
    $('#title').textContent = q ? 'Search results ('+items.length+')' : category==='All items' ? pages[page] : category;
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
        const message = {browse:'Try another keyword or category.',saved:'Tap the heart on a listing to save it here.',mine:'Post something you no longer use.'};
        $('#grid').innerHTML = `<div class="empty"><h2>${page==='browse'?'No matches':'Nothing here yet'}</h2><p>${message[page]}</p>
            <button class="primary" id="reset">${page==='mine'?'Sell an item':page==='browse'?'Clear filters':'Browse listings'}</button></div>`;
        $('#reset').onclick = () => page==='mine'?editor():go('browse');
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
        <p class="meta">${icons['user-round']} ${esc(item.seller)}</p>${controls}`);
    loadPhotos();
    if ($('#practice')) $('#practice').onclick=()=>{
        const rows=practiceRows();
        if(!rows.some(x=>x.title===item.title)) rows.unshift({title:item.title,price:item.price,date:new Date().toISOString(),buyer:'Demo buyer',seller:'Demo seller',status:'Completed'});
        localStorage.setItem('cc_practice',JSON.stringify(rows));
        dialog.close();go('dashboard');section='Examples';dashboard();
    };
    if ($('#buy')) $('#buy').onclick=()=>confirmAction('Request purchase?',item.title+' · '+price(item)+'. Arrange payment and pickup directly with the seller. No money is charged here.','Confirm request','/items/'+item.id+'/buy/','dashboard');
    if (!item.mine) return;
    if ($('#orders')) $('#orders').onclick=()=>{dialog.close();go('dashboard')};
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
        await post('/items/'+item.id+'/'+action+'/');
        if (action==='save') {
            item.saved = !item.saved;
            render();
            notify(item.saved?'Saved to your list':'Removed from saved');
        } else {
            location.hash='mine';
            location.reload();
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
            location.hash = destination;
            location.reload();
        } catch(error) {
            report(error);
            submit.disabled = false;
        }
    };
}
function editor(item={}) {
    if (!state.user) return auth('login','sell');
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
    bindForm(item.id?'/items/'+item.id+'/edit/':'/items/new/','mine');
}
let section='Orders';
function sessionHeaders(){
    const ticket=state.hosted && sessionStorage.getItem('cc_session');
    return {'X-Campus-Request':'1',...(ticket?{'X-CC-Session':ticket}:{})};
}
async function refresh(){
    const res=await fetch('/api/state/',{cache:'no-store',headers:sessionHeaders()});
    const next=await res.json();
    if (!res.ok) throw Error(next.error||'Please try again.');
    state=next;
    if(!state.user) {
        sessionStorage.removeItem('cc_session');
        if(!document.body.classList.contains('guest')) location.replace('/');
    }
}
function auth(mode='login'){
    const signup=mode==='register';
    history.replaceState(null,'',signup?'#signup':'#signin');
    document.body.classList.add('guest');
    $('#entry').innerHTML=`
        <h2>${signup?'Create your account':'Welcome back'}</h2>
        <p>${signup?'Join the CampusConnect student marketplace.':'Sign in to your CampusConnect account.'}</p>
        <form>
        ${signup?'<label>Full name<input class="form-control" name="name" autocomplete="name" minlength="2" maxlength="60" required placeholder="Your name"></label>':''}
        <label>Email address<input type="email" class="form-control" name="email" autocomplete="email" maxlength="150" required placeholder="you@example.com"></label>
        <label>Password</label>
        <div class="pw"><input class="form-control" aria-label="Password" name="${signup?'password1':'password'}" autocomplete="${signup?'new':'current'}-password" type="password" required maxlength="128" placeholder="${signup?'At least 8 characters':'Enter your password'}" ${signup?'minlength="8"':''}>
        <button type="button" id="reveal">Show</button></div>
        ${signup?'<label>Confirm password<input type="password" class="form-control" name="password2" autocomplete="new-password" maxlength="128" required placeholder="Repeat your password"></label><small>Use a new password just for CampusConnect.</small>':''}
        <div class="error" role="alert"></div>
        <button class="primary">${signup?'Create account':'Sign in'}</button></form>
        <p class="under">${signup?'Already registered?':'New to CampusConnect?'} <button class="textlink" id="switch">${signup?'Sign in':'Sign up'}</button></p>`;
    $('#switch').onclick=()=>auth(signup?'login':'register');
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
            $('#entry').replaceChildren();
            enter(state.admin?'admin':'dashboard');
        }catch(e){$('#entry .error').textContent=e.message;}
        finally{button.disabled=false}
    };
}
function enter(target){
    document.body.classList.remove('guest');
    $('[data-page="admin"]').hidden=!state.admin;
    $('#account').textContent='Account';
    $('#entry').replaceChildren();
    go(['dashboard','admin','browse','mine','saved'].includes(target)?target:'dashboard');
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
            go(destination);
            notify('Updated successfully');
        }catch(e){report(e);btn.disabled=false}
    };
}
function dashboard(){
    const admin=page==='admin'&&state.admin;
    const listings=state.items.filter(i=>!i.sample&&(admin||i.mine));
    const orders=state.deals.filter(d=>admin||d.buying||d.selling);
    const completed=orders.filter(d=>d.status==='Completed');
    const sales=completed.filter(d=>admin||d.selling);
    const total=sales.reduce((sum,d)=>sum+Number(d.price),0);
    const stats=admin?[['user-round','Members',state.members.length],['package','Active items',listings.filter(i=>!i.sold).length],['check','Sales',sales.length],['store','Sales value',price({price:total})]]:
        [['package','My listings',listings.length],['store','Purchased',completed.filter(d=>d.buying).length],['check','Sales',sales.length],['arrow-down-up','Sales value',price({price:total})]];
    const tabs=admin?['Members','All orders','Listings','Examples']:['Orders','Purchases','Sales','Examples'];
    if(!tabs.includes(section))section=tabs[0];
    const upcoming=orders.filter(d=>d.status==='Pending').length;
    $('#dash').innerHTML=`
        <div class="topline"><h1>${admin?'Admin dashboard':'Hi, '+esc(state.user)}</h1>
        <button class="soft" id="reload">Refresh</button></div>
        <p class="sub">${admin?'Manage members, listings and purchase requests.':esc(state.email)||'My dashboard'} · ${upcoming} pending ${upcoming===1?'order':'orders'}</p>
        <div class="stats">${stats.map(([icon,label,n])=>`<div><span>${icons[icon]}${label}</span><b>${n}</b></div>`).join('')}</div>
        <div class="tabs">${tabs.map(t=>`<button data-tab="${t}" class="${section===t?'on':''}">${t}</button>`).join('')}</div>
        <div id="dataTable"></div>`;
    $('#reload').onclick=async()=>{try{await refresh();go(page)}catch(e){report(e)}};
    document.querySelectorAll('[data-tab]').forEach(btn=>btn.onclick=()=>{section=btn.dataset.tab;dashboard()});
    const examples=section==='Examples';
    const users=admin&&section==='Members';
    const products=admin&&section==='Listings';
    const rows=users?state.members:products?listings:examples?practiceRows():orders.filter(d=>section==='Purchases'?d.buying:section==='Sales'?d.selling:true);
    const button=(label,url,question)=>`<button class="soft" data-act="${url}" data-prompt="${esc(question)}">${label}</button>`;
    const tag=(name,cls)=>`<span class="status ${cls}">${esc(name)}</span>`;
    function row(r){
        let title,caption,more,info,badge,actions='';
        if(users){
            title=r.name;caption=r.email||'No email';more=r.admin?'Administrator':'Student';info='Joined '+when(r.date);
            badge=tag(r.active?'Active':'Suspended',r.active?'good':'');
            if(!r.admin) actions=button(r.active?'Suspend':'Restore','/members/'+r.id+'/toggle/',(r.active?'Suspend ':'Restore ')+r.email+(r.active?'? Pending orders will be cancelled.':'?'));
        }else if(products){
            title=r.title;caption=r.seller;more=price(r);info=r.category;
            badge=tag(r.sold?'Sold':r.locked?'Reserved':'Available',r.sold?'':'good');
            actions=button('Remove','/items/'+r.id+'/delete/','Remove '+r.title+'? Pending orders will be cancelled.');
        }else{
            title=r.title;caption=admin||examples?'Buyer: '+r.buyer+' · Seller: '+r.seller:r.buying?'From '+r.seller:'To '+r.buyer;
            more=price(r);info=when(r.date);badge=tag(r.status,r.status==='Completed'?'good':r.status==='Pending'?'pending':'');
            if(!examples&&r.status==='Pending'){
                if(r.selling)actions+=button('Complete','/deals/'+r.id+'/complete/','Confirm that you received '+price(r)+' and handed over '+r.title+'? No payment is collected here.');
                actions+=button('Cancel','/deals/'+r.id+'/cancel/','Cancel the order for '+r.title+'?');
            }
            if(!examples&&itemById(r.listing)&&r.status==='Pending')actions+='<button class="textlink" data-open="'+r.listing+'">View</button>';
            if(!actions)actions=examples?'Practice':r.buying?'Purchase':r.selling?'Sale':'Order #'+r.id;
        }
        return `<div class="record"><div><strong>${esc(title)}</strong><small>${esc(caption)}</small></div><div><strong>${esc(more)}</strong><small>${esc(info)}</small></div>${badge}<div class="tools">${actions}</div></div>`;
    }
    $('#dataTable').innerHTML=examples?'<p class="hint">Practice sales on this device · '+price({price:rows.reduce((sum,r)=>sum+Number(r.price),0)})+' total. Excluded from real sales.</p>':users?'<input class="form-control" type="search" id="filterUser" aria-label="Find a member" placeholder="Search by name or email">':'<p class="hint">Sales value includes confirmed orders only. Payments are arranged directly.</p>';
    $('#dataTable').insertAdjacentHTML('beforeend','<div class="records"></div>');
    function draw(list){
        $('.records').innerHTML=list.length?list.map(row).join(''):`<div class="empty">${users?'No matching members.':products?'No student listings yet.':'No orders here yet.'}<div class="mt-3"><button class="soft" id="browseMore">Browse marketplace</button></div></div>`;
        if($('#browseMore')) $('#browseMore').onclick=()=>go('browse');
        document.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>confirmAction(b.textContent,b.dataset.prompt,b.textContent,b.dataset.act,page));
        document.querySelectorAll('[data-open]').forEach(b=>b.onclick=()=>detail(itemById(b.dataset.open)));
    }
    draw(rows);
    if(users) $('#filterUser').oninput=e=>draw(rows.filter(r=>(r.name+' '+r.email).toLowerCase().includes(e.target.value.toLowerCase())));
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
    $('#signTab').onclick=()=>auth('login');
    $('#joinTab').onclick=()=>auth('register');
    const symbols = ['layout-grid','laptop','book-open','pencil-ruler','shirt','lamp','ellipsis'];
    $('#categories').innerHTML = ['All items',...state.categories].map((c,i)=>
        `<button data-category="${esc(c)}">${icons[symbols[i]]}${esc(c)}</button>`).join('');
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{category=b.dataset.category;render()});
    document.querySelectorAll('[data-page]').forEach(b=>b.onclick=async()=>{
        try{await refresh();go(b.dataset.page)}catch(e){report(e)}
    });
    $('#search').onsubmit = event => { event.preventDefault(); render(); $('#title').scrollIntoView({block:'nearest'}); };
    $('#query').oninput = render;
    $('#sort').onchange = render;
    $('#sell').onclick = () => editor();
    $('#account').onclick = accountPanel;
    $('#grid').onclick = event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.id) detail(itemById(button.dataset.id));
        if (button.dataset.save) change(itemById(button.dataset.save),'save');
    };
    if(state.hosted) {
        try{await refresh()}catch(e){report(e)}
    }
    if(!state.user)return auth(location.hash==='#signup'?'register':'login');
    enter(location.hash.slice(1)||(state.admin?'admin':'dashboard'));
}
start();
