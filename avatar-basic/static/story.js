const $=id=>document.getElementById(id);
let project=null,chapterId=null,config=null,dirty=false,busy=false,importText='',previewRevision=0,autosave=null,queue=Promise.resolve(),openToken=0;
let lastSpeechJobs=[],lastSpeechCompletion='';
const fields=['voice','rate','cross_chapter','gap','chapter_gap','mode','font_size','text_color','plate_color','opacity','background_color','fit','avatar_size','avatar_x','avatar_y','bubble_x','bubble_y'];
let toastTimer,toastHideTimer,toastSequence=0;
function say(text,error=false){const el=$('status'),sequence=++toastSequence;clearTimeout(toastTimer);clearTimeout(toastHideTimer);el.textContent=text;el.classList.toggle('error',error);el.classList.toggle('dirty',dirty&&!error);el.classList.remove('toast-visible');if(!el.showPopover){const host=document.querySelector('dialog[open]')||document.body;if(el.parentNode!==host)host.append(el);}if(el.showPopover&&!el.matches(':popover-open'))el.showPopover();void el.offsetWidth;el.classList.add('toast-visible');toastTimer=setTimeout(()=>{if(sequence!==toastSequence)return;el.classList.remove('toast-visible');toastHideTimer=setTimeout(()=>{if(sequence===toastSequence&&el.hidePopover&&el.matches(':popover-open'))el.hidePopover();},300);},2000);}

