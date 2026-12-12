const workspacePages=['definition','article','preview'];
let currentPage='definition',navigationPending=false,previewKey='',previewRequest=0;


function syncMiniSceneRatio(){
  const scene=$('miniScene'),frame=$('previewFrame'),panel=frame.parentElement;
  const panelStyle=getComputedStyle(panel),frameStyle=getComputedStyle(frame);
  const sum=(style,keys)=>keys.reduce((total,key)=>total+(parseFloat(style[key])||0),0);
  const frameBorderX=sum(frameStyle,['borderLeftWidth','borderRightWidth']);
  const frameBorderY=sum(frameStyle,['borderTopWidth','borderBottomWidth']);
  // The preview page can be hidden; derive its viewport from the same workspace and CSS.
  const width=frame.clientWidth||$('workspace').clientWidth-sum(panelStyle,['paddingLeft','paddingRight','borderLeftWidth','borderRightWidth'])-frameBorderX;
  const height=frame.clientHeight||Math.max(parseFloat(frameStyle.height)||0,parseFloat(frameStyle.minHeight)||0)-frameBorderY;
  if(width<=0||height<=0)return;
  scene.style.setProperty('--mini-scene-ratio',String(width/height));
  if(scene.clientWidth)scene.style.setProperty('--mini-scene-scale',String(scene.clientWidth/width));
  scene.dataset.narrow=String(width<=600);
}
const miniSceneObserver=new ResizeObserver(syncMiniSceneRatio);
for(const element of [$('workspace'),$('miniScene'),$('previewFrame')])miniSceneObserver.observe(element);
window.addEventListener('resize',syncMiniSceneRatio);
requestAnimationFrame(syncMiniSceneRatio);

async function flushDraft(){
  while(dirty||busy){await save(true);await queue;}
}

async function confirmDraft(){
  clearTimeout(autosave);
  if(busy)await queue;
  if(!dirty)return true;
  const dialog=$('leaveDialog');$('leaveError').textContent='';dialog.showModal();
  return new Promise(resolve=>{
    const finish=accepted=>{dialog.close();if(!accepted&&dirty)scheduleAutosave();resolve(accepted);};
    const buttons=['leaveStay','leaveSave','leaveDiscard'].map($);
    function lock(value){buttons.forEach(button=>button.disabled=value);}
    $('leaveStay').onclick=()=>{lock(false);finish(false);};
    dialog.oncancel=event=>{event.preventDefault();if(!buttons[0].disabled)finish(false);};
    $('leaveSave').onclick=async()=>{
      lock(true);
      try{await flushDraft();finish(true);}catch(error){$('leaveError').textContent='保存失败，修改仍保留：'+error.message;}finally{lock(false);}
    };
    $('leaveDiscard').onclick=async()=>{
      lock(true);
      try{
        const loaded=await api('/api/project?id='+encodeURIComponent(project.id));
        clearTimeout(autosave);project=loaded;trackSaved(project);render();finish(true);
      }catch(error){$('leaveError').textContent='无法读取已保存作品，修改仍保留：'+error.message;}finally{lock(false);}
    };
  });
}

async function guardedNavigation(action){
  if(navigationPending)return false;
  navigationPending=true;
  try{if(!await confirmDraft())return false;await action();return true;}
  catch(error){say(error.message,true);return false;}
  finally{navigationPending=false;}
}

function activatePage(key,scroll=false){
  if(!workspacePages.includes(key))key='definition';
  if(currentPage==='preview'&&key!=='preview'){$('previewFrame').src='about:blank';previewKey='';previewRequest++;}
  currentPage=key;
  for(const page of workspacePages){
    $('page-'+page).hidden=page!==key;
    $('tab-'+page).setAttribute('aria-selected',String(page===key));$('tab-'+page).tabIndex=page===key?0:-1;
  }

  if(project)localStorage.setItem('workspace-page-'+project.id,key);
  if(key==='preview'){syncTuning();refreshPreview().catch(error=>say(error.message,true));}
  if(scroll)window.scrollTo({top:0,behavior:'instant'});
}

for(const key of workspacePages){
  $('tab-'+key).onclick=()=>{if(key!==currentPage)guardedNavigation(()=>activatePage(key,true));};
  $('tab-'+key).onkeydown=event=>{
    const index=workspacePages.indexOf(key);let next;
    if(event.key==='ArrowRight')next=(index+1)%3;
    if(event.key==='ArrowLeft')next=(index+2)%3;
    if(event.key==='Home')next=0;if(event.key==='End')next=2;
    if(next!==undefined){event.preventDefault();guardedNavigation(()=>{activatePage(workspacePages[next],true);$('tab-'+workspacePages[next]).focus();});}
  };
}
$('saveAll').onclick=run(async()=>{if(!project)throw Error('请先新建或选择作品');await flushDraft();say('作品已保存');});

