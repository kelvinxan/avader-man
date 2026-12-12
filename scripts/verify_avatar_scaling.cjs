const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../avatar-basic/static'),out=path.resolve(__dirname,'../build/avatar-scaling');fs.mkdirSync(out,{recursive:true});
const project=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../packaging/demo-project.json'),'utf8'));
Object.assign(project.settings,{plate_color:'#14231b',avatar_y:0,bubble_x:85,bubble_y:0});Object.assign(project,{ready:1,total:1,character:null});
project.chapters[0].segments=[{id:'segment',text:'Scale verification',audio:'/test.wav',paragraph_id:'p-1'},{id:'segment-2',text:'Second paragraph',audio:'/test.wav',paragraph_id:'p-2'}];project.chapters[1].segments=[{id:'segment-3',text:'Other chapter',audio:'/test.wav',paragraph_id:'p-3'}];
const testAudio=Buffer.alloc(44+3200);testAudio.write('RIFF');testAudio.writeUInt32LE(testAudio.length-8,4);testAudio.write('WAVEfmt ',8);testAudio.writeUInt32LE(16,16);testAudio.writeUInt16LE(1,20);testAudio.writeUInt16LE(1,22);testAudio.writeUInt32LE(8000,24);testAudio.writeUInt32LE(16000,28);testAudio.writeUInt16LE(2,32);testAudio.writeUInt16LE(16,34);testAudio.write('data',36);testAudio.writeUInt32LE(3200,40);
let videoImports=null,videoRoot=null,slowAssets=false;
const character=fs.readFileSync(path.join(root,'character-player.js'),'utf8');
function playerHtml(settings,offline=false,videoVariant=null){return fs.readFileSync(path.join(root,'player.html'),'utf8').replace('/*CHARACTER_PLAYER*/',character).replace('/*STORY_DATA*/null',JSON.stringify({...project,settings,avatar:'/avatar.svg',character_data:videoVariant?videoImports[videoVariant][offline?'offline':'online']:null,offline}));}
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome',args:['--autoplay-policy=no-user-gesture-required']});
 const errors=[],measurements=[];
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.addInitScript(()=>{
   window.__fallbackFrames=0;window.__loadingFrames=0;
   const custom=new URL(location.href).searchParams.has('video')||new URL(location.href).searchParams.has('expectCustom');
   function sample(){if(custom){const host=document.querySelector('#avatar,#miniAvatar');if(host&&getComputedStyle(host).visibility==='hidden')window.__loadingFrames++;for(const img of document.querySelectorAll('#avatar img,#miniAvatar img,img#miniAvatar,img#avatar'))if(img.src.endsWith('/avatar.svg')&&!img.hidden&&getComputedStyle(img).visibility==='visible'&&getComputedStyle(img).display!=='none')window.__fallbackFrames++;}requestAnimationFrame(sample);}requestAnimationFrame(sample);
  });
  await page.route('http://avatar.test/**',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(p==='/test.wav')return route.fulfill({contentType:'audio/wav',body:testAudio});
   if(p==='/api/config')return route.fulfill({json:{display_name:'Scale verification',version:'4.0.0-dev.test',voices:[{name:'Microsoft Aria',culture:'en-US'}]}});
   if(p==='/api/projects')return route.fulfill({json:[project]});
   if(p==='/api/project')return route.fulfill({json:project});
   if(p==='/api/characters'){if(slowAssets)await new Promise(r=>setTimeout(r,200));return route.fulfill({json:videoImports.poster.online});}
   if(p==='/api/jobs')return route.fulfill({json:[]});
   if(p==='/api/qa/status')return route.fulfill({json:{available:false}});
   if(p==='/api/story'){const data=route.request().postDataJSON();if(data.action==='save')Object.assign(project,data.project,{revision:project.revision+1});return route.fulfill({json:project});}
   if(p==='/player'||p==='/offline')return route.fulfill({contentType:'text/html',body:playerHtml({...project.settings,avatar_size:Number(u.searchParams.get('size')??project.settings.avatar_size),avatar_x:Number(u.searchParams.get('x')??project.settings.avatar_x),avatar_y:Number(u.searchParams.get('y')??project.settings.avatar_y)},p==='/offline',u.searchParams.get('video')||(project.character?'poster':null))});
   if(p.startsWith('/characters/')&&videoRoot){if(slowAssets)await new Promise(r=>setTimeout(r,300));return route.fulfill({path:path.join(videoRoot,'data',p.slice(1))});}
   const file=path.join(root,p==='/'?'story.html':p==='/qa'?'qa.html':p.slice(1));
   if(fs.existsSync(file))return route.fulfill({path:file});return route.fulfill({status:404,body:'not found'});
  });
  const rect=async selector=>page.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,w:r.width,h:r.height};});
  async function compare(label,selector,apply,media='img'){
   const ready=()=>page.locator(selector+' '+media).evaluate(el=>el.tagName==='IMG'?el.decode():el.readyState>=1?undefined:new Promise(resolve=>el.addEventListener('loadedmetadata',resolve,{once:true})));
   const mediaSelector=selector+' '+media;
   await apply(80);await ready();const base=await rect(mediaSelector);
   for(const size of [30,120,200,300,80]){
    await apply(size);await ready();const actual=await rect(mediaSelector);
    measurements.push({label,size,dx:actual.x-base.x,dy:actual.y-base.y});
    assert(Math.abs(actual.x-base.x)<0.6&&Math.abs(actual.y-base.y)<0.6,`${label} size=${size}: center moved (${actual.x-base.x}, ${actual.y-base.y})px`);
    assert(Math.abs(actual.w/base.w-size/80)<0.01,`${label}: incorrect scale`);
   }
  }
  await page.goto('http://avatar.test/');await page.waitForFunction(()=>project?.id&&document.querySelector('#miniAvatar img')?.complete);
  await page.locator('#autoSaveInterface').uncheck();
  for(const [x,y] of [[50,0],[25,15],[80,-20]]){
   await page.evaluate(([x,y])=>{project.settings.avatar_x=x;project.settings.avatar_y=y;preview();},[x,y]);
   await compare(`editor ${x}/${y}`,'#miniAvatar',async size=>{await page.locator('#avatar_size').fill(String(size));await page.locator('#avatar_size').dispatchEvent('input');});
  }
  const editorSize=async size=>{await page.locator('#avatar_size').fill(String(size));await page.locator('#avatar_size').dispatchEvent('input');};
  for(const [width,height] of [[120,240],[240,120]]){
   await page.evaluate(async ([width,height])=>{
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="0" y="0" width="100%" height="100%" fill="#e5a64a"/><circle cx="${width/2}" cy="${height/2}" r="12" fill="red"/></svg>`;
    const src='data:image/svg+xml;base64,'+btoa(svg);
    await characterView.bind({mode:'gif',states:{idle:{frames:[src]},speaking:{frames:[src]}},poster:src});
   },[width,height]);
   await compare(`custom image ${width}x${height}`,'#miniAvatar',editorSize);
  }
  const recorded=await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=120;canvas.height=200;const ctx=canvas.getContext('2d');ctx.fillStyle='orange';ctx.fillRect(0,0,120,200);ctx.fillStyle='red';ctx.fillRect(50,90,20,20);
   const stream=canvas.captureStream(5),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
   recorder.ondataavailable=e=>chunks.push(e.data);const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.start();await new Promise(resolve=>setTimeout(resolve,400));recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
   const src=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));});
   // Recorded WebM has no finite duration metadata; use it directly to test the real video renderer.
   characterView.image.hidden=true;characterView.video.hidden=false;characterView.video.src=src;await characterView.video.play();
   return {video:src,png:canvas.toDataURL('image/png')};
  });
  // Add finite duration metadata to the recorded WebM so the normal importer/decoder can validate it.
  const raw=Buffer.from(recorded.video.split(',')[1],'base64'),info=raw.indexOf(Buffer.from([0x15,0x49,0xa9,0x66]));assert(info>=0);
  const pos=info+4;let n=1;while(!(raw[pos]&(1<<(8-n))))n++;
  let count=raw[pos]&((1<<(8-n))-1);for(let i=1;i<n;i++)count=count*256+raw[pos+i];
  const duration=Buffer.alloc(11);duration.set([0x44,0x89,0x88]);duration.writeDoubleBE(400,3);
  const sizeBytes=Buffer.alloc(n);let newSize=BigInt(count+11);for(let i=n-1;i>=0;i--){sizeBytes[i]=Number(newSize&255n);newSize>>=8n;}sizeBytes[0]|=1<<(8-n);
  const finite=Buffer.concat([raw.subarray(0,pos),sizeBytes,raw.subarray(pos+n,pos+n+count),duration,raw.subarray(pos+n+count)]);
  videoRoot=fs.mkdtempSync(path.join(out,'import-'));
  const payload={mode:'video',name:'Video layout fixture',idle:{name:'idle.webm',data:finite.toString('base64')},speaking:{name:'speaking.webm',data:finite.toString('base64')},poster:{name:'poster.png',data:recorded.png.split(',')[1]}};
  fs.writeFileSync(path.join(path.dirname(videoRoot),'poster-fixture.json'),JSON.stringify({png:recorded.png.split(',')[1]}));
  const imported=require('node:child_process').spawnSync('python',['-c',`import sys,json;from pathlib import Path;import characters
p=json.load(sys.stdin);root=Path(sys.argv[1]);result={}
for key in ('poster','noPoster'):
 if key=='noPoster':p.pop('poster',None)
 r=characters.import_json(root,p);result[key]={'online':r['character'],'offline':characters.load(root,r['id'],offline=True)}
gif='R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw=='
r=characters.import_json(root,dict(mode='gif',name='GIF without poster',idle=dict(name='idle.gif',data=gif),speaking=dict(name='speaking.gif',data=gif)))
result['gifNoPoster']={'online':r['character'],'offline':characters.load(root,r['id'],offline=True)}
import base64
png=base64.b64decode(json.load(open(root.parent/'poster-fixture.json'))['png'])
r=characters.store(root,'sequence','Sequence without poster',{s:dict(frames=[('.png',png)],fps=12) for s in ('idle','speaking')})
result['sequenceNoPoster']={'online':r['character'],'offline':characters.load(root,r['id'],offline=True)}
print(json.dumps(result))`,videoRoot],{cwd:path.resolve(root,'..'),input:JSON.stringify(payload),encoding:'utf8'});
  assert.equal(imported.status,0,imported.stderr);videoImports=JSON.parse(imported.stdout);
  await compare('custom video speaking','#miniAvatar',editorSize,'video');
  await page.evaluate(()=>characterView.bind(null));
  for(const size of [80,300]){await editorSize(size);await page.locator('#miniScene').screenshot({path:path.join(out,`editor-${size}.png`)});}
  await page.setViewportSize({width:390,height:844});await compare('mobile editor','#miniAvatar',editorSize);await page.setViewportSize({width:1440,height:1000});

  for(const surface of ['player','offline','embedded'])for(const [x,y] of [[50,0],[25,15]])await compare(`${surface} ${x}/${y}`,'#avatar',async size=>{await page.goto(`http://avatar.test/${surface==='embedded'?'player':surface}?embedded=${surface==='embedded'?1:0}&size=${size}&x=${x}&y=${y}`);});
  const videoChecks=[];
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}]){
   await page.setViewportSize(viewport);
   for(const surface of ['player','offline','embedded'])for(const variant of ['poster','noPoster'])for(const size of [80,300]){
    slowAssets=surface==='player'&&variant==='poster'&&size===80&&viewport.width===1440;
    await page.goto(`http://avatar.test/${surface==='embedded'?'player':surface}?embedded=${surface==='embedded'?1:0}&video=${variant}&size=${size}&x=35&y=10`);
    await page.waitForFunction(()=>characterPlayer.data?.mode==='video'&&getComputedStyle(characterPlayer.host).visibility==='visible',null,{timeout:5000}).catch(async error=>{throw Error(JSON.stringify({phase:'initial',surface,variant,size,viewport,details:await page.evaluate(()=>({ready:characterPlayer.video.readyState,mode:characterPlayer.data?.mode,loading:characterPlayer.loading,vis:characterPlayer.host.style.visibility,status:document.querySelector('#status').textContent}))})+' '+error.message);});
    assert.equal(await page.evaluate(()=>window.__fallbackFrames),0,'custom video must never flash the built-in character');
    if(slowAssets)assert((await page.evaluate(()=>window.__loadingFrames))>0,'slow load should wait without showing a placeholder');
    for(const state of ['idle','speaking','poster','speaking','idle']){
     await page.evaluate(async state=>{characterPlayer.set(state);if(!characterPlayer.video.hidden&&state!=='poster')await characterPlayer.video.play();},state);
     const result=await page.evaluate(()=>{
      const active=characterPlayer.video.hidden?characterPlayer.image:characterPlayer.video,hidden=active===characterPlayer.image?characterPlayer.video:characterPlayer.image;
      const r=active.getBoundingClientRect(),h=characterPlayer.host.getBoundingClientRect(),scene=document.querySelector('#scene').getBoundingClientRect();
      return {dx:r.x+r.width/2-h.x-h.width/2,dy:r.y+r.height/2-h.y-h.height/2,positionDx:h.x+h.width/2-(scene.x+scene.width*.35),positionDy:h.y+h.height/2-(scene.y+scene.height*.46),hiddenDisplay:getComputedStyle(hidden).display,visibleDisplay:getComputedStyle(active).display};
     });
     await page.waitForFunction(()=>getComputedStyle(characterPlayer.host).visibility==='visible',{},{timeout:5000}).catch(async error=>{throw Error(JSON.stringify({surface,variant,size,state,details:await page.evaluate(()=>({ready:characterPlayer.video.readyState,loading:characterPlayer.loading,image:characterPlayer.image.src,status:document.querySelector('#status').textContent}))})+' '+error.message);});
     assert(Math.abs(result.positionDx)<0.6&&Math.abs(result.positionDy)<0.6,JSON.stringify({surface,variant,size,state,result}));
     assert.equal(result.hiddenDisplay,'none',JSON.stringify({surface,variant,size,state,result}));assert.notEqual(result.visibleDisplay,'none');
     assert(Math.abs(result.dx)<0.6&&Math.abs(result.dy)<0.6,JSON.stringify({surface,variant,size,state,result}));videoChecks.push({surface,variant,size,state,viewport,...result});
    }
    if(surface==='player'&&variant==='poster'&&size===80&&viewport.width===1440)await page.screenshot({path:path.join(out,'video-demo.png')});
   }
  }
  const transitionChecks=[];
  await page.setViewportSize({width:1440,height:1000});
  for(const surface of ['player','embedded','offline'])for(const variant of ['poster','noPoster','gifNoPoster','sequenceNoPoster']){
   await page.goto(`http://avatar.test/${surface==='embedded'?'player':surface}?embedded=${surface==='embedded'?1:0}&video=${variant}&size=80`);
   await page.waitForFunction(()=>characterPlayer.data&&!characterPlayer.loading&&getComputedStyle(characterPlayer.host).visibility==='visible');
   await page.evaluate(()=>{localStorage.removeItem(storageKey);jump(0);});
   const expected=await page.evaluate(()=>new URL(characterPlayer.data.poster||CharacterPlayer.EMPTY,location.href).href);
   async function checkRest(){
    await page.waitForFunction(expected=>characterPlayer.state==='poster'&&characterPlayer.image.src===expected&&getComputedStyle(characterPlayer.host).visibility==='visible',expected,{timeout:5000}).catch(async error=>{throw Error(JSON.stringify({surface,variant,expected,details:await page.evaluate(()=>({state:characterPlayer.state,src:characterPlayer.image.src,complete:characterPlayer.image.complete,width:characterPlayer.image.naturalWidth,visibility:characterPlayer.host.style.visibility,loading:characterPlayer.loading,status:document.querySelector('#status').textContent}))})+' '+error.message);});
    assert(await page.locator('#avatar video').evaluate(video=>video.hidden&&video.paused));
   }
   await page.locator('#chapters').selectOption('1');await checkRest();
   await page.locator('#chapters').selectOption('0');await checkRest();
   await page.locator('#play').click();await page.waitForFunction(()=>characterPlayer.state==='speaking');
   const request=await page.evaluate(()=>characterPlayer.mediaRequest);
   assert(await page.evaluate(request=>{pose(true);pose(true);return characterPlayer.mediaRequest===request;},request),'repeated playing events must not restart the animation');
   await page.waitForFunction(()=>characterPlayer.state==='idle'&&remaining>0);
   const idle=await page.evaluate(()=>characterPlayer.video.hidden?characterPlayer.image.src:characterPlayer.video.src);
   assert(!idle.endsWith('/avatar.svg'),'paragraph gap must keep the selected idle animation');
   await page.locator('#pause').click();await checkRest();
   await page.locator('#play').click();await page.waitForFunction(()=>characterPlayer.state==='speaking');
   await page.locator('#chapters').selectOption('1');await checkRest();
   await page.locator('#stop').click();await checkRest();
   assert.equal(await page.evaluate(()=>window.__fallbackFrames),0,'rest/paragraph/chapter transitions must never show the built-in character');
   transitionChecks.push({surface,variant,passed:true});
  }
  fs.writeFileSync(path.join(out,'transition-checks.json'),JSON.stringify(transitionChecks,null,2));
  const parityChecks=[];
  const normalizedGeometry=({stageId,avatarId})=>{
   const stage=document.getElementById(stageId),host=document.getElementById(avatarId),media=host.querySelector('video:not([hidden]),img:not([hidden])');
   const scene=stage.getBoundingClientRect(),rect=media.getBoundingClientRect();
   return {ratio:scene.width/scene.height,x:(rect.x+rect.width/2-scene.x)/scene.width,y:(rect.y+rect.height/2-scene.y)/scene.height,width:rect.width/scene.width,height:rect.height/scene.height};
  };
  for(const viewport of [{width:1440,height:1000},{width:390,height:844}])for(const variant of ['builtin','video']){
   await page.setViewportSize(viewport);project.character=variant==='video'?'test-custom':null;
   await page.goto('http://avatar.test/');await page.waitForFunction(()=>!characterView.loading&&getComputedStyle(characterView.host).visibility==='visible');
   for(const [size,x,y] of [[80,50,0],[200,25,15]]){
    await page.evaluate(async ({size,x,y})=>{activatePage('definition');Object.assign(project.settings,{avatar_size:size,avatar_x:x,avatar_y:y});changed('interface');preview();await save(true);syncMiniSceneRatio();},{size,x,y});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const mini=await page.evaluate(normalizedGeometry,{stageId:'miniScene',avatarId:'miniAvatar'});
    if(variant==='video'&&size===80&&viewport.width===1440)await page.locator('#miniScene').screenshot({path:path.join(out,'mini-matched.png')});
    await page.evaluate(()=>activatePage('preview'));await page.locator('#previewFrame').waitFor({state:'visible'});
    const embedded=page.frameLocator('#previewFrame');await embedded.locator('#avatar').waitFor({state:'visible'});
    const actual=await embedded.locator('body').evaluate((body,source)=>{const measure=eval('('+source+')');return measure({stageId:'scene',avatarId:'avatar'});},normalizedGeometry.toString());
    for(const key of ['ratio','x','y','width','height'])assert(Math.abs(mini[key]-actual[key])<0.003,JSON.stringify({viewport,variant,size,x,y,key,mini,actual}));
    parityChecks.push({viewport,variant,size,x,y,mini,actual});
   }
  }
  fs.writeFileSync(path.join(out,'mini-preview-parity.json'),JSON.stringify(parityChecks,null,2));
  slowAssets=true;project.character='test-custom';await page.goto('http://avatar.test/?expectCustom=1');
  await page.waitForFunction(()=>characterView.data?.mode==='video'&&getComputedStyle(characterView.host).visibility==='visible');
  assert.equal(await page.evaluate(()=>window.__fallbackFrames),0,'editor must never flash fallback while fetching custom character');
  await page.evaluate(async()=>{const stale=characterView.bind(characterView.data);await characterView.bind(null);await stale;if(characterView.data!==null)throw Error('stale loading replaced the latest character');});
  await page.waitForFunction(()=>getComputedStyle(characterView.host).visibility==='visible');
  project.character=null;slowAssets=false;
  fs.writeFileSync(path.join(out,'video-measurements.json'),JSON.stringify(videoChecks,null,2));
  await page.setViewportSize({width:1440,height:1000});
  await page.goto('http://avatar.test/qa');await page.waitForFunction(()=>project?.id&&document.querySelector('#qaAvatar img')?.complete);
  await compare('Q&A','#qaAvatar',async size=>page.evaluate(size=>{project.settings.avatar_size=size;styleScene();},size));
  await page.setViewportSize({width:390,height:844});await compare('mobile Q&A','#qaAvatar',async size=>page.evaluate(size=>{project.settings.avatar_size=size;styleScene();},size));
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'measurements.json'),JSON.stringify(measurements,null,2));
  console.log(JSON.stringify({pass:true,checks:measurements.length,playbackTransitions:transitionChecks.length,miniPreviewParity:parityChecks.length,importedVideoChecks:videoChecks.length,maxDrift:Math.max(...measurements.flatMap(r=>[Math.abs(r.dx),Math.abs(r.dy)])),output:out}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