async function api(url,options){const r=await fetch(url,options),d=await r.json();if(!r.ok)throw Error(d.error||'操作失败');return d}
function post(action,data={}){return api('/api/story',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,id:project?.id,...data})})}
function run(fn){return async(...args)=>{try{await fn(...args)}catch(e){say(e.message,true)}}}
function id(prefix){return prefix+'-'+crypto.randomUUID().slice(0,12)}
function chapter(){return project?.chapters.find(c=>c.id===chapterId)}
// Content (including synthesis voice/rate) always autosaves; visual/playback settings are optional.
const interfaceFields=fields.filter(key=>!['voice','rate'].includes(key));
let savedProject=null;
let autoSaveInterface=true;
try{autoSaveInterface=localStorage.getItem('studio-auto-save-interface')!=='false';}catch{}
$('autoSaveInterface').checked=autoSaveInterface;
function copyInterface(target,source){target.character=source.character||null;for(const key of interfaceFields)target.settings[key]=source.settings[key];}
function documentState(value){return JSON.stringify({title:value.title,chapters:value.chapters,settings:value.settings,character:value.character||null});}
function trackSaved(value){savedProject=structuredClone(value);dirty=false;}
function scheduleAutosave(){clearTimeout(autosave);autosave=setTimeout(()=>save().catch(e=>say(e.message,true)),900);}
function changed(kind='content'){
 dirty=true;
 say(kind==='interface'&&!autoSaveInterface?'界面设置尚未保存 · 点击保存作品':'有未保存的修改 · 即将自动保存');
 if(kind!=='interface'||autoSaveInterface)scheduleAutosave();
}
$('autoSaveInterface').onchange=()=>{
 autoSaveInterface=$('autoSaveInterface').checked;
 try{localStorage.setItem('studio-auto-save-interface',String(autoSaveInterface));}catch{}
 if(autoSaveInterface&&dirty)scheduleAutosave();
 say(autoSaveInterface?'界面设置自动保存已开启':'界面设置改为手动保存 · 内容仍自动保存');
};
async function save(includeInterface=false){
 clearTimeout(autosave);
 const job=queue.then(async()=>{
  if(!project||!dirty)return;
  const owner=project.id,snapshot=structuredClone(project),revision=project.revision;
  if(!includeInterface&&!autoSaveInterface&&savedProject?.id===owner)copyInterface(snapshot,savedProject);
  if(savedProject?.id===owner&&documentState(snapshot)===documentState(savedProject)){dirty=documentState(project)!==documentState(savedProject);return;}
  busy=true;
  try{
   const result=await post('save',{project:snapshot,revision});
   if(project?.id===owner){
    savedProject=structuredClone(snapshot);project.revision=result.revision;project.ready=result.ready;project.total=result.total;
    dirty=documentState(project)!==documentState(savedProject);updateReady();
    const option=$('projects').selectedOptions[0];if(option)option.textContent=project.title;
    say(dirty?'界面设置或新修改尚未保存':'作品已保存到本机');
   }
  }catch(e){dirty=true;throw e}finally{busy=false}
 });
 queue=job.catch(()=>{});return job;
}
function updateReady(){if(project)$('readiness').textContent=`作品语音 ${project.ready} / ${project.total} 已准备；正文或音色变化后重新准备。`;renderSpeechProgress(lastSpeechJobs)}
async function projectList(){const list=await api('/api/projects');$('projects').replaceChildren();for(const p of list){const o=document.createElement('option');o.value=p.id;o.textContent=p.title;$('projects').append(o)}if(project)$('projects').value=project.id;return list}
async function openProject(key){const own=++openToken;await save();const loaded=await api('/api/project?id='+encodeURIComponent(key));if(own!==openToken)return;project=loaded;trackSaved(project);chapterId=project.chapters[0]?.id;dirty=false;render();$('projects').value=key;localStorage.setItem('story-last-project',key);say('已打开作品 · 语音和资源均保存到本机')}
function button(text,fn,cls=''){const b=document.createElement('button');b.textContent=text;b.type='button';b.className=cls;b.onclick=run(fn);return b}
function move(list,index,delta){const to=index+delta;if(to<0||to>=list.length)return;[list[index],list[to]]=[list[to],list[index]];changed();renderContent()}
function renderContent(){
 $('chapterList').replaceChildren();project.chapters.forEach((c,i)=>{const row=document.createElement('div');row.className='chapter'+(c.id===chapterId?' active':'');const pick=button(c.title,()=>{chapterId=c.id;renderContent()},'chapter-name');pick.setAttribute('role','treeitem');pick.setAttribute('aria-level','1');pick.setAttribute('aria-expanded',String(c.id===chapterId));const actions=document.createElement('div');actions.className='small-actions';actions.append(button('改名',()=>{const name=prompt('章节名称',c.title);if(name?.trim()){c.title=name.trim();changed();renderContent()}}),button('↑',()=>move(project.chapters,i,-1)),button('↓',()=>move(project.chapters,i,1)),button('删除',()=>{if(!confirm('删除此章节？已生成音频仍保留。'))return;project.chapters.splice(i,1);chapterId=project.chapters[0]?.id;changed();renderContent()},'danger'));row.append(pick,actions);$('chapterList').append(row);if(c.id===chapterId){const branches=document.createElement('div');branches.className='tree-paragraphs';branches.setAttribute('role','group');c.paragraphs.forEach((p,index)=>{const jump=button('段落 '+(index+1)+' · '+p.text.slice(0,32),()=>{const target=document.getElementById('paragraph-'+p.id);target?.scrollIntoView({block:'center',behavior:'smooth'});target?.querySelector('textarea')?.focus()},'tree-paragraph');jump.setAttribute('role','treeitem');jump.setAttribute('aria-level','2');branches.append(jump)});$('chapterList').append(branches)}});
 const c=chapter();$('chapterEditor').hidden=!c;$('empty').hidden=!!c;$('chapterHeading').textContent=c?.title||'请选择或新建章节';$('paragraphs').replaceChildren();updateReady();if(!c)return;$('chapterTitle').value=c.title;
 c.paragraphs.forEach((p,i)=>{const row=document.createElement('div');row.className='paragraph';row.id='paragraph-'+p.id;const head=document.createElement('div');head.className='row';const label=document.createElement('span');label.textContent=`段落 ${i+1} · ${p.id}`;const actions=document.createElement('div');actions.className='small-actions';actions.append(button('↑',()=>move(c.paragraphs,i,-1)),button('↓',()=>move(c.paragraphs,i,1)),button('删除',()=>{c.paragraphs.splice(i,1);changed();renderContent()},'danger'));head.append(label,actions);const text=document.createElement('textarea');text.value=p.text;text.maxLength=30000;text.setAttribute('aria-label','段落 '+(i+1));text.oninput=()=>{p.text=text.value;changed()};row.append(head,text);$('paragraphs').append(row)});
}
function preview(){if(!project)return;const s=project.settings,scene=$('miniScene'),caption=$('miniCaption');scene.style.backgroundColor=s.background_color;scene.style.backgroundImage=s.background?'url('+JSON.stringify(s.background)+')':'';scene.style.backgroundSize=s.fit;caption.hidden=s.mode==='hidden';caption.classList.toggle('bubble',s.mode==='bubble');caption.style.setProperty('--bubble-ratio',(s.bubble_x??85)/100);$('bubble_x').disabled=s.mode!=='bubble';$('bubble_y').disabled=s.mode!=='bubble';$('avatarYOutput').textContent=(s.avatar_y??0)+'%';$('bubbleYOutput').textContent=(s.bubble_y??0)+'%';caption.style.setProperty('--bubble-offset',(s.bubble_y??0)+'%');$('bubbleXOutput').textContent=(s.bubble_x??85)+'%';caption.style.fontSize='calc('+s.font_size+'px * var(--mini-scene-scale, .3))';caption.style.color=s.text_color;caption.style.backgroundColor=(s.plate_color||'#14231b')+Math.round(s.opacity*255).toString(16).padStart(2,'0');const avatar=scene.querySelector('#miniAvatar');avatar.style.height='48%';avatar.style.width='75%';avatar.style.setProperty('--character-scale',String(s.avatar_size/80));$('avatarSizeOutput').textContent=s.avatar_size+'%';avatar.style.left=s.avatar_x+'%';avatar.style.bottom=(20+(s.avatar_y??0))+'%';$('clearBackground').disabled=!s.background;$('rateOutput').textContent=s.rate;voiceCapability()}
function render(){if(!project)return;if(savedProject?.id!==project.id)trackSaved(project);$('projectTitle').value=project.title;for(const key of fields){if($(key).type==='checkbox')$(key).checked=project.settings[key];else $(key).value=project.settings[key]}renderContent();preview()}
for(const key of fields)$(key).oninput=()=>{if(!project)return;const el=$(key);project.settings[key]=el.type==='checkbox'?el.checked:el.type==='range'||el.type==='number'?Number(el.value):el.value;changed(interfaceFields.includes(key)?'interface':'content');preview()};
$('projectTitle').oninput=()=>{if(project){project.title=$('projectTitle').value;changed()}};
$('chapterTitle').oninput=()=>{const c=chapter();if(c){c.title=$('chapterTitle').value;$('chapterHeading').textContent=c.title;changed()}};
$('newProject').onclick=run(async()=>{await save();const title=prompt('作品名称','My Story');if(!title?.trim())return;project=await post('create',{title});chapterId=null;dirty=false;await projectList();render();say('作品已创建，可新建章节或导入模板')});
$('projects').onchange=run(()=>openProject($('projects').value));
$('archiveProject').onclick=run(async()=>{if(!project)return;if(!confirm('删除此作品？作品将从列表移除，可在管理中心恢复。已生成音频会保留。'))return;await save();await post('archive');project=null;chapterId=null;const list=await projectList();if(list.length)await openProject(list[0].id);else location.reload()});
$('restoreFile').onchange=run(async e=>{const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024)throw Error('作品 JSON 最多 5MB');await save();const restored=await post('restore',{project:JSON.parse(await file.text())});project=restored;trackSaved(project);chapterId=project.chapters[0]?.id;await projectList();render();say('作品内容已恢复为新作品；若资源未在本机，请重新导入背景和准备语音');e.target.value=''});


