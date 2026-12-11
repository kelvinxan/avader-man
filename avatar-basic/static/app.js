const $ = id => document.getElementById(id);
let records = [];
let selected = null, loading = false, recordPage = 1;
const audio = $('audio');
function status(message, error = false) { $('status').textContent = message; $('status').classList.toggle('error', error); }
async function request(url, options) { const response = await fetch(url, options); const data = await response.json(); if (!response.ok) throw new Error(data.error || '请求失败'); return data; }
function setState() {}
function stop() { audio.pause(); audio.currentTime = 0; setState(false); }
async function selectRecord(record, autoplay = false) {
  stop(); selected = record;
  audio.src = record.audio_url;

  $('nowTitle').textContent = '已保存 · ' + record.duration + ' 秒';
  $('download').href = record.audio_url + '?download=1'; $('download').hidden = false;
  $('metadata').href = '/audio/' + record.id + '.json?download=1'; $('metadata').hidden = false;
  $('copyLink').disabled = false; $('stop').disabled = false;
  if (autoplay) { try { await audio.play(); } catch { status('语音已保存，请点击播放器开始播放。'); } }
}
function render() {
  const query = $('search').value.trim().toLowerCase();
  const filtered = records.filter(r => (r.text + r.voice).toLowerCase().includes(query));
  $('count').textContent = records.length;
  $('history').replaceChildren();
  if (!filtered.length) { const p = document.createElement('p'); p.className = 'empty'; p.textContent = records.length ? '没有找到匹配的语音' : '还没有声音。生成第一段语音，它会自动保存在这里。'; $('history').append(p); }
  const pages=Math.max(1,Math.ceil(filtered.length/20));recordPage=Math.max(1,Math.min(recordPage,pages));$('recordPage').textContent=`第 ${recordPage} / ${pages} 页 · ${filtered.length} 条`;$('previousRecords').disabled=recordPage<=1;$('nextRecords').disabled=recordPage>=pages;
  for (const record of filtered.slice((recordPage-1)*20,recordPage*20)) {
    const row = document.createElement('div'); row.className = 'record';
    const play = document.createElement('button'); play.className = 'play'; play.textContent = '▶'; play.setAttribute('aria-label', '播放：' + record.text.slice(0, 30)); play.onclick = () => selectRecord(record, true);
    const body = document.createElement('div'); body.className = 'record-body';
    const text = document.createElement('p'); text.textContent = record.text; text.title = record.text;
    const meta = document.createElement('small'); meta.textContent = `${new Date(record.created_at).toLocaleString('zh-CN', {hour12:false})} · ${record.voice.replace('Microsoft ', '')} · ${record.duration} 秒 · 语速 ${record.rate}`;
    body.append(text, meta);
    const actions = document.createElement('div'); actions.className = 'record-actions';
    const edit = document.createElement('button'); edit.textContent = '填入'; edit.className = 'quiet'; edit.onclick = () => { $('text').value = record.text; $('voice').value = record.voice; $('rate').value = record.rate; updateControls(); $('text').focus(); };
    const download = document.createElement('a'); download.href = record.audio_url + '?download=1'; download.textContent = 'WAV ↓';
    actions.append(edit, download); row.append(play, body, actions); $('history').append(row);
  }
}
async function refresh() { records = await request('/api/history'); render(); }
function updateControls() { $('counter').textContent = $('text').value.length + ' / 3000'; const rate = Number($('rate').value); $('rateLabel').textContent = rate === 0 ? '标准' : (rate > 0 ? '+' : '') + rate; }
$('generate').onclick = async () => {
  if (loading) return;
  if (!$('text').value.trim()) return status('请先输入要朗读的文本。', true);
  loading = true; $('generate').disabled = true; stop(); status('正在本地生成语音并保存，请稍候…');
  try {
    const record = await request('/api/generate', { method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({text: $('text').value, voice: $('voice').value, rate: Number($('rate').value)}) });
    status(record.cached ? '已复用保存的音频，无需重新生成。' : '语音已保存到本地声音库。');
    recordPage=1;await refresh(); await selectRecord(record, true);
  } catch (error) { status(error.message, true); }
  finally { loading = false; $('generate').disabled = false; }
};
$('stop').onclick = stop;
audio.addEventListener('playing', () => setState(true));
for (const event of ['pause', 'ended', 'waiting']) audio.addEventListener(event, () => setState(false));
audio.addEventListener('error', () => { setState(false); status('音频无法播放，请确认本地服务仍在运行。', true); });
$('copyLink').onclick = async () => { if (!selected) return; const link = new URL(selected.audio_url, location.origin).href; try { await navigator.clipboard.writeText(link); status('已复制音频链接；本地服务运行时可直接调用。'); } catch { status('音频链接：' + link); } };
$('refresh').onclick = () => refresh().catch(e => status(e.message, true));
$('search').addEventListener('input',()=>{recordPage=1;render();});
$('previousRecords').onclick=()=>{recordPage--;render();};$('nextRecords').onclick=()=>{recordPage++;render();};
$('openAudioFolder').onclick=()=>request('/api/story',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'open_audio_folder'})}).catch(e=>status(e.message,true));
$('text').addEventListener('input', updateControls); $('rate').addEventListener('input', updateControls);
async function init() {
  updateControls();
  try {
    const config = await request('/api/config'); document.title=config.display_name+' · 声音库'; document.querySelector('.brand').firstChild.textContent='◉ '+config.display_name+' ';  $('voice').replaceChildren();
    const voiceLabels = {'Microsoft Aria':'Aria · 美式英语自然女声', 'Microsoft Jenny':'Jenny · 美式英语自然女声', 'Microsoft Guy':'Guy · 美式英语自然男声', 'Microsoft Sonia':'Sonia · 英式英语自然女声', 'Microsoft Ryan':'Ryan · 英式英语自然男声', 'Microsoft Xiaoxiao':'晓晓 · 本地自然女声', 'Microsoft Yunxi':'云希 · 本地自然男声', 'Microsoft Huihui Desktop':'慧慧 · 系统女声', 'Microsoft Zira Desktop':'Zira · 系统英文女声'};
    const groups={zh:document.createElement('optgroup'),en:document.createElement('optgroup')};groups.zh.label='中文语音';groups.en.label='英文语音';$('voice').append(groups.zh,groups.en);
    for (const v of config.voices) { const option = document.createElement('option'); option.value = v.name; option.textContent = (voiceLabels[v.name] || v.name.replace('Microsoft ', '')) + ' · ' + v.culture; const multi=/multilingual|多语言/i.test(v.name);const chinese=v.culture.toLowerCase().startsWith('zh')&&!multi;if(multi)option.textContent+=' · 多语言';else if(!chinese&&!v.culture.toLowerCase().startsWith('en'))option.textContent+=' · 其他语言';groups[chinese?'zh':'en'].append(option); }
    if(config.voices.length)$('voice').value=config.voices[0].name;
    $('voice').disabled = false; $('generate').disabled = false; $('directory').textContent = config.audio_directory;
    await refresh(); status('准备好了。生成语音后会自动保存 WAV 与调用信息。');
  } catch(e) { status('连接失败，请运行启动脚本后刷新页面。' + e.message, true); }
}
init();
