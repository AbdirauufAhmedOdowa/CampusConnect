// All private records come from the authenticated state response.
const dayMs = 86400000;
const localDay = (stamp) => new Date(+stamp + 10800000).toISOString().slice(0, 10);
const office = {
  tab: 'Overview',
  metric: 'Active listings',
  unit: 'Daily',
  start: localDay(Date.now() - 29 * dayMs),
  end: localDay(Date.now()),
  filter: {},
  offset: 0,
};
const displayUSD = (n) =>
  '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const sumOrders = (rows) => rows.reduce((s, d) => s + Math.round(100 * Number(d.price)), 0) / 100;
const sameId = (a, b) => String(a) === String(b);
const recordDate = (r) => Date.parse(r.date);
const shortDate = (d) =>
  new Date(d).toLocaleDateString('en-GB', { timeZone: 'Africa/Mogadishu', month: 'short', day: 'numeric' });
const stampText = (date) =>
  date
    ? new Date(date).toLocaleString('en-GB', {
        timeZone: 'Africa/Mogadishu',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';
function listStatus(i) {
  return i.moderation === 'Removed'
    ? 'Removed'
    : i.sold
      ? 'Sold'
      : !i.visible
        ? 'Hidden'
        : i.locked
          ? 'Reserved'
          : 'Active';
}
function selectBox(name, options, value, placeholder = '') {
  return `<select aria-label="${esc(name)}" data-field="${esc(name)}">${placeholder ? `<option value="">${esc(placeholder)}</option>` : ''}${options.map((o) => `<option value="${esc(o)}" ${value === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}
function workspaceData() {
  const people = state.members,
    shops = state.shops,
    items = state.items.filter((i) => !i.sample),
    orders = state.deals;
  const reports = state.reports || [],
    queue = reports
      .filter((r) => ['Open', 'Investigating'].includes(r.status))
      .sort(
        (a, b) =>
          ['High', 'Medium', 'Low'].indexOf(a.severity) - ['High', 'Medium', 'Low'].indexOf(b.severity),
      );
  const reportsFor = new Set(queue.filter((r) => r.kind === 'listing').map((r) => String(r.target)));
  const sellers = new Set(shops.map((s) => String(s.owner))),
    buyers = new Set(orders.map((d) => String(d.buyerId)));
  const users = people.map((u) => ({
    ...u,
    role: [
      u.admin && 'Owner',
      sellers.has(String(u.id)) && 'Seller',
      buyers.has(String(u.id)) && 'Buyer',
    ].filter(Boolean),
    status: u.erased ? 'Anonymized' : !u.active ? 'Suspended' : u.restricted ? 'Restricted' : 'Active',
  }));
  const directory = new Map(users.map((u) => [String(u.id), u]));
  const person = (id) => directory.get(String(id))?.name || String(id);
  const listings = items.map((i) => ({
    ...i,
    status: listStatus(i),
    reported: reportsFor.has(String(i.id)),
  }));
  const stores = shops.map((s) => {
    const sales = orders.filter((d) => sameId(d.sellerId, s.owner)),
      done = sales.filter((d) => d.status === 'Completed');
    return {
      ...s,
      ownerName: person(s.owner),
      count: items.filter((i) => i.shopId === s.id).length,
      orders: sales.length,
      sales: done.length,
      value: sumOrders(done),
      status: s.removed ? 'Removed' : s.active ? 'Active' : 'Suspended',
    };
  });
  const records = {
    Users: users,
    Shops: stores,
    Listings: listings,
    Orders: orders,
    Moderation: reports,
    'Audit log': state.audit || [],
  };
  const tiles = {
    'Active listings': ['Listings', listings.filter((i) => i.status === 'Active'), 'package'],
    'Campus shops': ['Shops', stores, 'store'],
    'Registered users': ['Users', users, 'user-round'],
    'Open reports': ['Moderation', queue, 'message-circle'],
    'Active users': ['Users', users.filter((u) => u.active), 'user-round'],
    Sellers: ['Users', users.filter((u) => u.role.includes('Seller')), 'store'],
    Buyers: ['Users', users.filter((u) => u.role.includes('Buyer')), 'user-round'],
    'All listings': ['Listings', listings, 'package'],
    'Reported listings': ['Listings', listings.filter((i) => i.reported), 'message-circle'],
    Orders: ['Orders', orders, 'package'],
    ...Object.fromEntries(
      stages.map((s) => [s, ['Orders', orders.filter((d) => stage(d) === s), 'package']]),
    ),
    'Completed value': ['Orders', orders.filter((d) => d.status === 'Completed'), 'check'],
  };
  return { records, person, tiles, queue };
}
function range(times = 0) {
  const first = Date.parse(office.start + 'T00:00:00+03:00'),
    last = Date.parse(office.end + 'T00:00:00+03:00') + dayMs;
  return [first + times * (last - first), last + times * (last - first)];
}
function metricDate(label, r) {
  // Before v2 completion timestamps were unavailable. Do not invent them.
  return label === 'Completed value' ? Date.parse(r.closedAt) : recordDate(r);
}
function inRange(label, rows, [first, last]) {
  return rows.filter((r) => metricDate(label, r) >= first && metricDate(label, r) < last);
}
function metricValue(label, rows) {
  return label === 'Completed value' ? sumOrders(rows) : rows.length;
}
function metricText(label, n) {
  return label === 'Completed value' ? displayUSD(n) + ' USD' : String(n);
}
function tileHtml([label, [tab, rows, icon]]) {
  const current = metricValue(label, inRange(label, rows, range())),
    prev = metricValue(label, inRange(label, rows, range(-1)));
  const delta = Math.round((current - prev) * 100) / 100;
  return `<button class="o-tile" data-kpi="${label}"><span>${label}${icons[icon]}</span><b>${metricText(label, metricValue(label, rows))}</b><small>${metricText(label, current)} in range · ${delta > 0 ? '+' : ''}${metricText(label, delta)} vs prior</small></button>`;
}
function chartHtml(data) {
  const { metric, unit } = office,
    category = metric === 'Top categories',
    key = category ? 'All listings' : metric;
  const rows = data.tiles[key][1],
    [start, end] = range();
  const period = (stamp) => {
    const day = localDay(stamp);
    if (unit === 'Monthly') return day.slice(0, 7);
    if (unit === 'Weekly') return localDay(start + Math.floor((stamp - start) / (dayMs * 7)) * dayMs * 7);
    return day;
  };
  const bins = new Map();
  for (let t = start; t < end; t += dayMs) bins.set(period(t), []);
  const eligible = inRange(key, rows, [start, end]);
  for (const row of eligible) bins.get(period(metricDate(key, row))).push(row);
  const buckets = [...bins],
    n = buckets.length;
  const series = category
    ? state.categories
        .map((c) => [c, buckets.map(([, rs]) => rs.filter((r) => r.category === c).length)])
        .sort((a, b) => b[1].reduce((x, y) => x + y, 0) - a[1].reduce((x, y) => x + y, 0))
        .slice(0, 3)
    : [[metric, buckets.map(([, rs]) => metricValue(key, rs))]];
  const colors = ['#11604c', '#e66926', '#4966ab'],
    max = Math.max(1, ...series.flatMap((s) => s[1]));
  const x = (i) => (n === 1 ? 292 : 46 + (i * 510) / (n - 1)),
    y = (v) => 164 - (v / max) * 142;
  const tick = (i) => (unit === 'Monthly' ? buckets[i][0] : shortDate(Date.parse(buckets[i][0])));
  const axes = Array.from(new Set([0, Math.ceil(max / 2), max].filter((v) => v <= max)))
    .map(
      (v) =>
        `<path d="M46 ${y(v)}H556" stroke="#e6ece9"/><text x="39" y="${y(v) + 4}" text-anchor="end">${Number(v.toFixed(2)).toLocaleString('en', { notation: 'compact' })}</text>`,
    )
    .join('');
  const lines = series
    .map(([name, values], k) => {
      const path = values.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join(' ');
      return `${k ? '' : `<path d="${path} L${x(n - 1)} 164 H${x(0)} Z" fill="#e4f2ea" opacity=".8"/>`}
   <path d="${path}" fill="none" stroke="${colors[k]}" stroke-width="2.5"/>
   ${values.map((v, i) => `<circle data-bin="${i}" cx="${x(i)}" cy="${y(v)}" r="${n > 60 ? 1.5 : 3.4}" stroke="white" fill="${colors[k]}"><title>${tick(i)} · ${esc(name)} · ${metricText(key, v)}</title></circle>`).join('')}`;
    })
    .join('');
  const labels = buckets
    .map((_, i) =>
      i % Math.ceil(n / 5) === 0 ? `<text x="${x(i)}" y="187" text-anchor="middle">${tick(i)}</text>` : '',
    )
    .join('');
  return `<section class="o-card o-chart"><div class="o-row"><h2>Marketplace growth</h2>${selectBox('Interval', ['Daily', 'Weekly', 'Monthly'], unit)}</div>
 <div class="o-row">${selectBox('Metric', ['Active listings', 'Registered users', 'Orders', 'Completed value', 'Top categories'], metric)}
 <strong>${metricText(key, category ? series.reduce((sum, [, vs]) => sum + vs.reduce((a, b) => a + b, 0), 0) : metricValue(key, eligible))}</strong></div>
 <p>${metric === 'Active listings' ? 'Currently available items by posting date' : category ? 'Top three categories by new listings' : metric === 'Completed value' ? 'By completion date · excludes undated legacy sales' : 'By creation date'} · EAT</p>
 ${category ? series.map(([name], k) => `<small style="color:${colors[k]}">● ${esc(name)} &nbsp;</small>`).join('') : ''}
 <svg viewBox="0 0 590 202" role="img" aria-label="${metric} by period">${axes}${lines}${labels}</svg>
 <details><summary>View chart data</summary><div class="o-scroll">${buckets.map(([date], i) => `<button data-bin="${i}">${date} · ${series.map(([name, vs]) => esc(name) + ' ' + metricText(key, vs[i])).join(' / ')}</button>`).join('')}</div></details></section>`;
}
const officeTabs = {
  Overview: 'layout-grid',
  Listings: 'package',
  Shops: 'store',
  Users: 'user-round',
  Orders: 'book-open',
  Moderation: 'message-circle',
  Analytics: 'arrow-down-up',
  'Audit log': 'check',
  Settings: 'pencil-ruler',
};
function openOffice(tab, drill = null) {
  Object.assign(office, { tab, filter: {}, offset: 0, drill });
  ownerWorkspace();
  window.scrollTo(0, 0);
}
function ownerWorkspace() {
  if (!state.admin || !hasRole('owner')) return;
  document.title =
    (office.tab === 'Overview' ? 'Owner dashboard' : office.tab + ' · Owner') + ' | CampusConnect';
  const data = workspaceData(),
    { tiles, queue, records } = data,
    { tab } = office;
  const overview = tab === 'Overview',
    analytics = tab === 'Analytics',
    root = $('#office');
  const tilesHtml = Object.entries(tiles).map(tileHtml);
  const datebar = `<div class="o-dates"><label>From<input type="date" id="oFrom" value="${office.start}"></label><label>Through<input type="date" id="oTo" value="${office.end}"></label><button id="lastMonth">Last 30 days</button></div>`;
  const reports = queue
    .slice(0, 4)
    .map(
      (r) =>
        `<button class="o-case" data-inspect="Moderation" data-key="${r.id}"><span>${esc(r.reason)}<small>${esc(r.kind)} · ${age(r.date)}</small></span><i class="o-pill ${r.severity === 'High' ? 'bad' : ''}">${r.severity}</i></button>`,
    )
    .join('');
  const activity = records['Audit log']
    .slice(0, 6)
    .map(
      (r) =>
        `<p class="o-event"><b>${esc(data.person(r.actor))}</b> · ${esc(r.action)} · ${r.kind} #${esc(r.target)} <small>${stampText(r.date)}</small></p>`,
    )
    .join('');
  const queueHtml = `<section class="o-card o-queue"><div class="o-row"><h2>Moderation queue</h2><i class="o-pill">${queue.length} open</i></div><p>Review reports and student requests.</p>${reports || '<p class="o-empty">No reports awaiting review.</p>'}<button class="o-primary" data-section="Moderation">Review moderation queue →</button></section>`;
  root.innerHTML = `<aside><button id="oBrand" class="brand">${$('header .brand').innerHTML}</button><small>OWNER WORKSPACE</small>
 <div class="o-nav">${Object.entries(officeTabs)
   .map(
     ([name, icon]) =>
       `<button data-section="${name}" aria-pressed="${name === tab}">${icons[icon]}${name}${name === 'Moderation' && queue.length ? `<b>${queue.length}</b>` : ''}</button>`,
   )
   .join('')}</div>
 <button id="storefront">${icons['log-out']} Open marketplace</button>
 <button id="oAccount">${icons['user-round']}<span>${esc(state.user)}<small>Owner · Audit logging on</small></span></button></aside>
 <div class="o-main"><div class="o-row"><div><h1>${overview ? 'Owner dashboard' : tab}</h1><p>${overview || analytics ? 'All-time totals · changes compare the selected dates with the previous equal period.' : 'CampusConnect · Marketplace management'}</p></div>
 <div class="o-tools"><button id="reload">Refresh</button><button data-language>${document.documentElement.lang === 'so' ? 'English' : 'Soomaali'}</button></div></div>
 ${
   overview || analytics
     ? `${datebar}<div class="o-tiles">${tilesHtml.slice(0, 4).join('')}</div>
 <div class="o-split">${chartHtml(data)}${queueHtml}</div>
 <details class="o-expand" ${analytics ? 'open' : ''}><summary>All marketplace totals &amp; order statuses</summary><div class="o-tiles">${tilesHtml.slice(4).join('')}</div>
 <p>Active users have enabled accounts. Sellers have shops. Buyers have requested an order. Counts use creation dates except completed value, which uses completion dates. USD reflects handovers recorded by participants. CampusConnect collects no payments.</p></details>`
     : ''
 }
 ${tab === 'Settings' ? settingsHtml() : analytics ? rankings(data) : `<section class="o-card"><div class="o-row"><h2>${overview ? 'Marketplace management' : esc(office.drill?.label || tab)}</h2>${office.drill ? '<button id="oClear">Show all</button>' : ''}</div><div id="oTable"></div></section>`}
 ${overview ? `<section class="o-card"><div class="o-row"><h2>Recent activity</h2><button data-section="Audit log">View audit log →</button></div>${activity || 'No activity yet.'}</section>` : ''}</div>`;
  const activeTab = root.querySelector('.o-nav [aria-pressed=true]');
  if (activeTab && activeTab.parentElement.scrollWidth > activeTab.parentElement.clientWidth)
    activeTab.parentElement.scrollLeft = Math.max(0, activeTab.offsetLeft - 65);
  root.querySelectorAll('[data-section]').forEach((b) => (b.onclick = () => openOffice(b.dataset.section)));
  root
    .querySelectorAll('[data-kpi]')
    .forEach((b) => (b.onclick = () => openOffice(tiles[b.dataset.kpi][0], { label: b.dataset.kpi })));
  $('#oBrand').onclick = $('#storefront').onclick = () => go('browse');
  $('#oAccount').onclick = accountPanel;
  $('#reload').onclick = async (e) => {
    e.currentTarget.disabled = true;
    await syncDashboard(true);
    if ($('#reload')) $('#reload').disabled = false;
  };
  if ($('#oClear')) $('#oClear').onclick = () => openOffice(tab);
  if ($('#oTable')) ownerTable(overview ? 'Listings' : tab, data, overview);
  if (overview || analytics) {
    $('#oFrom').onchange = $('#oTo').onchange = () => {
      const first = $('#oFrom').value,
        last = $('#oTo').value;
      if (!first || !last || first > last || Date.parse(last) - Date.parse(first) > dayMs * 730) {
        notify('Choose a valid period of up to two years.');
        return ownerWorkspace();
      }
      office.start = first;
      office.end = last;
      ownerWorkspace();
    };
    $('#lastMonth').onclick = () => {
      office.start = localDay(Date.now() - 29 * dayMs);
      office.end = localDay(Date.now());
      ownerWorkspace();
    };
    $('[data-field="Interval"]').onchange = (e) => {
      office.unit = e.target.value;
      ownerWorkspace();
    };
    $('[data-field="Metric"]').onchange = (e) => {
      office.metric = e.target.value;
      ownerWorkspace();
    };
    root.querySelectorAll('[data-bin]').forEach(
      (b) =>
        (b.onclick = () => {
          const [first, last] = range(),
            i = Number(b.dataset.bin),
            monthly = office.unit === 'Monthly';
          const width = office.unit === 'Weekly' ? 7 : 1;
          const base = new Date(first + 10800000);
          const boundary = (k) =>
            monthly
              ? Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + k, 1) - 10800000
              : first + k * width * dayMs;
          const label = office.metric === 'Top categories' ? 'All listings' : office.metric;
          const bounds = [Math.max(first, boundary(i)), Math.min(last, boundary(i + 1))];
          const topCategories =
            office.metric === 'Top categories'
              ? state.categories
                  .map((c) => [
                    c,
                    inRange(label, tiles[label][1], [first, last]).filter((r) => r.category === c).length,
                  ])
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3)
                  .map(([c]) => c)
              : null;
          openOffice(tiles[label][0], { label, bounds, topCategories });
        }),
    );
  }
  if (tab === 'Settings') $('#oSecurity').onclick = accountPanel;
}
function settingsHtml() {
  return `<section class="o-card"><h2>Account & security</h2><p>${esc(state.email)} · Owner</p><button id="oSecurity">Password and recovery</button></section>
 <section class="o-card"><h2>Practice shops</h2><p>Sample products and practice orders are excluded from analytics.</p>${samples.map((s) => `<div class="o-row">${s.name}${actionButton('Shops', s.id, state.removedSamples?.includes(s.id) ? 'restore' : 'remove')}</div>`).join('')}</section>`;
}
function rankings(data) {
  return `<section class="o-card"><h2>Completed transactions</h2>${['seller', 'buyer']
    .map((role) => {
      const groups = new Map();
      for (const d of data.tiles.Completed[1]) {
        const id = d[role + 'Id'];
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(d);
      }
      return `<h3>Top ${role}s</h3>${selectBox(role + ' ranking', ['Value', 'Count'], office[role] || 'Value')}${
        [...groups]
          .sort(([, a], [, b]) =>
            office[role] === 'Count' ? b.length - a.length : sumOrders(b) - sumOrders(a),
          )
          .slice(0, 10)
          .map(
            ([id, rows]) =>
              `<button class="o-case" data-inspect="Users" data-key="${id}">${esc(data.person(id))} · ${rows.length} · ${displayUSD(sumOrders(rows))}</button>`,
          )
          .join('') || '<p>No completed orders.</p>'
      }`;
    })
    .join('')}</section>`;
}
document.addEventListener('change', (e) => {
  if (e.target.dataset.field?.endsWith(' ranking')) {
    office[e.target.dataset.field.split(' ')[0]] = e.target.value;
    ownerWorkspace();
  }
});
const resource = { Users: 'user', Shops: 'shop', Listings: 'listing', Orders: 'order', Moderation: 'report' };
function ownerTable(tab, data, compact) {
  const box = $('#oTable'),
    { filter, drill } = office,
    rows = drill ? data.tiles[drill.label][1] : data.records[tab];
  const statuses = {
    Users: ['Active', 'Suspended', 'Restricted', 'Anonymized'],
    Shops: ['Active', 'Removed', 'Suspended'],
    Listings: ['Active', 'Reserved', 'Sold', 'Hidden', 'Reported', 'Removed'],
    Orders: stages,
    Moderation: ['Open', 'Investigating', 'Resolved', 'Dismissed'],
  };
  const facets = { Status: statuses[tab] };
  if (tab === 'Listings') Object.assign(facets, { Category: state.categories, Condition: state.conditions });
  if (tab === 'Users') facets.Role = ['Buyer', 'Seller', 'Owner', 'Verified', 'Unverified'];
  if (tab === 'Users' || tab === 'Listings' || tab === 'Shops')
    facets.Campus = [...new Set(rows.map((r) => r.campus || r.university).filter(Boolean))];
  if (tab === 'Moderation') facets.Severity = ['High', 'Medium', 'Low'];
  const field = (name, type) =>
    `<label>${name}<input type="${type}" data-field="${name}" value="${esc(filter[name])}" ${type === 'number' ? 'min="0" step="0.01"' : ''}></label>`;
  box.innerHTML = `<div class="o-filters">${compact ? ['Listings', 'Shops', 'Users', 'Orders'].map((t) => `<button data-jump="${t}">${t}</button>`).join('') : ''}
 <input type="search" aria-label="Search records" data-field="Search" value="${esc(filter.Search)}" placeholder="Search records">
 ${Object.entries(facets)
   .filter(([, values]) => values)
   .map(([key, values]) => selectBox(key, values, filter[key], 'All · ' + key))
   .join('')}
 ${compact ? '' : field('From', 'date') + field('To', 'date') + (['Listings', 'Orders'].includes(tab) ? field('Min USD', 'number') + field('Max USD', 'number') : '')}
 ${tab === 'Orders' ? '<button id="downloadOrders">Export CSV</button>' : ''}<button id="resetOffice">Reset</button></div>
 <div class="o-results"></div>`;
  box.querySelectorAll('[data-jump]').forEach((b) => (b.onclick = () => openOffice(b.dataset.jump)));
  $('#resetOffice').onclick = () => openOffice(office.tab);
  const draw = () => {
    const filtered = rows.filter((r) => {
      if (drill?.topCategories && !drill.topCategories.includes(r.category)) return false;
      if (drill?.bounds && !inRange(drill.label, [r], drill.bounds).length) return false;
      const status = tab === 'Orders' ? stage(r) : r.status;
      if (filter.Status && (filter.Status === 'Reported' ? !r.reported : status !== filter.Status))
        return false;
      const role = filter.Role;
      if (
        role &&
        (role === 'Verified' ? !r.verified : role === 'Unverified' ? r.verified : !r.role.includes(role))
      )
        return false;
      if (filter.Campus && filter.Campus !== (r.campus || r.university)) return false;
      if (
        (filter.Category && filter.Category !== r.category) ||
        (filter.Condition && filter.Condition !== r.condition) ||
        (filter.Severity && filter.Severity !== r.severity)
      )
        return false;
      if (
        (filter['Min USD'] && +r.price < +filter['Min USD']) ||
        (filter['Max USD'] && +r.price > +filter['Max USD'])
      )
        return false;
      if (filter.From || filter.To) {
        if (!r.date) return false;
        const day = localDay(recordDate(r));
        if ((filter.From && day < filter.From) || (filter.To && day > filter.To)) return false;
      }
      return (
        !filter.Search ||
        [
          ...Object.values(r),
          data.person(r.actor),
          data.person(r.reporter),
          data.person(data.records.Shops.find((s) => s.id === r.shopId)?.owner),
        ]
          .join(' ')
          .toLowerCase()
          .includes(filter.Search.toLowerCase().trim())
      );
    });
    const size = compact ? 4 : 15;
    if (office.offset >= filtered.length) office.offset = 0;
    const start = office.offset,
      subset = filtered.slice(start, start + size);
    const labels = {
      Listings: ['Listing', 'Shop / category', 'Status'],
      Users: ['User', 'University / role', 'Status'],
      Shops: ['Shop', 'Inventory / sales', 'Status'],
      Orders: ['Item / amount', 'Buyer → seller', 'Status'],
      Moderation: ['Reason / reporter', 'Subject / age', 'Status'],
      'Audit log': ['Action / actor', 'Affected record', 'Reason'],
    }[tab];
    $('.o-results').innerHTML =
      `<div class="o-overflow"><table><thead><tr>${labels.map((s) => `<th>${s}</th>`).join('')}<th>Actions</th></tr></thead><tbody>${subset
        .map((r) => {
          let main,
            sub,
            description,
            info,
            status = r.status;
          if (tab === 'Listings') {
            main = r.title;
            sub = price(r) + ' · #' + r.id;
            description = r.seller;
            info = [r.category, r.condition, r.campus].filter(Boolean).join(' · ');
            if (r.reported) status += ' · Reported';
          }
          if (tab === 'Users') {
            main = r.name;
            sub = r.email;
            description = r.university || '—';
            info = r.role.join(' · ') + (r.verified ? ' · Verified' : '');
          }
          if (tab === 'Shops') {
            main = r.name;
            sub = r.ownerName;
            description = r.count + ' listings · ' + r.orders + ' orders';
            info = r.sales + ' completed · ' + displayUSD(r.value);
          }
          if (tab === 'Orders') {
            main = r.title;
            sub = '#' + r.id + ' · ' + price(r);
            description = r.buyer + ' → ' + r.seller;
            info = stampText(r.date);
            status = stage(r);
          }
          if (tab === 'Moderation') {
            main = r.reason;
            sub = r.severity + ' · ' + data.person(r.reporter);
            description =
              r.kind +
              ' · ' +
              (['user', 'support'].includes(r.kind) ? data.person(r.target) : '#' + r.target);
            info = age(r.date);
          }
          if (tab === 'Audit log') {
            main = r.action;
            sub = data.person(r.actor) + ' · ' + r.actor;
            description = r.kind + ' #' + r.target;
            info = stampText(r.date);
            status = r.reason;
          }
          return `<tr><td><b>${esc(main)}</b><small>${esc(sub)}</small></td><td>${esc(description)}<small>${esc(info)}</small></td><td>${tab === 'Audit log' ? esc(status) : `<i class="o-pill ${/Removed|Suspended|Reported|Cancelled/.test(status) ? 'bad' : ''}">${esc(status)}</i>`}</td><td>${inspectLink(tab, r.id, 'Details')}</td></tr>`;
        })
        .join('')}</tbody></table></div>${subset.length ? '' : '<p class="o-empty">No matching records.</p>'}
  <div class="o-row"><small role="status">${subset.length ? start + 1 : 0}–${start + subset.length} of ${filtered.length}${tab === 'Orders' ? ' · Completed value ' + displayUSD(sumOrders(filtered.filter((d) => d.status === 'Completed'))) : ''}</small><div class="o-tools"><button id="oPrev" ${start ? '' : 'disabled'}>Previous</button><button id="oNext" ${start + size >= filtered.length ? 'disabled' : ''}>Next</button></div></div>`;
    $('#oPrev').onclick = () => {
      office.offset -= size;
      draw();
    };
    $('#oNext').onclick = () => {
      office.offset += size;
      draw();
    };
    if ($('#downloadOrders')) {
      $('#downloadOrders').disabled = !filtered.length;
      $('#downloadOrders').onclick = () => downloadOrders(filtered);
    }
  };
  box.querySelectorAll('[data-field]').forEach(
    (f) =>
      (f.oninput = () => {
        filter[f.dataset.field] = f.value;
        office.offset = 0;
        draw();
      }),
  );
  draw();
}
function inspectLink(tab, id, label) {
  return `<button class="o-link" data-inspect="${tab}" data-key="${esc(id)}">${esc(label)}</button>`;
}
const actionLabels = {
  verify: 'Verify student',
  unverify: 'Revoke verification',
  suspend: 'Suspend account',
  reactivate: 'Reactivate account',
  restrict: 'Suspend selling',
  allow: 'Restore selling',
  anonymize: 'Anonymize account',
  remove: 'Remove',
  hide: 'Hide',
  restore: 'Restore',
  cancel: 'Cancel order',
  investigate: 'Investigate',
  resolve: 'Resolve',
  dismiss: 'Dismiss',
};
function actionButton(tab, id, action) {
  return `<button class="${['remove', 'cancel', 'restrict', 'suspend', 'anonymize'].includes(action) ? 'danger' : 'soft'}" data-moderate="${action}" data-kind="${tab}" data-key="${esc(id)}">${actionLabels[action]}</button>`;
}
function timeline(d) {
  const until =
    d.status === 'Pending'
      ? d.accepted
        ? Date.parse(d.acceptedAt || d.legacyWindow) + 3 * dayMs
        : Date.parse(d.legacyWindow || d.date) + dayMs
      : null;
  return `<div class="o-timeline">${[
    ['Requested', d.date],
    ['Accepted', d.acceptedAt],
    [d.status, d.closedAt],
    ['Receipt confirmed', d.received],
    ['Expires', until],
  ]
    .filter(([, t]) => t)
    .map(([s, t]) => `<p><b>${s}</b> · ${stampText(t)}</p>`)
    .join('')}</div>`;
}
function inspect(tab, key) {
  const { records, person } = workspaceData(),
    r = records[tab]?.find((row) => sameId(row.id, key));
  if (!r) return notify('This record is unavailable.');
  const buttons = (...actions) =>
    actions
      .filter(Boolean)
      .map((a) => actionButton(tab, key, a))
      .join('');
  const related = (name, kind, rows) =>
    `<h3>${name} · ${rows.length}</h3>${rows.map((x) => inspectLink(kind, x.id, '#' + x.id + ' ' + x.title + ' · ' + price(x) + ' · ' + stage(x))).join(' ')}`;
  let body = '',
    actions = '';
  if (tab === 'Users' || tab === 'Shops') {
    const u = tab === 'Users' ? r : records.Users.find((u) => sameId(u.id, r.owner)),
      shop = records.Shops.find((s) => sameId(s.owner, u?.id));
    if (!u) return notify('Account unavailable.');
    body = `<p>${esc(r.name)} · ${r.status} · ${stampText(r.date)}</p><p>${tab === 'Users' ? esc(u.email) + ' · ' + esc(u.university) + ' · ' + (u.verified ? 'Verified' : 'Unverified') : inspectLink('Users', u.id, u.name) + ' · ' + esc(r.campus)}</p>`;
    if (shop)
      body +=
        `<p>${inspectLink('Shops', shop.id, shop.name)} · ${esc(shop.description)}</p>` +
        related(
          'Inventory',
          'Listings',
          records.Listings.filter((i) => i.shopId === shop.id),
        );
    body += related(
      'Seller orders',
      'Orders',
      records.Orders.filter((d) => sameId(d.sellerId, u.id)),
    );
    if (tab === 'Users')
      body += related(
        'Buyer orders',
        'Orders',
        records.Orders.filter((d) => sameId(d.buyerId, u.id)),
      );
    if (!u.erased) {
      if (tab === 'Users' && !u.admin)
        actions = buttons(
          u.verified ? 'unverify' : u.university && 'verify',
          u.active ? 'suspend' : 'reactivate',
          u.restricted ? 'allow' : 'restrict',
          'anonymize',
        );
      if (tab === 'Shops')
        actions =
          buttons(r.removed ? 'restore' : 'remove') +
          (u.admin ? '' : actionButton('Users', u.id, u.restricted ? 'allow' : 'restrict'));
    }
  }
  if (tab === 'Listings') {
    body = `<h3>${esc(r.title)} · ${price(r)}</h3><div class="o-photos">${gallery(r)}</div><p>${esc(r.description)}</p>
  <p>${esc([r.condition, r.category, r.campus, r.pickup, r.status].join(' · '))}</p>${inspectLink('Shops', r.shopId, r.seller)}`;
    actions = buttons(r.moderation === 'Active' ? 'hide' : 'restore', r.moderation !== 'Removed' && 'remove');
  }
  if (tab === 'Orders') {
    const receiptLines = r.receipt ? records.Orders.filter((line) => line.receipt === r.receipt) : [r];
    body = `<h3>${esc(r.title)} · ${price(r)} USD</h3><p>${inspectLink('Users', r.buyerId, r.buyer)} → ${inspectLink('Users', r.sellerId, r.seller)}</p>
  <p>${stage(r)} · ${esc(r.pickup)}</p>${timeline(r)}<p>Order receipt · ${esc(r.receipt || 'order-' + r.id)} · line #${r.id}</p><div>${receiptLines.map((line) => inspectLink('Orders', line.id, line.title + ' · ' + stage(line) + ' · ' + price(line))).join(' ')}<p>Total · ${money(total(receiptLines))} USD</p></div><small>Payment is arranged separately. This record does not confirm payment.</small>`;
    if (r.status === 'Pending') actions = buttons('cancel');
  }
  if (tab === 'Moderation') {
    body = `<h3>${r.severity} · ${r.status}</h3><p>${esc(r.reason)}</p><p>Reporter ${inspectLink('Users', r.reporter, person(r.reporter))}</p>${inspectLink(r.kind === 'listing' ? 'Listings' : 'Users', r.target, 'Inspect ' + r.kind + ' #' + r.target)}`;
    if (['Open', 'Investigating'].includes(r.status))
      actions = buttons(r.status === 'Open' && 'investigate', 'resolve', 'dismiss');
  }
  if (tab === 'Audit log')
    body = `<p>${esc(person(r.actor))} · ${esc(r.actor)} · ${stampText(r.date)}</p><h3>${esc(r.action)}</h3><p>${esc(r.reason)}</p>${inspectLink(
      Object.keys(resource).find((k) => resource[k] === r.kind),
      r.target,
      r.kind + ' #' + r.target,
    )}`;
  const history = records['Audit log'].filter((a) => a.kind === resource[tab] && sameId(a.target, key));
  openPanel(
    `<div class="o-detail"><h2 id="dialogtitle">${tab} · #${esc(key)}</h2>${body}<div class="buttons">${actions}</div>${history.map((a) => `<p>${esc(a.action)} · ${esc(a.reason)}<small>${esc(person(a.actor))} · ${stampText(a.date)}</small></p>`).join('')}</div>`,
  );
  loadPhotos();
}
function confirmModeration(tab, key, action) {
  const data = workspaceData(),
    record = data.records[tab].find((r) => sameId(r.id, key)) || samples.find((s) => s.id === key);
  if (!record) return;
  const label = actionLabels[action];
  const warning =
    action === 'anonymize'
      ? 'Irreversible. Removes profile, shop and listing details, revokes access and cancels open orders. Order history, reports and audit records remain.'
      : action === 'verify'
        ? 'Check current student ID in person against this account and university. Do not record the ID number.'
        : ['hide', 'remove', 'suspend', 'restrict'].includes(action)
          ? 'Affected listings will be hidden and open reservations cancelled. Completed orders are retained.'
          : action === 'cancel'
            ? 'This will close the order and release eligible inventory.'
            : 'Cancelled orders stay closed. Each action is audited.';
  openPanel(`<h2 id="dialogtitle">${label}?</h2><p>${esc(record.name || record.title || record.reason)} · ${esc(record.university || '#' + key)}</p><p>${warning}</p>
 <form><label>Reason for audit log<textarea class="form-control" name="reason" required minlength="5" maxlength="500"></textarea></label>
 ${action === 'anonymize' ? '<label>Type ANONYMIZE<input name="confirm" required pattern="ANONYMIZE" class="form-control"></label>' : ''}
 <button id="proceed" class="primary">Confirm · ${label}</button><button type="button" class="switch" id="cancel">Go back</button></form>`);
  $('#cancel').onclick = () => dialog.close();
  $('#panel form').onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    f.set('university', record.university || '');
    $('#proceed').disabled = true;
    try {
      await post('/manage/' + resource[tab] + '/' + key + '/' + action + '/', f);
      await refresh();
      dialog.close();
      if (page === 'admin') ownerWorkspace();
      else go('owner/shops');
      notify('Action recorded');
    } catch (err) {
      report(err);
      if ($('#proceed')) $('#proceed').disabled = false;
    }
  };
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !state.admin) return;
  const { inspect: tab, key, moderate, kind } = b.dataset;
  if (tab) inspect(tab, key);
  if (moderate) confirmModeration(kind, key, moderate);
});
function gallery(item) {
  return Array.from(
    { length: 1 + Number(item.extra || 0) },
    (_, i) => `<img ${picture(item, i)} alt="${esc(item.title)} · ${i + 1}">`,
  ).join('');
}
function facetBar() {
  const campuses = [
    ...new Set(
      state.items
        .filter((i) => i.visible)
        .map((i) => i.campus)
        .filter(Boolean),
    ),
  ].sort();
  $('#facets').innerHTML =
    selectBox('University', campuses, '', 'All universities') +
    selectBox('Condition', state.conditions, '', 'All conditions') +
    selectBox(
      'Availability',
      ['Available', 'Reserved', 'Practice only', 'Live only'],
      '',
      'All availability',
    ) +
    selectBox('Verification', ['Verified'], '', 'All sellers') +
    '<input aria-label="Minimum price" placeholder="Min USD" type="number" min="0" step=".01" data-field="Min"><input aria-label="Maximum price" placeholder="Max USD" type="number" min="0" step=".01" data-field="Max"><button id="clearFacets">Reset</button>';
  $('#facets').oninput = () => render('reorder');
  $('#clearFacets').onclick = () => {
    facetBar();
    render('reorder');
  };
}
function matchesFacets(i, f) {
  return (
    (!f.University || i.campus === f.University) &&
    (!f.Condition || i.condition === f.Condition) &&
    (!f.Min || Number(i.price) >= +f.Min) &&
    (!f.Max || Number(i.price) <= +f.Max) &&
    (!f.Verification || i.verified) &&
    (!f.Availability ||
      {
        Available: !i.locked && !i.sample,
        Reserved: i.locked,
        'Practice only': i.sample,
        'Live only': !i.sample,
      }[f.Availability])
  );
}
function complaint(kind, target) {
  if (!state.user) return auth('login', () => complaint(kind, target));
  openPanel(`<h2 id="dialogtitle">${kind === 'support' ? 'Contact support' : kind === 'listing' ? 'Report listing' : 'Report user'}</h2>
 <p>Describe the issue without including private documents or passwords. The marketplace owner reviews reports.</p>
 <form><input type="hidden" name="kind" value="${esc(kind)}"><input type="hidden" name="target" value="${esc(target)}">
 <label>Severity<select class="form-select" name="severity"><option value="Low">Low</option><option selected value="Medium">Medium</option><option value="High">High</option></select></label>
 <label>Reason<textarea class="form-control" name="reason" required minlength="8" maxlength="500"></textarea></label>
 <button class="primary">Submit report</button></form>`);
  bindForm('/report/', page);
}
function recovery(issue = false) {
  openPanel(`<h2 id="dialogtitle">${issue ? 'Create recovery code' : 'Recover account'}</h2>
 <p>${issue ? 'Store this single-use code privately. A new code replaces the previous one.' : 'Use your saved code to set a new password. All sessions will end.'}</p>
 <form>${issue ? '<input type="hidden" name="action" value="issue">' : '<label>Email address<input class="form-control" required type="email" name="email"></label><label>Recovery code<input class="form-control" required name="code" autocomplete="off"></label>'}
 <label>${issue ? 'Current password' : 'New password'}<input class="form-control" required type="password" name="password" maxlength="128" minlength="${issue ? 1 : 12}"></label>
 <button class="primary">Continue</button></form>`);
  $('#panel form').onsubmit = async (e) => {
    e.preventDefault();
    const b = e.target.querySelector('button');
    b.disabled = true;
    try {
      const result = await post('/recover/', new FormData(e.target));
      if (issue)
        openPanel(
          `<div class="policy"><h2 id="dialogtitle">Save your recovery code</h2><code>${esc(result.code)}</code></div>`,
        );
      else {
        auth('login');
        notify('Password updated');
      }
    } catch (err) {
      report(err);
      b.disabled = false;
    }
  };
}
function helpPanel() {
  const rules = [
    [
      'Community rules',
      'Use your own account. Describe wear honestly, keep reservations current and meet in a busy public campus location. Never share passwords or send a deposit.',
    ],
    [
      'Prohibited products',
      'No weapons, drugs, medicines, stolen goods, counterfeit goods, exam answers, personal documents or unsafe products. Report suspicious items from the listing.',
    ],
    [
      'Terms',
      'List only items you own and can transfer. A request holds one real item for 24 hours. Acceptance starts a 72-hour pickup window. Either participant can cancel before completion. Payments are arranged directly. Receipts record orders only.',
    ],
    [
      'Privacy',
      'Your shop, campus, listing details and photos are public. The owner reviews accounts, reports and transactions. Open orders share participant names and WhatsApp numbers. Optional shop chat shares your number with signed-in users. Orders and audit records are kept after account closure. Request profile anonymization through support.',
    ],
    [
      'Student verification',
      'Save your university in Account. Show current student ID to the marketplace owner in person. Never upload a photo of your ID. Changing university clears verification.',
    ],
    [
      'Support',
      'Use Contact support for account issues or a verification request. Track report status under Account. Use the report button on an order to report the other participant.',
    ],
  ];
  openPanel(
    `<div class="policy"><h2 id="dialogtitle">Help & policies</h2>${rules.map(([title, body]) => `<h3>${title}</h3><p>${body}</p>`).join('')}<button class="primary" data-report="support">Contact support</button></div>`,
  );
}
function reportButton(kind, id, title = 'Report user') {
  return `<button class="textlink" data-report="${kind}" data-key="${esc(id)}">${title}</button>`;
}
function notifications() {
  const updates = state.deals
    .filter((d) => d.buying || d.selling)
    .map((d) => ({
      id: d.id,
      date: d.received || d.closedAt || d.acceptedAt || d.date,
      text: d.title + ' · ' + (d.received ? 'Receipt confirmed' : stage(d)),
    }))
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  openPanel(
    `<h2 id="dialogtitle">Notifications</h2>${updates.map((u) => `<p><button data-timeline="${u.id}" class="textlink">#${u.id} ${esc(u.text)}</button> · ${stampText(u.date)}</p>`).join('') || '<p>No order updates yet.</p>'}<h3>My reports</h3>${(state.tickets || []).map((r) => `<p>#${r.id} · ${r.status} · ${esc(r.reason)}</p>`).join('')}`,
  );
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const ds = b.dataset;
  if (ds.report) complaint(ds.report, ds.key || '');
  if (ds.help !== undefined) helpPanel();
  if (ds.recover !== undefined) recovery(!!state.user);
  if (ds.notifications !== undefined) notifications();
  if (ds.timeline) {
    const d = state.deals.find((d) => sameId(d.id, ds.timeline) && (d.selling || d.buying));
    if (!d) return;
    openPanel(
      `<h2 id="dialogtitle">#${d.id} · ${esc(d.title)}</h2><p>${stage(d)} · ${price(d)} · ${esc(d.pickup)}</p>${timeline(d)}<p>Arrange payment at pickup. CampusConnect collects no payments.</p>${orderChat(d)}${reportButton('order', d.id)}`,
    );
  }
});