$('newChapter').onclick=run(async()=>{if(!project)throw Error('请先创建作品');const title=prompt('章节名称','Chapter '+(project.chapters.length+1));if(!title?.trim())return;const c={id:id('chapter'),title,paragraphs:[]};project.chapters.push(c);chapterId=c.id;changed();renderContent()});
$('addParagraph').onclick=()=>{const c=chapter();if(c){c.paragraphs.push({id:id('p'),text:'Your story continues here.'});changed();renderContent()}};
$('pasteAdd').onclick=run(async()=>{const c=chapter(),text=$('pasteText').value,owner=project?.id;if(!c||!text.trim())throw Error('请先选择章节并粘贴文章');const result=await post('split_paragraphs',{text});if(project?.id!==owner||chapter()!==c)throw Error('章节已切换，请在目标章节重新追加');if(c.paragraphs.length+result.paragraphs.length>1000)throw Error('追加后超过单章1000段，请分章导入');for(const text of result.paragraphs)c.paragraphs.push({id:id('p'),text});if($('pasteText').value===text)$('pasteText').value='';changed();renderContent();say('已自动拆为 '+result.paragraphs.length+' 个小段并追加 · 正在保存');await save();});
$('saveAll').onclick=run(async()=>{await save(true);await projectList();say(dirty?'仍有修改待保存':'作品已保存')});
$('csvFile').onchange=run(async e=>{if(!project)throw Error('请先创建作品');const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024)throw Error('CSV 文件最多 5MB');await save();importText=await file.text();const result=await post('import_preview',{csv:importText,revision:project.revision});previewRevision=result.revision;$('importBox').hidden=false;$('confirmImport').disabled=result.errors.length>0;$('importPreview').textContent=result.changes.map(x=>`第 ${x.row} 行：${x.action} ${x.chapter}/${x.paragraph}`).concat(result.errors.map(x=>`第 ${x.row} 行错误：${x.error}`)).join('\n');e.target.value=''});
$('confirmImport').onclick=run(async()=>{await save();const pending=structuredClone(project),result=await post('import_commit',{csv:importText,revision:previewRevision});project=result;trackSaved(result);if(!autoSaveInterface){copyInterface(project,pending);dirty=documentState(project)!==documentState(savedProject);}chapterId=project.chapters[0]?.id;render();$('importBox').hidden=true;say('文章已导入，其他内容已保留')});$('cancelImport').onclick=()=>{$('importBox').hidden=true;importText=''};
$('backgroundFile').onchange=run(async e=>{if(!project)return;const file=e.target.files[0];if(!file)return;if(file.size>5*1024*1024)throw Error('背景图片最多 5MB');const owner=project.id;const image=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file)});const result=await post('background',{image});if(project?.id!==owner)throw Error('作品已切换，请在目标作品重新导入');project.settings.background=result.url;changed('interface');preview();await save();say(autoSaveInterface?'背景图片已保存，作品与预览已更新':'背景已预览 · 点击保存作品保留设置');e.target.value=''});
$('importBackground').onclick=()=>{if(!project)return say('请先选择作品',true);$('backgroundFile').value='';$('backgroundFile').click();};
$('clearBackground').onclick=run(async()=>{if(project){project.settings.background='';changed('interface');preview();await save();say(autoSaveInterface?'背景已重置':'背景已重置预览 · 点击保存作品保留设置');}});
$('saveDefaults').onclick=run(async()=>{await save();await post('defaults',{settings:project.settings});say('已设为新作品默认设置；现有作品不受影响')});
async function prepare(currentOnly){if(!project)return;await save();const job=await post('job_create',{chapter:currentOnly?chapterId:undefined});say('语音生成任务已创建，可以关闭或刷新网页');await refreshManagement()}

