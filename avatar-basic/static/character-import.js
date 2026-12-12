const characterView=new CharacterPlayer(document.querySelector('#miniAvatar'),'/avatar.svg',text=>say(text,true));
let characterKey,characterOwner,characterRequest=0;
async function refreshCharacter(){
  const key=project?.character||null,owner=project?.id;if(key===characterKey&&owner===characterOwner)return;characterKey=key;characterOwner=owner;
  const own=++characterRequest;characterView.suspend();
  try{const data=key?await api('/api/characters?id='+key):null;if(own!==characterRequest||project?.id!==owner)return;await characterView.bind(data);if(own!==characterRequest||project?.id!==owner)return;$('characterInfo').textContent=key?'当前作品：自定义人物':'当前作品：内置角色';}
  catch(error){if(own!==characterRequest||project?.id!==owner)return;characterKey=undefined;if(key)characterView.clear();else await characterView.bind(null);say(error.message,true);}
}

const originalRender=render;render=function(){originalRender();refreshCharacter();};
$('characterMode').onchange=()=>{const mode=$('characterMode').value;syncSequenceSource();$('characterFiles').hidden=mode==='sequence';for(const id of ['characterIdle','characterSpeaking'])$(id).accept=mode==='gif'?'.gif':'.mp4,.webm';};
async function fileValue(file){
  if(!file)throw Error('请选择待机和讲述素材');
  const bytes=new Uint8Array(await file.arrayBuffer());let value='';for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return {name:file.name,data:btoa(value)};
}
$('importCharacter').onclick=run(async()=>{
  if(!project)throw Error('请先选择作品');const owner=project.id,mode=$('characterMode').value;let zip=$('characterZip').files[0];
  let response;
  const importControls=['importCharacter','characterMode','sequenceSource','characterName','characterPoster'];
  importControls.forEach(key=>$(key).disabled=true);$('sequenceFolderFields').disabled=true;
  try{
    await save();if(project?.id!==owner)throw Error('作品已切换，请在目标作品重新导入');
    if(mode==='sequence'&&$('sequenceSource').value==='folders')zip=await buildSequenceArchive();
    if(project?.id!==owner)throw Error('作品已切换，请在目标作品重新导入');
    if(zip){if(zip.size>32*1024*1024)throw Error('ZIP最多32MiB');response=await api('/api/characters?mode='+mode,{method:'POST',headers:{'Content-Type':'application/zip'},body:zip});}
    else{
      if(mode==='sequence')throw Error('PNG序列请上传含manifest.json的ZIP');
      const files=[$('characterIdle').files[0],$('characterSpeaking').files[0],$('characterPoster').files[0]].filter(Boolean);
      if(files.reduce((n,f)=>n+f.size,0)>20*1024*1024)throw Error('直接上传素材合计最多20MiB');
      response=await api('/api/characters',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:$('characterName').value,mode,idle:await fileValue($('characterIdle').files[0]),speaking:await fileValue($('characterSpeaking').files[0]),poster:$('characterPoster').files[0]?await fileValue($('characterPoster').files[0]):null})});
    }
    // Verify decoding before binding the imported assets to any project.
    if(project?.id!==owner)throw Error('作品已切换，请在目标作品重新导入');
    await characterView.bind(response.character);
    if(project?.id!==owner){characterKey=undefined;await refreshCharacter();throw Error('作品已切换，请在目标作品重新导入');}
    project.character=response.id;characterKey=response.id;changed('interface');await save();$('characterInfo').textContent=response.character.name+' · '+mode;if(mode==='sequence')$('sequenceStatus').textContent=autoSaveInterface?'导入完成，人物已绑定并保存':'导入完成，点击保存作品保留人物绑定';say(autoSaveInterface?'人物已导入并绑定当前作品，原始素材目录可移走':'人物已预览 · 点击保存作品保留绑定');
  }catch(error){if(mode==='sequence')$('sequenceStatus').textContent='导入失败：'+error.message;characterKey=undefined;await refreshCharacter();throw error;}finally{importControls.forEach(key=>$(key).disabled=false);$('sequenceFolderFields').disabled=false;}
});
$('resetCharacter').onclick=run(async()=>{if(!project)return;const owner=project.id;project.character=null;characterKey=undefined;changed('interface');await save();if(project?.id===owner){await refreshCharacter();say(autoSaveInterface?'已恢复内置角色':'已预览内置角色 · 点击保存作品保留设置');}});
for(const state of ['idle','speaking','poster'])$('previewCharacter'+state).onclick=()=>characterView.set(state);
$('characterZip').onchange=()=>{if($('characterZip').files[0])say('将按所选格式读取ZIP；直接选择的单个素材将忽略');};

$('openCharacterDrawer').onclick=()=>{$('characterDrawer').showModal();};
$('closeCharacterDrawer').onclick=()=>{$('characterDrawer').close();};
$('characterDrawer').addEventListener('click',event=>{if(event.target!==$('characterDrawer'))return;const box=event.target.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)event.target.close();});

$('characterDrawer').addEventListener('close',()=>{if($('status').parentNode===$('characterDrawer'))document.body.append($('status'));});
