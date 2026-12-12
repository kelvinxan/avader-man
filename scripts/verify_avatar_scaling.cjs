const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../avatar-basic/static'),out=path.resolve(__dirname,'../build/avatar-scaling');fs.mkdirSync(out,{recursive:true});
const project=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../packaging/demo-project.json'),'utf8'));
Object.assign(project.settings,{plate_color:'#14231b',avatar_y:0,bubble_x:85,bubble_y:0});Object.assign(project,{ready:1,total:1,character:null});
project.chapters[0].segments=[{id:'segment',text:'Scale verification',audio:'/test.wav',paragraph_id:'p-1'}];project.chapters[1].segments=[];
const character=fs.readFileSync(path.join(root,'character-player.js'),'utf8');
function playerHtml(settings,offline=false){return fs.readFileSync(path.join(root,'player.html'),'utf8').replace('/*CHARACTER_PLAYER*/',character).replace('/*STORY_DATA*/null',JSON.stringify({...project,settings,avatar:'/avatar.svg',character_data:null,offline}));}
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'});
 const errors=[],measurements=[];
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
  await page.route('http://avatar.test/**',async route=>{
   const u=new URL(route.request().url()),p=u.pathname;
   if(p==='/api/config')return route.fulfill({json:{display_name:'Scale verification',version:'4.0.0-dev.test',voices:[{name:'Microsoft Aria',culture:'en-US'}]}});
   if(p==='/api/projects')return route.fulfill({json:[project]});
   if(p==='/api/project')return route.fulfill({json:project});
   if(p==='/api/jobs')return route.fulfill({json:[]});
   if(p==='/api/qa/status')return route.fulfill({json:{available:false}});
   if(p==='/api/story'){const data=route.request().postDataJSON();if(data.action==='save')Object.assign(project,data.project,{revision:project.revision+1});return route.fulfill({json:project});}
   if(p==='/player'||p==='/offline')return route.fulfill({contentType:'text/html',body:playerHtml({...project.settings,avatar_size:Number(u.searchParams.get('size')||80),avatar_x:Number(u.searchParams.get('x')||50),avatar_y:Number(u.searchParams.get('y')||0)},p==='/offline')});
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
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=120;canvas.height=200;const ctx=canvas.getContext('2d');ctx.fillStyle='orange';ctx.fillRect(0,0,120,200);ctx.fillStyle='red';ctx.fillRect(50,90,20,20);
   const stream=canvas.captureStream(5),recorder=new MediaRecorder(stream,{mimeType:'video/webm'}),chunks=[];
   recorder.ondataavailable=e=>chunks.push(e.data);const stopped=new Promise(resolve=>recorder.onstop=resolve);recorder.start();await new Promise(resolve=>setTimeout(resolve,400));recorder.stop();await stopped;stream.getTracks().forEach(t=>t.stop());
   const src=await new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(new Blob(chunks,{type:'video/webm'}));});
   // Recorded WebM has no finite duration metadata; use it directly to test the real video renderer.
   characterView.image.hidden=true;characterView.video.hidden=false;characterView.video.src=src;await characterView.video.play();
  });
  await compare('custom video speaking','#miniAvatar',editorSize,'video');
  await page.evaluate(()=>characterView.bind(null));
  for(const size of [80,300]){await editorSize(size);await page.locator('#miniScene').screenshot({path:path.join(out,`editor-${size}.png`)});}
  await page.setViewportSize({width:390,height:844});await compare('mobile editor','#miniAvatar',editorSize);await page.setViewportSize({width:1440,height:1000});

  for(const surface of ['player','offline','embedded'])for(const [x,y] of [[50,0],[25,15]])await compare(`${surface} ${x}/${y}`,'#avatar',async size=>{await page.goto(`http://avatar.test/${surface==='embedded'?'player':surface}?embedded=${surface==='embedded'?1:0}&size=${size}&x=${x}&y=${y}`);});
  await page.goto('http://avatar.test/qa');await page.waitForFunction(()=>project?.id&&document.querySelector('#qaAvatar img')?.complete);
  await compare('Q&A','#qaAvatar',async size=>page.evaluate(size=>{project.settings.avatar_size=size;styleScene();},size));
  await page.setViewportSize({width:390,height:844});await compare('mobile Q&A','#qaAvatar',async size=>page.evaluate(size=>{project.settings.avatar_size=size;styleScene();},size));
  assert.deepEqual(errors,[]);fs.writeFileSync(path.join(out,'measurements.json'),JSON.stringify(measurements,null,2));
  console.log(JSON.stringify({pass:true,checks:measurements.length,maxDrift:Math.max(...measurements.flatMap(r=>[Math.abs(r.dx),Math.abs(r.dy)])),output:out}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