$('prepare').onclick=run(()=>prepare(false));$('prepareChapter').onclick=run(()=>prepare(true));
$('present').onclick=run(async()=>{if(!project)throw Error('请先创建作品');await save();const fresh=await api('/api/project?id='+project.id);if(!fresh.total||fresh.ready!==fresh.total)throw Error('请先准备整个作品的语音');location.href='/player?id='+project.id});
$('export').onclick=run(async()=>{if(!project)throw Error('请先创建作品');await save();say('正在打包音频和素材…');const result=await post('export');const link=document.createElement('a');link.href=result.url;link.download=project.title+'.zip';document.body.append(link);link.click();link.remove();say('演示包已导出。解压后打开 index.html，无需启动本地服务')});
window.addEventListener('beforeunload',e=>{if(dirty||busy){e.preventDefault();e.returnValue=''}});
run(async()=>{config=await api('/api/config');applyBrand(config);$('displayName').value=config.display_name;const voiceGroups={zh:document.createElement('optgroup'),en:document.createElement('optgroup')};voiceGroups.zh.label='中文语音';voiceGroups.en.label='英文语音';$('voice').append(voiceGroups.zh,voiceGroups.en);for(const v of config.voices){const option=document.createElement('option');option.value=v.name;const multi=/multilingual|多语言/i.test(v.name);const chinese=v.culture.toLowerCase().startsWith('zh')&&!multi;option.textContent=v.name.replace('Microsoft ','')+' · '+v.culture+(multi?' · 多语言':!chinese&&!v.culture.toLowerCase().startsWith('en')?' · 其他语言':'');voiceGroups[chinese?'zh':'en'].append(option)}const list=await projectList();const last=localStorage.getItem('story-last-project');if(list.length)await openProject(list.some(p=>p.id===last)?last:list[0].id);else say('工作室已就绪 · 新建作品或下载模板开始创作')})();

