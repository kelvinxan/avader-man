const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const repo=path.resolve(__dirname,'..'),out=path.join(repo,'build/sequence-import');fs.mkdirSync(out,{recursive:true});
const temp=fs.mkdtempSync(path.join(out,'case-'));
const crcTable=Uint32Array.from({length:256},(_,v)=>{for(let i=0;i<8;i++)v=(v&1)?0xedb88320^(v>>>1):v>>>1;return v>>>0;});
function png(color,width=8){
 function chunk(type,data){const bytes=Buffer.concat([Buffer.from(type),data]);let crc=0xffffffff;for(const v of bytes)crc=crcTable[(crc^v)&255]^(crc>>>8);const result=Buffer.alloc(data.length+12);result.writeUInt32BE(data.length);bytes.copy(result,4);result.writeUInt32BE((crc^0xffffffff)>>>0,result.length-4);return result;}
 const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(8,4);header[8]=8;header[9]=6;
 const pixels=Buffer.alloc((width*4+1)*8);for(let row=0;row<8;row++)for(let col=0;col<width;col++)pixels.set([...color,255],row*(width*4+1)+col*4+1);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
}
function folder(name,files){const dir=path.join(temp,name);fs.mkdirSync(dir);files.forEach(([name,color,width])=>fs.writeFileSync(path.join(dir,name),png(color,width)));return dir;}
const idle=folder('待机',[['角色2026_10.png',[255,0,0]],['角色2026_01.png',[0,255,0]],['角色2026_02.png',[0,0,255]]]);
fs.writeFileSync(path.join(idle,'readme.txt'),'ignore');fs.mkdirSync(path.join(idle,'nested'));fs.writeFileSync(path.join(idle,'nested/ignored.png'),png([1,2,3]));
const speaking=folder('讲述',[['场景02_帧01.png',[255,255,0]],['场景01_帧02.png',[0,255,255]]]);
const invalid=folder('尺寸不一致',[['x01.png',[0,0,0]],['x02.png',[0,0,0],16]]);
const duplicates=folder('编号重复',[['动作01.png',[1,2,3]],['动作1.png',[3,2,1]],['动作03.png',[2,3,1]]]);
const serverScript=`import sys,shutil
from pathlib import Path
sys.path.insert(0,str(Path(sys.argv[1])/'avatar-basic'))
import server,chapters,management
root=Path(sys.argv[2])/'app';root.mkdir();shutil.copytree(Path(sys.argv[1])/'avatar-basic/static',root/'static')
server.ROOT=root;server.DATA=root/'data';server.AUDIO=server.DATA/'audio';server.MEDIA=server.DATA/'media'
server.AUDIO.mkdir(parents=True);server.MEDIA.mkdir(parents=True)
server.VOICES=[dict(name='Microsoft Aria',culture='en-US')]
chapters.configure(root,lambda p:None,lambda key:None);management.configure(root,chapters,lambda p:None)
chapters.action(dict(action='create',title='Folder import verification'))
http=server.LocalHTTPServer(('127.0.0.1',0),server.Handler)
print(http.server_address[1],flush=True);http.serve_forever()`;
(async()=>{
 const child=spawn('python',['-u','-c',serverScript,repo,temp]);let browser;
 child.stderr.on('data',data=>fs.appendFileSync(path.join(temp,'server.log'),data));
 try{
  const port=await new Promise((resolve,reject)=>{let data='';const timeout=setTimeout(()=>reject(Error('test server startup timed out')),15000);child.on('error',reject);child.on('exit',code=>{if(!data)reject(Error('test server exited '+code));});child.stdout.on('data',chunk=>{data+=chunk;if(data.includes('\n')){clearTimeout(timeout);resolve(Number(data.split('\n')[0]));}});});
  const base='http://127.0.0.1:'+port;browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.waitForFunction(()=>project?.id);await page.locator('#autoSaveInterface').uncheck();await page.locator('#openCharacterDrawer').click();await page.locator('#characterMode').selectOption('sequence');
  assert(await page.locator('#sequenceFolderFields').isVisible());assert(!(await page.locator('#characterZipRow').isVisible()));
  await page.locator('#importCharacter').click();await page.waitForFunction(()=>document.querySelector('#sequenceStatus').textContent.includes('请先选择'));
  await page.waitForFunction(()=>!document.querySelector('#sequenceFolderFields').disabled);
  await page.locator('#sequence-idle-folder').setInputFiles(invalid);await page.waitForFunction(()=>document.querySelector('#sequenceGroups').textContent.includes('尺寸不一致'));assert.equal(await page.evaluate(()=>sequenceGroups.get('idle').frames.length),0);
  await page.locator('#sequence-idle-folder').setInputFiles(idle);await page.waitForFunction(()=>sequenceGroups.get('idle').frames.length===3&&!sequenceGroups.get('idle').loading);
  assert.equal(await page.evaluate(()=>sequenceGroups.get('idle').inferred.slot),1);
  const names=()=>page.evaluate(()=>sequenceGroups.get('idle').frames.map(f=>f.file.name));
  assert.deepEqual(await names(),['角色2026_01.png','角色2026_02.png','角色2026_10.png']);
  assert.match(await page.locator('.sequence-warning').first().innerText(),/已忽略2/);
  await page.locator('.sequence-reverse').first().click();assert.deepEqual(await names(),['角色2026_10.png','角色2026_02.png','角色2026_01.png']);
  await page.locator('.sequence-group details summary').first().click();
  await page.getByRole('button',{name:'角色2026_01.png 上移',exact:true}).click();assert.deepEqual(await names(),['角色2026_10.png','角色2026_01.png','角色2026_02.png']);
  await page.locator('.sequence-list').first().locator('li').first().dragTo(page.locator('.sequence-list').first().locator('li').last());assert.deepEqual(await names(),['角色2026_01.png','角色2026_02.png','角色2026_10.png']);
  await page.locator('#sequence-speaking-folder').setInputFiles(speaking);await page.waitForFunction(()=>sequenceGroups.get('speaking').frames.length===2&&!sequenceGroups.get('speaking').loading);
  assert.match(await page.locator('.sequence-warning').nth(1).innerText(),/规则不唯一/);
  await page.getByLabel('讲述动画排序依据',{exact:true}).selectOption('number-1');
  assert.equal(await page.evaluate(()=>sequenceGroups.get('speaking').frames[0].file.name),'场景02_帧01.png');
  await page.getByLabel('待机动画帧率',{exact:true}).fill('10');await page.getByLabel('讲述动画帧率',{exact:true}).fill('15');
  await page.locator('.sequence-play').first().click();const initial=await page.locator('.sequence-thumbnails').first().locator('img').nth(2).getAttribute('src');await page.waitForFunction(src=>document.querySelector('.sequence-thumbnails img[alt="动画预览"]').src!==src,initial);await page.locator('.sequence-play').first().click();
  await page.locator('#characterName').fill('自动导入测试');await page.locator('#importCharacter').click();await page.waitForFunction(()=>document.querySelector('#sequenceStatus').textContent.includes('导入完成'));
  const state=await page.evaluate(()=>({id:project.id,character:project.character,data:characterView.data,dirty}));assert(state.character&&state.data.mode==='sequence'&&state.dirty);
  const before=await (await page.request.get(base+'/api/project?id='+state.id)).json();assert(!before.character,'manual-save preference must preserve unsaved binding');
  const download=await Promise.all([page.waitForEvent('download'),page.locator('#sequenceDownload').click()]);const zipPath=path.join(temp,'generated.zip');await download[0].saveAs(zipPath);
  const check=spawnSync('python',['-c',`import sys,zipfile,json
from pathlib import Path
with zipfile.ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None
 m=json.loads(z.read('manifest.json'));assert m['states']['idle']['fps']==10;assert m['states']['speaking']['fps']==15
 assert z.read('idle/frame_0001.png')==(Path(sys.argv[2])/'角色2026_01.png').read_bytes()
 assert z.read('speaking/frame_0001.png')==(Path(sys.argv[3])/'场景02_帧01.png').read_bytes()
print('ZIP CRC, manifest and confirmed frame order verified')`,zipPath,idle,speaking],{encoding:'utf8'});assert.equal(check.status,0,check.stderr);
  await page.locator('#characterDrawer').screenshot({path:path.join(out,'folders-desktop.png')});
  await page.locator('#closeCharacterDrawer').click();await page.locator('#saveAll').click();await page.waitForFunction(()=>!dirty&&!busy);
  const saved=await (await page.request.get(base+'/api/project?id='+state.id)).json();assert.equal(saved.character,state.character);
  await page.reload();await page.waitForFunction(()=>characterView.data?.name==='自动导入测试');await page.locator('#openCharacterDrawer').click();await page.locator('#characterMode').selectOption('sequence');
  await page.locator('#sequence-idle-folder').setInputFiles(duplicates);await page.waitForFunction(()=>sequenceGroups.get('idle').frames.length===3);
  assert.match(await page.locator('.sequence-warning').first().innerText(),/编号重复/);assert.match(await page.locator('.sequence-warning').first().innerText(),/编号有间隔/);
  await page.locator('#sequenceSource').selectOption('zip');assert(await page.locator('#characterZipRow').isVisible());await page.locator('#characterZip').setInputFiles(zipPath);await page.locator('#importCharacter').click();await page.waitForFunction(()=>document.querySelector('#sequenceStatus').textContent.includes('导入完成'));
  await page.setViewportSize({width:390,height:844});await page.locator('#sequenceSource').selectOption('folders');await page.locator('#characterDrawer').screenshot({path:path.join(out,'folders-mobile.png')});assert(await page.evaluate(()=>document.querySelector('#characterDrawer').scrollWidth<=document.querySelector('#characterDrawer').clientWidth));
  assert.deepEqual(errors,[]);console.log(JSON.stringify({pass:true,checks:['directory selection','natural numeric inference','ambiguous numbering','duplicate/gapped numbers','reverse and move','drag reorder','animation preview','invalid dimensions','real ZIP import','ZIP CRC and order','manual-save isolation','reload persistence','existing ZIP import','mobile layout'],output:temp}));
 }finally{if(browser)await browser.close();child.kill();}
})().catch(error=>{console.error(error);process.exitCode=1;});
