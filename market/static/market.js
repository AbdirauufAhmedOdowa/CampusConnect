const $ = selector => document.querySelector(selector);
const state = JSON.parse($('#initial').textContent);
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
    const token = document.cookie.split('; ').find(c => c.startsWith('csrftoken='))?.split('=')[1];
    const response = await fetch(url, {
        method:'POST', body:data, headers:{'X-CSRFToken':token || ''}
    });
    if (!response.headers.get('Content-Type')?.includes('application/json'))
        throw new Error('Refresh the page and try again.');
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    return result;
}

function go(next) {
    if (next !== 'browse' && !state.user) return auth('login',next);
    page = next;
    category = 'All items';
    $('#query').value = '';
    $('#sort').value = 'new';
    $('#hero').hidden = page !== 'browse';
    $('#categories').hidden = page !== 'browse';
    document.querySelectorAll('[data-page]').forEach(b => b.classList.toggle('active',b.dataset.page===page));
    render();
}
function age(iso) {
    const hours = Math.max(0,Math.floor((Date.now()-Date.parse(iso))/3600000));
    return hours >= 24 ? Math.floor(hours/24)+'d ago' : hours ? hours+'h ago' : 'Just now';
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
                <img src="${esc(item.image)}" alt="${esc(item.title)}">
                <button class="save ${item.saved?'chosen':''}" data-save="${item.id}" aria-label="${item.saved?'Unsave':'Save'} ${esc(item.title)}" aria-pressed="${item.saved}">${icons.heart}</button>
                <span class="tag">${item.sold?'Sold':esc(item.condition)}</span>
            </div>
            <div class="line"><button class="item" data-id="${item.id}">${esc(item.title)}</button><span class="price">${price(item)}</span></div>
            <div class="meta">${icons['map-pin']}${esc(item.pickup)} <time>· ${item.sample?'Sample':age(item.date)}</time></div>
        </article>`).join('');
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
        <button class="soft" id="edit">Edit</button><button class="soft" id="sold">${item.sold?'Relist':'Mark as sold'}</button>
        <button class="soft" id="delete">Delete</button></div>`;
    else if (item.sample || (state.user && !item.whatsapp)) controls = '<small>Sample listing for the class demo. No seller to contact.</small>';
    else if (!state.user) controls = '<button class="primary" id="contact">Log in to contact seller</button>';
    else controls = `<a class="primary" target="_blank" rel="noopener noreferrer" href="https://wa.me/${item.whatsapp.replace(/\D/g,'')}?text=${encodeURIComponent('Hi, is '+item.title+' still available on CampusConnect?')}">${icons['message-circle']} Contact on WhatsApp</a>`;
    openPanel(`<img src="${esc(item.image)}" alt="${esc(item.title)}"><h2 id="dialogtitle">${esc(item.title)}</h2>
        <div class="line"><span class="price">${price(item)}</span><span class="tag">${esc(item.category)} · ${item.sold?'Sold':esc(item.condition)}</span></div>
        <p>${esc(item.description)}</p>
        <p class="meta">${icons['map-pin']} Pickup at ${esc(item.pickup)}</p>
        <p class="meta">${icons['user-round']} ${esc(item.seller)}</p>${controls}`);
    if ($('#contact')) $('#contact').onclick = () => auth('login','item'+item.id);
    if (!item.mine) return;
    $('#edit').onclick = () => editor(item);
    $('#sold').onclick = () => change(item,'sold');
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
    if (dialog.open) $('.error').textContent = error.message;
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
function auth(action='login',destination='browse') {
    const isNew = action==='register';
    const title = isNew?'Create account':'Log in';
    openPanel(`<h2 id="dialogtitle">${title}</h2>
        <form><label>Username<input class="form-control" required name="username" autocomplete="username" maxlength="150"></label>
        <label>Password<input class="form-control" required name="password${isNew?'1':''}" type="password" autocomplete="${isNew?'new':'current'}-password"></label>
        ${isNew?'<small>Use at least 8 characters. Avoid common passwords.</small><label>Confirm password<input class="form-control" required name="password2" type="password" autocomplete="new-password"></label>':''}
        <button class="primary">${title}</button></form>
        <button class="switch" id="switch">${isNew?'Already registered? Log in':'New here? Create account'}</button>`);
    $('#switch').onclick = () => auth(isNew?'login':'register',destination);
    bindForm('/account/'+action+'/',destination);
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
function start() {
    document.querySelectorAll('[data-lucide]').forEach(el=>el.outerHTML=icons[el.dataset.lucide]);
    const symbols = ['layout-grid','laptop','book-open','pencil-ruler','shirt','lamp','ellipsis'];
    $('#categories').innerHTML = ['All items',...state.categories].map((c,i)=>
        `<button data-category="${esc(c)}">${icons[symbols[i]]}${esc(c)}</button>`).join('');
    document.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{category=b.dataset.category;render()});
    document.querySelectorAll('[data-page]').forEach(b=>b.onclick=()=>go(b.dataset.page));
    $('#search').onsubmit = event => { event.preventDefault(); render(); $('#title').scrollIntoView({block:'nearest'}); };
    $('#query').oninput = render;
    $('#sort').onchange = render;
    $('#sell').onclick = () => editor();
    $('#account').textContent = state.user?'Account':'Log in';
    $('#account').onclick = () => {
        if (!state.user) return auth();
        openPanel(`<h2 id="dialogtitle">${esc(state.user)}</h2><button id="out" class="soft">${icons['log-out']} Log out</button>`);
        $('#out').onclick = async () => {
            try { await post('/account/logout/'); location.replace('/'); }
            catch(error) { report(error); }
        };
    };
    $('#grid').onclick = event => {
        const button = event.target.closest('button');
        if (!button) return;
        if (button.dataset.id) detail(itemById(button.dataset.id));
        if (button.dataset.save) state.user?change(itemById(button.dataset.save),'save'):auth('login','save'+button.dataset.save);
    };
    const target = location.hash.slice(1);
    history.replaceState(null,'',location.pathname);
    go(Object.hasOwn(pages,target)?target:'browse');
    if (target==='sell') editor();
    if (target.startsWith('item') && itemById(target.slice(4))) detail(itemById(target.slice(4)));
    if (state.user && target.startsWith('save') && itemById(target.slice(4)) && !itemById(target.slice(4)).saved) change(itemById(target.slice(4)),'save');
}
start();