function applyBrand(value){$('devVersion').textContent=value.version;$('updateTest').hidden=value.version!=='4.0.0-dev.9';if(value.audio_directory)$('footerData').textContent=' · 数据：'+value.audio_directory.replace(/[\\/]audio$/, '');document.title=value.display_name+' · 章节工作室';$('appName').textContent=value.display_name}
async function refreshManagement(){const report=await api('/api/management');const c=report.counts;renderSpeechProgress(report.jobs);$('counts').textContent=`作品 ${c.projects}（已删除 ${c.archived_projects}） · 章节 ${c.chapters} · 段落 ${c.paragraphs} · 语音片段引用 ${c.segment_references}（就绪 ${c.ready_references} / 待生成 ${c.missing_references}） · 去重音频 ${c.unique_audio} · 未引用 ${c.orphan_audio}`;$('issues').textContent=report.issues.length?report.issues.map(x=>x.type+' · '+x.file+'：'+x.error).join('\n'):'未发现异常记录。'+report.note;$('jobs').replaceChildren();for(const job of report.jobs){const row=document.createElement('div');row.className='row';const text=document.createElement('p');text.textContent=job.title+' · 修订 '+job.revision+' · '+job.status+' · '+job.done+'/'+job.total+' · 失败 '+job.failed;row.append(text);if(['queued','running'].includes(job.status))row.append(button('取消',async()=>{await post('job_cancel',{job_id:job.id});await refreshManagement()}));if(['failed','interrupted','cancelled'].includes(job.status))row.append(button('恢复 / 重试未完成',async()=>{await post('job_retry',{job_id:job.id});await refreshManagement()}));$('jobs').append(row)}$('archived').replaceChildren();for(const item of report.archived){const row=document.createElement('div');const label=document.createElement('span');label.textContent=item.title+' ';row.append(label,button('恢复作品',async()=>{await post('unarchive',{id:item.id});await projectList();await refreshManagement()}));$('archived').append(row)}if(project&&!dirty){const fresh=await api('/api/project?id='+project.id);if(fresh.revision===project.revision){project.ready=fresh.ready;project.total=fresh.total;updateReady()}}}
$('refreshManagement').onclick=run(refreshManagement);$('management').ontoggle=()=>{if($('management').open||project)refreshManagement().catch(e=>say(e.message,true))};
$('saveDisplayName').onclick=run(async()=>{const result=await post('app_settings',{display_name:$('displayName').value});applyBrand(result);say('软件显示名称已保存；安装包名称固定为 natural-TTS SAPI')});
setInterval(()=>{if($('management').open)refreshManagement().catch(e=>say(e.message,true));else if(project)refreshSpeechProgress().catch(e=>say(e.message,true))},1500);

$('askArticle').onclick=run(async()=>{if(!project)throw Error('请先创建作品');await save();location.href='/qa?id='+encodeURIComponent(project.id)});

