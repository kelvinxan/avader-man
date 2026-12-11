const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assert=require('node:assert/strict');
const base=process.argv[2];
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||''))throw Error('Provide an isolated test server URL.');
(async()=>{
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'chrome'});
 try{
  const page=await browser.newPage();await page.goto(base);await page.waitForFunction(()=>typeof project!=='undefined'&&project);
  const pixel='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1f8AAAAASUVORK5CYII=';
  await page.route('**/api/characters?*',async route=>{
   const key=new URL(route.request().url()).searchParams.get('id');
   if(key[0]==='a'||key[0]==='c')await new Promise(resolve=>setTimeout(resolve,350));
   if(key[0]==='c')return route.fulfill({status:400,json:{error:'old request failure'}});
   await route.fulfill({json:{name:key[0],mode:'sequence',states:{idle:{frames:[pixel],fps:12},speaking:{frames:[pixel],fps:12}}}});
  });
  for(const [old,next] of [['a','b'],['c','d'],['a','a']]){
   await page.evaluate(async({old,next})=>{
    characterKey=undefined;project={...project,id:'old-owner',character:old.repeat(64)};const pending=refreshCharacter();
    await new Promise(resolve=>setTimeout(resolve,30));project={...project,id:'new-owner',character:next.repeat(64)};
    await refreshCharacter();await pending;
   },{old,next});
   assert.equal(await page.evaluate(()=>characterView.data?.name),next);
  }
  console.log('PASS stale character success/error cannot replace the latest selection');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