// Guard the existing entry points instead of duplicating their implementation.
for(const key of ['present','askArticle','newProject','archiveProject']){
  const original=$(key).onclick;
  $(key).onclick=()=>guardedNavigation(()=>original());
}
$('projects').onchange=()=>{
  const key=$('projects').value;$('projects').value=project?.id||'';
  guardedNavigation(()=>openProject(key));
};
const restoreOriginal=$('restoreFile').onchange;
$('restoreFile').onchange=event=>guardedNavigation(()=>restoreOriginal(event)).then(ok=>{if(!ok)event.target.value='';});
document.addEventListener('click',event=>{
  const link=event.target.closest('a[data-leave]');if(!link)return;
  event.preventDefault();guardedNavigation(()=>{location.href=link.href;});
});

let workspaceProject=null;
const renderBeforeWorkspace=render;
render=function(){
  renderBeforeWorkspace();
  if(project?.id!==workspaceProject){$('previewFrame').src='about:blank';previewRequest++;workspaceProject=project?.id;previewKey='';activatePage(localStorage.getItem('workspace-page-'+project.id)||'definition');}
  syncTuning();
};

function pausePreview(){const frame=$('previewFrame');if(!frame.hidden)frame.contentWindow?.postMessage({type:'studio-pause'},location.origin);}
async function refreshPreview(force=false){
  if(currentPage!=='preview')return;
  if(!project){$('previewStatus').textContent='请先创建作品';return;}
  if(dirty||busy){$('previewStatus').textContent='有未保存的微调，请保存并应用后预览';return;}
  const owner=project.id,revision=project.revision,own=++previewRequest;
  const fresh=await api('/api/project?id='+encodeURIComponent(owner));
  if(own!==previewRequest||currentPage!=='preview'||project?.id!==owner||project.revision!==revision||dirty||busy)return;
  if(fresh.revision!==revision){$('previewStatus').textContent='作品已在其他位置更新，请重新打开作品';return;}
  const ready=fresh.total>0&&fresh.ready===fresh.total,key=`${owner}:${revision}:${fresh.ready}:${fresh.total}`;
  $('previewStatus').textContent=ready?'语音已就绪，可在下方直接播放':'语音尚未就绪（'+fresh.ready+'/'+fresh.total+'），请返回文章页生成语音';
  $('previewFrame').hidden=!ready;
  if(!ready){$('previewFrame').src='about:blank';previewKey=key;return;}
  if(force||previewKey!==key){previewKey=key;$('previewFrame').src='/player?id='+encodeURIComponent(owner)+'&embedded=1';}
}
$('refreshPreview').onclick=()=>guardedNavigation(()=>refreshPreview(true));
$('previewGoArticle').onclick=()=>guardedNavigation(()=>activatePage('article',true));
$('toggleTuning').onclick=()=>{const open=!$('previewTuning').open;$('previewTuning').open=open;$('toggleTuning').setAttribute('aria-expanded',String(open));};
$('previewTuning').ontoggle=()=>{$('toggleTuning').setAttribute('aria-expanded',String($('previewTuning').open));};

const tuningFields=['voice','rate','mode','background_color','font_size','plate_color','avatar_size','avatar_x','avatar_y','bubble_x','bubble_y','cross_chapter','gap'];
function syncTuning(){
  if(!project)return;
  for(const key of tuningFields){
    const input=$('tune-'+key);if(!input)continue;
    if(key==='voice'&&input.options.length!==$('voice').options.length)input.replaceChildren(...Array.from($('voice').children,option=>option.cloneNode(true)));
    if(key==='bubble_x'||key==='bubble_y')input.disabled=project.settings.mode!=='bubble';
    if(input.type==='checkbox')input.checked=project.settings[key];else input.value=project.settings[key];
  }
}
for(const key of tuningFields){
  const source=$(key),label=document.createElement('label'),input=source.cloneNode(true);
  input.id='tune-'+key;input.removeAttribute('name');input.removeAttribute('oninput');
  label.append(document.createTextNode(source.closest('label').childNodes[0].textContent.trim()));label.append(input);$('tuningFields').append(label);
  input.oninput=()=>{
    pausePreview();if(source.type==='checkbox')source.checked=input.checked;else source.value=input.value;
    source.dispatchEvent(new Event('input',{bubbles:true}));syncTuning();$('previewStatus').textContent='微调尚未应用。保存后刷新预览；更换音色或语速需要重新生成语音。';
  };
}
$('applyTuning').onclick=run(async()=>{pausePreview();await flushDraft();await refreshPreview(true);say('微调已保存并同步作品设置');});
const readinessBeforeWorkspace=updateReady;
updateReady=function(){readinessBeforeWorkspace();if(currentPage==='preview'&&!dirty&&!busy)refreshPreview().catch(error=>say(error.message,true));};

const tree=$('chapterList');
tree.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp'].includes(event.key))return;
  const nodes=Array.from(tree.querySelectorAll('[role="treeitem"]')),index=nodes.indexOf(document.activeElement);
  if(index<0)return;event.preventDefault();nodes[Math.max(0,Math.min(nodes.length-1,index+(event.key==='ArrowDown'?1:-1)))].focus();
});
