const $ = id => document.getElementById(id);
let project = null, generation = 0, controller = null, recording = null, requestId = null, selected = null;
let audioWait = null, recordPending = false;
const audio = $('answerAudio');
const qaCharacter = new CharacterPlayer($('qaAvatar'), '/avatar.svg', text=>status(text,true));
function status(text, error = false) { $('qaStatus').textContent = text; $('qaStatus').classList.toggle('error', error); }
async function api(url, options = {}) {
  const response = await fetch(url, options), value = await response.json();
  if (!response.ok) throw Error(value.error || '操作失败');
  return value;
}
function json(url, payload, signal) { return api(url, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload), signal}); }
function report(error) { if (error.name !== 'AbortError') status(error.message, true); }
function resetRecording() {
  const current = recording; recording = null;
  if (current) { clearInterval(current.timer); current.stream.getTracks().forEach(track => track.stop()); current.node.disconnect(); current.context.close().catch(()=>{}); }
  $('record').textContent = '🎙 开始录音'; $('recordTime').textContent = '';
  return current;
}
function stop() {
  generation++; controller?.abort(); controller = null;
  audio.pause(); audio.removeAttribute('src'); audio.load();
  if (audioWait) { audioWait(); audioWait = null; }
  $('qaScene').classList.remove('speaking'); qaCharacter.set('poster');
  resetRecording();
  if (requestId) { json('/api/qa/cancel', {request_id:requestId}).catch(()=>{}); requestId = null; }
  return generation;
}
function payload(extra = {}) { return {id:project.id, revision:project.revision, ...extra}; }
function styleScene() {
  const settings = project.settings, scene = $('qaScene'), caption = $('qaCaption');
  scene.style.backgroundColor = settings.background_color;
  scene.style.backgroundImage = settings.background ? 'url('+JSON.stringify(settings.background)+')' : '';
  scene.style.backgroundSize = settings.fit;
  $('qaAvatar').style.height='80%';$('qaAvatar').style.width='75%';$('qaAvatar').style.setProperty('--character-scale',String(settings.avatar_size/80));$('qaAvatar').style.flexShrink='0';
  $('qaAvatar').style.position='relative';$('qaAvatar').style.bottom=(settings.avatar_y??0)+'%';
  caption.style.setProperty('--bubble-offset',(settings.bubble_y??0)+'%');
  caption.style.setProperty('--bubble-ratio',(settings.bubble_x??85)/100);caption.hidden = settings.mode === 'hidden'; caption.classList.toggle('bubble', settings.mode === 'bubble');
  caption.style.color = settings.text_color; caption.style.fontSize = Math.min(settings.font_size, 28)+'px';
  caption.style.backgroundColor = (settings.plate_color||'#14231b')+Math.round(settings.opacity*255).toString(16).padStart(2,'0');
  $('voiceInfo').textContent = '声音：'+settings.voice+' · 音频自动保存在本机 data/audio';
}
async function openProject(id) {
  const own = stop(); qaCharacter.suspend(); project = null; selected = null; $('replay').disabled = true; $('candidates').replaceChildren();
  const loaded = await api('/api/project?id='+encodeURIComponent(id));
  if (own !== generation) return;
  project = loaded; $('qaChapter').replaceChildren(new Option('整个作品',''));
  for (const chapter of project.chapters) $('qaChapter').add(new Option(chapter.title,chapter.id));
  $('qaCaption').textContent = 'Ask a question about your article.'; $('source').textContent = project.title;
  styleScene();
  try { const data=project.character?await api('/api/characters?id='+project.character):null;if(own!==generation)return;await qaCharacter.bind(data); } catch(error){if(own!==generation)return;if(project.character)qaCharacter.clear();else await qaCharacter.bind(null);status(error.message,true);}
  if(own!==generation)return;
  status('已打开文章 · 录音或输入英文问题');
  history.replaceState(null,'','/qa?id='+encodeURIComponent(project.id));
}
async function playAnswer(answer) {
  if (!project) throw Error('请先选择作品');
  const own = stop(); selected = answer; $('replay').disabled = false;
  controller = new AbortController(); const signal = controller.signal;
  let total = 1;
  try {
    for (let segment = 0; segment < total; segment++) {
      if (own !== generation) return;
      status('正在准备原文声音…');
      const result = await json('/api/qa',payload({action:'audio',...answer,segment}),signal);
      if (own !== generation) return;
      total = result.total; $('qaCaption').textContent = result.record.text;
      status(`播报 ${segment+1} / ${total} · ${result.record.cached?'复用已保存声音':'声音已保存'}`);
      audio.src = result.record.audio_url;
      await new Promise((resolve,reject)=>{
        const cleanup=()=>{audio.removeEventListener('ended',done);audio.removeEventListener('error',fail);if(audioWait===done)audioWait=null;};
        const done=()=>{cleanup();resolve();}, fail=()=>{cleanup();reject(Error('音频播放失败，请点击重新播报'));};
        audioWait=done; audio.addEventListener('ended',done);audio.addEventListener('error',fail);
        audio.play().catch(error=>{cleanup();reject(error);});
      });
    }
    if (own === generation) status('播报结束 · 声音已保留，可再次使用');
  } catch(error) { if (own === generation) report(error); }
  finally { if (own === generation) $('qaScene').classList.remove('speaking'); }
}
async function search() {
  if (!project) throw Error('请先选择作品');
  const own = stop(); selected=null; $('replay').disabled=true; $('candidates').replaceChildren();
  const question=$('question').value.trim(); if(!question)throw Error('请录音或输入问题');
  controller=new AbortController(); status('正在查找文章…');
  const scope=$('qaChapter').value;
  const result=await json('/api/qa',payload({action:'search',question,chapter_id:scope}),controller.signal);
  if(own!==generation)return;
  if(result.status==='not_found') {
    $('source').textContent='当前作品未找到相关内容';
    status('暂时搜索不到相关内容');
    return playAnswer({kind:'not_found',question,scope_chapter:scope});
  }
  status('找到原文候选，请确认哪一段包含所需信息');
  for(const item of result.candidates) {
    const row=document.createElement('article');row.className='candidate';
    const source=document.createElement('small');source.textContent=`${item.chapter_title} · 段落 ${item.paragraph_number}`;
    const text=document.createElement('p');text.textContent=item.text;
    const pick=document.createElement('button');pick.textContent='朗读这一段原文';
    pick.onclick=()=>{ $('source').textContent=source.textContent;playAnswer({chapter_id:item.chapter_id,paragraph_id:item.paragraph_id,fingerprint:item.fingerprint}).catch(report); };
    row.append(source,text,pick);$('candidates').append(row);
  }
}
async function wavBlob(capture) {
  const length=capture.chunks.reduce((n,c)=>n+c.length,0);
  if(length<1)throw Error('没有录到声音，请重试');
  const offline=new OfflineAudioContext(1,Math.ceil(length*16000/capture.rate),16000);
  const buffer=offline.createBuffer(1,length,capture.rate),data=buffer.getChannelData(0);
  let offset=0;for(const chunk of capture.chunks){data.set(chunk,offset);offset+=chunk.length;}
  const source=offline.createBufferSource();source.buffer=buffer;source.connect(offline.destination);source.start();
  const rendered=await offline.startRendering(),samples=rendered.getChannelData(0);
  const bytes=new ArrayBuffer(44+samples.length*2),view=new DataView(bytes);
  const word=(at,text)=>{for(let i=0;i<text.length;i++)view.setUint8(at+i,text.charCodeAt(i));};
  word(0,'RIFF');view.setUint32(4,36+samples.length*2,true);word(8,'WAVE');word(12,'fmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);
  view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);word(36,'data');view.setUint32(40,samples.length*2,true);
  for(let i=0;i<samples.length;i++) { const s=Math.max(-1,Math.min(1,samples[i]));view.setInt16(44+i*2,s<0?s*32768:s*32767,true); }
  return new Blob([bytes],{type:'audio/wav'});
}
async function record() {
  if(recordPending)return;
  if(recording) {
    const own=generation,capture=resetRecording();status('正在识别英文提问…');
    const wav=await wavBlob(capture);if(own!==generation)return;
    requestId=crypto.randomUUID();controller=new AbortController();
    const result=await api('/api/qa/transcribe',{method:'POST',headers:{'Content-Type':'audio/wav','X-Request-ID':requestId},body:wav,signal:controller.signal});
    if(own!==generation)return;requestId=null;$('question').value=result.text;return search();
  }
  if(!project)throw Error('请先选择作品');
  const own=stop();recordPending=true;let stream,context;
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
    if(own!==generation){stream.getTracks().forEach(t=>t.stop());return;}
    context=new AudioContext();await context.audioWorklet.addModule('/mic-worklet.js');await context.resume();
    if(own!==generation){stream.getTracks().forEach(t=>t.stop());await context.close();return;}
    const node=new AudioWorkletNode(context,'question-capture'),input=context.createMediaStreamSource(stream);
    const capture={stream,context,node,chunks:[],rate:context.sampleRate,started:performance.now(),samples:0};
    node.port.onmessage=e=>{if(recording===capture && capture.samples<capture.rate*20){capture.chunks.push(e.data);capture.samples+=e.data.length;}};
    input.connect(node);node.connect(context.destination);recording=capture;
    capture.timer=setInterval(()=>{const seconds=Math.floor((performance.now()-capture.started)/1000);$('recordTime').textContent=seconds+' / 20 秒';if(seconds>=20)record().catch(report);},200);
    $('record').textContent='■ 结束录音并搜索';status('正在录音，请用英文提问');
    for(const track of stream.getAudioTracks())track.onended=()=>{if(recording===capture){stop();status('麦克风连接已断开，请重新录音',true);}};
  } catch(error) { stream?.getTracks().forEach(t=>t.stop());if(context)await context.close().catch(()=>{});throw Error('麦克风不可用：'+error.message+'；可继续文字提问'); }
  finally { recordPending=false; }
}
$('search').onclick=()=>search().catch(report);
$('record').onclick=()=>record().catch(report);
$('stopAnswer').onclick=()=>{stop();status('已停止；已生成的回答声音仍保留');};
$('replay').onclick=()=>{if(selected)playAnswer(selected).catch(report);};
$('qaProject').onchange=()=>openProject($('qaProject').value).catch(report);
$('qaChapter').onchange=()=>{stop();selected=null;$('replay').disabled=true;$('candidates').replaceChildren();status('检索范围已切换，请重新提问');};
audio.onplaying=()=> { $('qaScene').classList.add('speaking');qaCharacter.set('speaking'); };
audio.onpause=()=>{ $('qaScene').classList.remove('speaking');qaCharacter.set('poster'); };
audio.onended=audio.onwaiting=()=>{ $('qaScene').classList.remove('speaking');qaCharacter.set('idle'); };
window.addEventListener('pagehide',stop);
(async()=>{
  const [config,asr,projects]=await Promise.all([api('/api/config'),api('/api/qa/status'),api('/api/projects')]);
  $('qaDevVersion').textContent=config.version;$('appName').textContent=config.display_name;document.title=config.display_name+' · 文章问答';
  $('asrStatus').textContent=asr.available?'本地英文识别已就绪 · 无需联网':'本地识别资源尚未准备；可先文字提问。';
  $('record').disabled=!asr.available||!navigator.mediaDevices?.getUserMedia;
  for(const p of projects)$('qaProject').add(new Option(p.title,p.id));
  const requested=new URLSearchParams(location.search).get('id'),chosen=projects.find(p=>p.id===requested)||projects[0];
  if(chosen){$('qaProject').value=chosen.id;await openProject(chosen.id);}else status('请先返回工作室创建或导入作品');
})().catch(report);
