// Folder files remain untouched. Only archive entry names are normalized.
const sequenceGroups=new Map();
let sequenceArchiveUrl=null;
const sequenceLimit=128*1024*1024;
const sequenceCollator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
function sequenceNumbers(name){return Array.from(name.matchAll(/\d+/g),match=>match[0]);}
function sequenceCompare(a,b){return sequenceCollator.compare(a.file.name,b.file.name)||a.file.name.localeCompare(b.file.name);}
function inferSequenceSlot(frames){
  const counts=frames.map(frame=>sequenceNumbers(frame.file.name).length);
  if(!counts.length||new Set(counts).size!==1)return {slot:null,ambiguous:true};
  const changing=[];
  for(let slot=0;slot<counts[0];slot++)if(new Set(frames.map(frame=>BigInt(sequenceNumbers(frame.file.name)[slot]).toString())).size>1)changing.push(slot);
  const mixed=new Set(frames.map(frame=>frame.file.name.toLowerCase().replace(/\d+/g,'#'))).size>1;
  const slot=changing.length===1?changing[0]:changing.length===0&&counts[0]===1?0:null;
  return {slot:mixed?null:slot,ambiguous:mixed||slot===null};
}
function sequenceObjectUrl(frame){return frame.url||(frame.url=URL.createObjectURL(frame.file));}
function stopSequencePreview(group){clearInterval(group.timer);group.timer=null;group.play.textContent='播放预览';}
function invalidateSequenceArchive(){
  if(sequenceArchiveUrl)URL.revokeObjectURL(sequenceArchiveUrl);
  sequenceArchiveUrl=null;$('sequenceDownload').hidden=true;$('sequenceDownload').removeAttribute('href');
}
function sequenceNotice(group){
  const selected=group.sort.value,slot=selected.startsWith('number-')?Number(selected.slice(7)):group.inferred.slot;
  const warnings=[];
  if(group.inferred.ambiguous&&selected==='auto')warnings.push('数字规则不唯一，当前按完整文件名自然排序，请核对或选择数字段。');
  if(slot!==null){
    const values=group.frames.map(frame=>sequenceNumbers(frame.file.name)[slot]);
    if(values.some(value=>value===undefined))warnings.push('部分文件缺少该数字段，排在末尾，请核对。');
    const existing=values.filter(value=>value!==undefined).map(value=>BigInt(value).toString());
    if(new Set(existing).size!==existing.length)warnings.push('编号重复：按完整文件名排列同号帧，也可手动调整。');
    const sorted=[...new Set(existing)].map(value=>BigInt(value)).sort((a,b)=>a<b?-1:a>b?1:0);
    if(sorted.some((value,index)=>index&&value-sorted[index-1]>1n))warnings.push('编号有间隔，会按当前顺序连续播放。');
  }
  if(group.manual)warnings.unshift('已手动调整顺序。');
  group.warning.textContent=warnings.join(' ');
}
function sortSequenceGroup(group){
  stopSequencePreview(group);group.manual=false;
  const mode=group.sort.value,slot=mode.startsWith('number-')?Number(mode.slice(7)):mode==='auto'?group.inferred.slot:null;
  group.frames.sort((a,b)=>{
    if(slot!==null){
      const av=sequenceNumbers(a.file.name)[slot],bv=sequenceNumbers(b.file.name)[slot];
      if(av===undefined&&bv!==undefined)return 1;if(bv===undefined&&av!==undefined)return -1;
      if(av!==undefined&&bv!==undefined){const an=BigInt(av),bn=BigInt(bv);if(an!==bn)return an<bn?-1:1;}
    }
    return sequenceCompare(a,b);
  });
  invalidateSequenceArchive();renderSequenceGroup(group);
}
function moveSequenceFrame(group,from,to){
  if(from<0||to<0||from>=group.frames.length||to>=group.frames.length||from===to)return;
  stopSequencePreview(group);const [frame]=group.frames.splice(from,1);group.frames.splice(to,0,frame);group.manual=true;
  invalidateSequenceArchive();renderSequenceGroup(group);
}
function renderSequenceGroup(group){
  const frames=group.frames,rate=Number(group.fps.value);
  group.summary.textContent=frames.length?`${group.folder} · ${frames.length} 帧 · ${group.width}×${group.height} · ${(frames.length/rate).toFixed(2)} 秒`:'尚未选择文件夹';
  group.first.hidden=group.last.hidden=!frames.length;group.preview.hidden=!frames.length;group.play.disabled=!frames.length;
  if(frames.length){group.first.src=group.preview.src=sequenceObjectUrl(frames[0]);group.last.src=sequenceObjectUrl(frames.at(-1));group.first.alt='首帧：'+frames[0].file.name;group.last.alt='末帧：'+frames.at(-1).file.name;}
  group.list.replaceChildren();frames.forEach((frame,index)=>{
    const row=document.createElement('li');row.draggable=true;row.dataset.index=index;
    const text=document.createElement('span');text.textContent=`${index+1}. ${frame.file.name}`;
    row.append(text);
    for(const [label,delta] of [['上移',-1],['下移',1]]){
      const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-label',`${frame.file.name} ${label}`);
      button.disabled=index+delta<0||index+delta>=frames.length;button.onclick=()=>moveSequenceFrame(group,index,index+delta);row.append(button);
    }
    row.ondragstart=event=>event.dataTransfer.setData('text/plain',JSON.stringify({key:group.key,index}));
    row.ondragover=event=>event.preventDefault();row.ondrop=event=>{
      event.preventDefault();try{const value=JSON.parse(event.dataTransfer.getData('text/plain'));if(value.key===group.key)moveSequenceFrame(group,value.index,index);}catch{}
    };
    group.list.append(row);
  });sequenceNotice(group);
}
async function sequencePngSize(file){
  const bytes=new Uint8Array(await file.slice(0,24).arrayBuffer());
  if(bytes.length<24||[137,80,78,71,13,10,26,10].some((value,index)=>bytes[index]!==value)||String.fromCharCode(...bytes.slice(12,16))!=='IHDR')throw Error(file.name+' 不是有效PNG');
  const data=new DataView(bytes.buffer),width=data.getUint32(16),height=data.getUint32(20);
  if(width<1||height<1||width>2048||height>2048)throw Error(file.name+' 尺寸须在1–2048像素内');
  return [width,height];
}
async function loadSequenceFolder(group){
  const request=++group.request;stopSequencePreview(group);invalidateSequenceArchive();group.loading=true;
  for(const frame of group.frames)if(frame.url)URL.revokeObjectURL(frame.url);
  group.frames=[];group.warning.textContent='正在读取文件夹…';group.list.replaceChildren();
  try{
    const all=Array.from(group.input.files),files=all.filter(file=>/\.png$/i.test(file.name)&&(!file.webkitRelativePath||file.webkitRelativePath.split('/').length===2));
    if(!files.length||files.length>300)throw Error('所选目录需直接包含1–300张PNG图片');
    if(files.reduce((sum,file)=>sum+file.size,0)>32*1024*1024)throw Error('PNG文件总量已超过32MiB，请减少帧数或尺寸');
    const frames=[];let shape=null,decoded=0;
    for(const file of files){const current=await sequencePngSize(file);if(request!==group.request)return;
      if(shape&&shape.join()!==current.join())throw Error('同组图片尺寸不一致：'+file.name);
      shape=current;decoded+=current[0]*current[1]*4;if(decoded>sequenceLimit)throw Error('估算解码体积超过128MiB，请减少帧数或尺寸');frames.push({file});
    }
    group.frames=frames;group.width=shape[0];group.height=shape[1];group.decoded=decoded;
    group.folder=files[0].webkitRelativePath.split('/')[0]||'所选目录';group.inferred=inferSequenceSlot(frames);
    group.sort.replaceChildren(new Option(group.inferred.slot===null?'自动：完整名称自然排序':`自动：第${group.inferred.slot+1}段数字`,'auto'),new Option('完整名称自然排序','name'));
    const count=Math.max(...frames.map(frame=>sequenceNumbers(frame.file.name).length));
    for(let slot=0;slot<count;slot++)group.sort.add(new Option(`按第${slot+1}段数字（如 ${sequenceNumbers(frames[0].file.name)[slot]??'缺失'}）`,`number-${slot}`));
    sortSequenceGroup(group);
    if(all.length!==files.length)group.warning.textContent+=` 已忽略${all.length-files.length}个非PNG或子目录文件。`;
  }catch(error){if(request===group.request){group.frames=[];renderSequenceGroup(group);group.warning.textContent=error.message;}}
  finally{if(request===group.request)group.loading=false;}
}
for(const [key,title] of [['idle','待机动画'],['speaking','讲述动画']]){
  const section=document.createElement('section');section.className='sequence-group';
  section.innerHTML=`<h3>${title}</h3><label>选择${title}文件夹<input id="sequence-${key}-folder" type="file" webkitdirectory multiple /></label><p class="hint sequence-summary"></p><div class="sequence-options"><label>排序依据<select aria-label="${title}排序依据"><option value="auto">自动识别</option></select></label><label>帧率<input aria-label="${title}帧率" type="number" min="1" max="30" value="12" /></label><button type="button" class="sequence-reverse">倒序</button></div><p class="sequence-warning" aria-live="polite"></p><div class="sequence-thumbnails"><figure><img hidden alt="首帧"/><figcaption>首帧</figcaption></figure><figure><img hidden alt="末帧"/><figcaption>末帧</figcaption></figure><figure><img hidden alt="动画预览"/><figcaption>动画预览</figcaption></figure></div><button type="button" class="sequence-play" disabled>播放预览</button><details><summary>帧顺序（可拖动或上下移动）</summary><ol class="sequence-list"></ol></details>`;
  $('sequenceGroups').append(section);const images=section.querySelectorAll('img');
  const group={key,frames:[],request:0,inferred:{slot:null,ambiguous:false},input:section.querySelector('input[type=file]'),fps:section.querySelector('input[type=number]'),sort:section.querySelector('select'),summary:section.querySelector('.sequence-summary'),warning:section.querySelector('.sequence-warning'),first:images[0],last:images[1],preview:images[2],play:section.querySelector('.sequence-play'),list:section.querySelector('ol')};
  sequenceGroups.set(key,group);group.input.onchange=()=>loadSequenceFolder(group);group.sort.onchange=()=>sortSequenceGroup(group);
  group.fps.oninput=()=>{stopSequencePreview(group);invalidateSequenceArchive();renderSequenceGroup(group);};
  section.querySelector('.sequence-reverse').onclick=()=>{stopSequencePreview(group);group.frames.reverse();group.manual=true;invalidateSequenceArchive();renderSequenceGroup(group);};
  group.play.onclick=()=>{if(group.timer){stopSequencePreview(group);return;}const fps=Number(group.fps.value);if(!Number.isInteger(fps)||fps<1||fps>30){group.warning.textContent='帧率须为1–30的整数';return;}let index=0;group.play.textContent='停止预览';group.timer=setInterval(()=>{group.preview.src=sequenceObjectUrl(group.frames[index++%group.frames.length]);},1000/fps);};
}
function syncSequenceSource(){
  const sequence=$('characterMode').value==='sequence',folders=sequence&&$('sequenceSource').value==='folders';
  $('characterDrawer').classList.toggle('sequence-folder-mode',folders);
  $('sequenceControls').hidden=!sequence;$('sequenceFolderFields').hidden=!folders;$('characterZipRow').hidden=folders;$('characterZipHint').hidden=folders;
  $('importCharacter').textContent=folders?'生成并导入':'导入并绑定当前作品';
  if(!folders)for(const group of sequenceGroups.values())stopSequencePreview(group);
}
$('sequenceSource').onchange=syncSequenceSource;
$('characterName').addEventListener('input',invalidateSequenceArchive);$('characterPoster').addEventListener('change',invalidateSequenceArchive);
$('characterDrawer').addEventListener('close',()=>{for(const group of sequenceGroups.values())stopSequencePreview(group);});
// PNG files already contain compressed pixels. Store ZIP entries locally without an online dependency.
const sequenceCrcTable=Uint32Array.from({length:256},(_,value)=>{for(let bit=0;bit<8;bit++)value=(value&1)?0xedb88320^(value>>>1):value>>>1;return value>>>0;});
async function sequenceCrc(bytes){let crc=0xffffffff;for(let start=0;start<bytes.length;start+=1048576){for(let i=start;i<Math.min(start+1048576,bytes.length);i++)crc=sequenceCrcTable[(crc^bytes[i])&255]^(crc>>>8);await new Promise(resolve=>setTimeout(resolve,0));}return (crc^0xffffffff)>>>0;}
async function sequenceZip(entries){
  const chunks=[],central=[];let offset=0;
  for(let index=0;index<entries.length;index++){
    $('sequenceStatus').textContent=`正在生成素材包 ${index+1}/${entries.length}`;
    const [name,file]=entries[index],bytes=new Uint8Array(await file.arrayBuffer()),filename=new TextEncoder().encode(name),crc=await sequenceCrc(bytes);
    const local=new Uint8Array(30+filename.length),v=new DataView(local.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,bytes.length,true);v.setUint32(22,bytes.length,true);v.setUint16(26,filename.length,true);local.set(filename,30);
    const record=new Uint8Array(46+filename.length),r=new DataView(record.buffer);
    r.setUint32(0,0x02014b50,true);r.setUint16(4,20,true);r.setUint16(6,20,true);r.setUint16(14,33,true);r.setUint32(16,crc,true);r.setUint32(20,bytes.length,true);r.setUint32(24,bytes.length,true);r.setUint16(28,filename.length,true);r.setUint32(42,offset,true);record.set(filename,46);
    chunks.push(local,bytes);central.push(record);offset+=local.length+bytes.length;
    if(offset>32*1024*1024)throw Error('生成素材包超过32MiB，请减少帧数或尺寸');
  }
  const end=new Uint8Array(22),view=new DataView(end.buffer),centralSize=central.reduce((sum,part)=>sum+part.length,0);
  view.setUint32(0,0x06054b50,true);view.setUint16(8,entries.length,true);view.setUint16(10,entries.length,true);view.setUint32(12,centralSize,true);view.setUint32(16,offset,true);
  const zip=new Blob([...chunks,...central,end],{type:'application/zip'});if(zip.size>32*1024*1024)throw Error('生成素材包超过32MiB');return zip;
}
async function buildSequenceArchive(){
  $('sequenceFolderFields').disabled=true;invalidateSequenceArchive();
  try{
    const manifest={schema:'animaformer.character.v1',name:$('characterName').value,states:{}},entries=[];let decoded=0;
    for(const group of sequenceGroups.values()){
      if(group.loading)throw Error('文件夹仍在读取，请稍候再导入');if(!group.frames.length)throw Error('请先选择待机和讲述两个PNG文件夹');
      const fps=Number(group.fps.value);if(!Number.isInteger(fps)||fps<1||fps>30)throw Error('帧率须为1–30的整数');
      decoded+=group.decoded;if(decoded>sequenceLimit)throw Error('两组素材合计估算解码体积超过128MiB');
      stopSequencePreview(group);manifest.states[group.key]={directory:group.key,pattern:'frame_%04d.png',start_frame:1,frame_count:group.frames.length,fps};
      group.frames.forEach((frame,index)=>entries.push([`${group.key}/frame_${String(index+1).padStart(4,'0')}.png`,frame.file]));
    }
    const poster=$('characterPoster').files[0];if(poster){await sequencePngSize(poster);entries.push(['poster.png',poster]);manifest.poster='poster.png';}
    entries.unshift(['manifest.json',new Blob([JSON.stringify(manifest,null,2)],{type:'application/json'})]);
    const archive=await sequenceZip(entries);sequenceArchiveUrl=URL.createObjectURL(archive);$('sequenceDownload').href=sequenceArchiveUrl;$('sequenceDownload').hidden=false;
    $('sequenceStatus').textContent='素材包已生成，正在导入并校验…';return archive;
  }catch(error){$('sequenceStatus').textContent='生成失败：'+error.message;throw error;}
  finally{if(!$('importCharacter').disabled)$('sequenceFolderFields').disabled=false;}
}
