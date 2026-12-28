// Offline, read-only teaching example. Never loads a database or contacts a service.
import { readFileSync, writeFileSync } from 'node:fs';
const read=name=>readFileSync('../market/static/'+name,'utf8');
const src=read('market.js');
const names=['Admin','Ayaan','Sahal','Hodan','Omar','Asha','Samira','Farah'];
const date=i=>new Date(Date.UTC(2026,11,27-i)).toISOString();
const members=names.map((name,id)=>({name,id,email:name.toLowerCase()+'@example.com',date:date(id+10),active:true,admin:id===0}));
const shops=['Campus Tech','Study Corner','Everyday Finds'].map((name,i)=>({id:String(i+1),owner:i+1,name,active:true}));
const deals=[
 [1,4,'Wireless headphones',45],[2,7,'Calculus textbook',22],[3,5,'Canvas backpack',18],
 [1,5,'Scientific calculator',12],[2,6,'Algorithms textbook',25],[2,4,'Drawing set',15],
 [1,6,'Tablet and stylus',210],[3,7,'Steel bottle',10],[2,4,'Writing kit',8],
 [1,7,'USB hub',15],[3,6,'Desk lamp',22]
].map(([sellerId,buyerId,title,price],i)=>({sellerId,buyerId,seller:names[sellerId],buyer:names[buyerId],title,price,id:i+1,status:i<9?'Completed':'Pending',accepted:i===9,date:date(i),pickup:'Campus library'}));
const items=deals.map((d,i)=>({id:i+1,title:d.title,price:d.price,seller:shops[d.sellerId-1].name,shopId:String(d.sellerId),category:'Campus goods',visible:i>=9,sold:i<9,locked:true}));
const state={user:'Admin',admin:true,whatsapp:'demo',items,members,shops,deals};
const css=read('vendor/bootstrap.min.css')+'\n'+read('market.css')+'\n'+read('dashboard.css');
const app=src.slice(src.indexOf('const $ ='),src.indexOf('let state ='))+
  '\nconst state='+JSON.stringify(state)+';\n'+
  src.slice(src.indexOf('const esc ='),src.indexOf('function notify('))+
  'const myShop=()=>null,whatsapp=()=>"",orderChat=()=>"",shareButton=()=>"",practiceRows=()=>state.deals.slice(0,3);\n'+
  'const when=iso=>new Date(iso).toLocaleDateString("en-GB");let page="admin",section="",selectedMember="",sortBy="value";\n'+
  src.slice(src.indexOf('function dashboard()'),src.indexOf('function accountPanel()'))+
  '\nfunction navigate(){section="";selectedMember="";dashboard()} dashboard();';
const html=`<!doctype html><html lang="so"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>CampusConnect | Admin demo</title><style>${css.replace(/url\(vendor\/(jakarta|dmsans)\.woff2\)/g,(_,font)=>'url(data:font/woff2;base64,'+readFileSync('../market/static/vendor/'+font+'.woff2').toString('base64')+')')}
[data-act],[data-open],[data-visit],#browseMore{display:none!important}
.demo{background:#101e3e;padding:22px 0;color:white}.demo b{font-size:1.4rem}.demo span{color:#ff84b3}
.demo p{margin-top:9px}.demo small{display:block;color:#d7e2fa;margin-top:8px}
main{padding-bottom:60px}</style>
<div class="demo"><div class="wrap"><b>Campus<span>Connect</span></b>
<p>Tusaalaha maamulka · Xogta halkan ku jirta waa tijaabo. Waxba kama beddelayso website-kaaga.</p>
<small>Dooro Accounts si aad u aragto dadka diiwaangashan. Guji Orders si aad u aragto iibka iyo iibsiga qofka. Top sellers iyo Top buyers waxay muujiyaan kala sarreynta.</small></div></div>
<main class="wrap" id="market" lang="en"><section id="dash"></section></main><script>${read('vendor/icons.js')}\n${app}</script></html>`;
writeFileSync('admin-demo.html',html);
