import {createHash} from 'node:crypto';
import {readFileSync as read,writeFileSync as write, readdirSync as list,cpSync as cp,mkdirSync as mkdir} from 'node:fs';
const mime={css:'text/css',js:'text/javascript',webp:'image/webp',woff2:'font/woff2',txt:'text/plain'};
const assets={};
function walk(dir,web='static') {
 for (const f of list(dir,{withFileTypes:true})) {
  const path=dir+'/'+f.name;
  if(f.isDirectory()) walk(path,web+'/'+f.name);
  else assets['/'+web+'/'+f.name]=[mime[path.split('.').pop()],read(path).toString('base64')];
 }
}
walk('../market/static');
const version=createHash('sha256').update(JSON.stringify(assets)).digest('hex').slice(0,16);
const source=read('home.html','utf8').replaceAll('%%BUILD%%',version).replaceAll('https://testserver','%%ORIGIN%%');
const data=JSON.parse(read('samples.json','utf8'));
const keyHash=process.env.CAMPUS_OWNER_SHA256||'';
const html=source.replace(/(<div id="grid" aria-live="polite">)[\s\S]*?(<\/div>\s*<\/section>\s*<\/main>)/,'$1%%GRID%%$2').replace(/(id="initial" type="application\/json">).+?(<\/script>)/,'$1%%DATA%%$2');
mkdir("dist/server",{recursive:true});
cp('drizzle','dist/drizzle',{recursive:true});

write('dist/server/index.js','const ownerHash='+JSON.stringify(keyHash)+', assets='+JSON.stringify(assets)+', html='+JSON.stringify(html)+', sample='+JSON.stringify(data)+';\n'+read('worker.js','utf8'));