async function refreshSpeechProgress(){const owner=project?.id;const jobs=await api('/api/jobs');if(project?.id!==owner)return;renderSpeechProgress(jobs);const latest=jobs.find(j=>j.project_id===owner&&j.revision===project.revision);const marker=latest?latest.id+latest.status+latest.done+latest.failed:'';if(latest&&!['queued','running','cancelling'].includes(latest.status)&&marker!==lastSpeechCompletion&&!dirty&&!busy){const fresh=await api('/api/project?id='+owner);if(project?.id===owner&&project.revision===fresh.revision&&!dirty&&!busy){lastSpeechCompletion=marker;project.ready=fresh.ready;project.total=fresh.total;updateReady();await saveCompletedSpeech(latest);}}}
function renderSpeechProgress(jobs){
 lastSpeechJobs=jobs;
 const matches=jobs.filter(job=>job.project_id===project?.id&&job.revision===project?.revision);
 const active=matches.find(job=>['queued','running','cancelling'].includes(job.status));
 const job=active||matches.find(item=>!item.chapter||item.chapter===chapterId)||matches[0];$('speechProgress').hidden=false;if(!job){delete $('speechProgress').dataset.job;$('speechSummary').textContent='语音合成进度';$('speechSummary').title='暂无语音生成任务';const total=project?.total||0,ready=project?.ready||0;$('speechBar').value=ready;$('speechBar').max=Math.max(1,total);$('speechBar').setAttribute('aria-valuetext','现有语音 '+ready+'/'+total);$('speechPercent').textContent=total&&ready===total?'已就绪':ready>0?Math.round(ready/total*100)+'%':'未生成';$('speechProgress').dataset.state='idle';$('speechProgress').querySelector('details').open=false;return;}
 $('speechProgress').dataset.job=job.id;
 const processed=Math.min(job.total,job.done+job.failed),percent=job.total?Math.round(processed*100/job.total):0;
 $('speechBar').max=Math.max(1,job.total);$('speechBar').value=processed;
 const labels={queued:'等待生成',running:'正在生成',cancelling:'正在取消',succeeded:'语音已生成',failed:'部分片段失败',cancelled:'已取消',interrupted:'待恢复'};
 $('speechSummary').textContent='语音合成进度';$('speechSummary').title=(labels[job.status]||job.status)+(job.chapter?' · '+(project.chapters.find(c=>c.id===job.chapter)?.title||job.chapter):' · 整个作品');$('speechPercent').textContent=percent+'%'+(job.failed?' · '+job.failed+'段失败':'');$('speechProgress').dataset.state=job.status;$('speechBar').setAttribute('aria-valuetext',(labels[job.status]||job.status)+' '+processed+'/'+job.total);
 $('speechDetails').textContent=`${job.chapter?'章节：'+(project.chapters.find(c=>c.id===job.chapter)?.title||job.chapter):'整个作品'} · 片段 ${processed}/${job.total} · 成功 ${job.done} · 失败 ${job.failed} · 作品修订 ${job.revision}
任务编号：${job.id}
失败或中断后可在管理中心恢复；已成功声音会保留。`;
 if($('speechProgress').querySelector('details').open)loadSpeechDetails(job.id);
}

let speechDetailToken=0;
async function loadSpeechDetails(key){const own=++speechDetailToken;try{const value=await api('/api/job?id='+key);if(own!==speechDetailToken||$('speechProgress').dataset.job!==key)return;const labels={pending:'等待',running:'生成中',succeeded:'成功',failed:'失败'};$('speechDetails').textContent=`音色：${value.voice} · 片段 ${value.done+value.failed}/${value.total} · 成功 ${value.done} · 失败 ${value.failed}
`+value.items.map((item,i)=>`${i+1}. ${labels[item.status]||item.status} · ${item.text}${item.error?'\n   '+item.error:''}`).join('\n');}catch(error){if(own===speechDetailToken)$('speechDetails').textContent='详情暂不可用：'+error.message;}}
$('speechProgress').querySelector('details').ontoggle=()=>{if($('speechProgress').querySelector('details').open&&$('speechProgress').dataset.job)loadSpeechDetails($('speechProgress').dataset.job);};

$('openAppSettings').onclick=()=>{const open=$('appSettings').hidden;$('appSettings').hidden=!open;$('openAppSettings').setAttribute('aria-expanded',String(open));if(open)$('displayName').focus();};
$('closeAppSettings').onclick=()=>{$('appSettings').hidden=true;$('openAppSettings').setAttribute('aria-expanded','false');};
function voiceCapability(){const english=['Microsoft Aria','Microsoft Jenny','Microsoft Guy','Microsoft Sonia','Microsoft Ryan'].includes(project?.settings.voice);$('voiceCapability').textContent=english?'英文音色 · 中文请选晓晓或云希':'以当前语音包支持的语言为准';}
async function saveCompletedSpeech(job){if(job.status!=='succeeded'||project?.id!==job.project_id||project.revision!==job.revision)return;const result=await post('speech_checkpoint',{job_id:job.id});if(result.saved&&project?.id===job.project_id&&project.revision===job.revision)say('语音已生成，作品与音频引用已自动保存');}
