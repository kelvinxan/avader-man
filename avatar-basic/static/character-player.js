class CharacterPlayer {
  static EMPTY='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%221%22 height=%221%22/%3E';
  constructor(original, fallback='/avatar.svg', error=()=>{}) {
    this.fallback=fallback;this.error=error;this.generation=0;this.state='idle';this.loading=true;this.mediaRequest=0;this.custom=false;
    const style=getComputedStyle(original),host=document.createElement('div');host.id=original.id;host.className=original.className;
    for(const key of ['position','height','width','bottom','left','transform','maxWidth'])host.style[key]=style[key];
    // Computed transforms contain pixel translations from the original image size.
    // Keep centering relative to the resized host and responsive stage instead.
    if(style.position==='absolute')host.style.transform='translateX(-50%)';
    host.style.animation='none';if(style.position==='static')host.style.position='relative';host.style.width='75%';host.style.height=original.style.height||'80%';host.style.maxWidth='none';original.replaceWith(host);this.host=host;host.style.visibility='hidden';
    this.image=document.createElement('img');this.image.alt='卡通讲述伙伴';this.video=document.createElement('video');
    // Overlay media in one positioned layer. Do not override display: [hidden] must work
    // in standalone/offline players as well as pages that supply their own hidden rule.
    for(const el of [this.image,this.video]){el.style.cssText='position:absolute;inset:0;width:100%;height:100%;max-width:100%;object-fit:contain;transform:none;transform-origin:center;scale:var(--character-scale,1)';host.append(el);}
    this.video.muted=true;this.video.loop=true;this.video.playsInline=true;this.video.hidden=true;
    this.video.onerror=this.image.onerror=()=>{if(this.data){this.data=null;this.loading=false;this.set('poster');this.error('人物素材播放失败，已显示透明空图');}};
  }
  clear(){this.suspend();clearTimeout(this.timer);this.video.pause();this.data=null;this.custom=true;this.loading=false;this.set('poster');}
  suspend(){this.renderedData=undefined;this.generation++;this.loading=true;this.host.style.visibility='hidden';this.mediaRequest++;}
  async bind(data) {
    this.suspend();this.custom=Boolean(data);const own=this.generation;clearTimeout(this.timer);this.video.pause();this.data=null;this.image.hidden=true;this.video.hidden=true;
    if(!data){this.loading=false;this.set(this.state);return;}
    const assets=[];
    for(const state of Object.values(data.states))for(const src of state.frames)assets.push(src);
    if(data.poster)assets.push(data.poster);
    // Decode the actual selected media before enabling it, not just the extension.
    await Promise.all(assets.map(src=>new Promise((resolve,reject)=>{
      if(data.mode==='video' && !src.includes('poster.png') && !src.startsWith('data:image/png')){
        const v=document.createElement('video');v.preload='metadata';v.muted=true;
        const timeout=setTimeout(()=>{v.removeAttribute('src');reject(Error('视频解码超时'));},10000);
        v.onloadedmetadata=()=>{clearTimeout(timeout);const valid=v.videoWidth<=2048&&v.videoHeight<=2048&&Number.isFinite(v.duration)&&v.duration<=60;v.removeAttribute('src');v.load();valid?resolve():reject(Error('视频最多2048像素、60秒'));};
        v.onerror=()=>{clearTimeout(timeout);reject(Error('浏览器无法解码视频'));};v.src=src;
      }else{const img=new Image();img.onload=()=>resolve();img.onerror=()=>reject(Error('人物图片解码失败'));img.src=src;}
    })));
    if(own!==this.generation)return;
    this.data=data;this.loading=false;this.set(this.state);
  }
  set(state) {
    this.state=state;if(this.loading)return;
    if(this.renderedData===this.data&&this.renderedState===state&&this.renderedCustom===this.custom)return;
    this.renderedData=this.data;this.renderedState=state;this.renderedCustom=this.custom;
    const request=++this.mediaRequest;
    const reveal=()=>{if(request===this.mediaRequest&&!this.loading)this.host.style.visibility='visible';};
    const showImage=src=>{this.host.style.visibility='hidden';this.image.src=src;this.image.decode().then(reveal).catch(()=>{});};
    clearTimeout(this.timer);this.video.pause();
    const data=this.data;this.video.hidden=true;this.image.hidden=false;
    if(!data){showImage(this.custom?CharacterPlayer.EMPTY:this.fallback);return;}
    if(state==='poster'){showImage(data.poster||CharacterPlayer.EMPTY);return;}
    const clip=data.states[state==='speaking'?'speaking':'idle'];
    if(data.mode==='video'){
      this.host.style.visibility='hidden';this.image.hidden=true;this.video.hidden=false;
      if(this.video.getAttribute('src')!==clip.frames[0])this.video.src=clip.frames[0];
      // Once only the selected video is active, the browser paints its decoded frames.
      // Keeping the video invisible until loadeddata can stall Chrome's hidden-media decoding.
      this.video.currentTime=0;reveal();this.video.play().catch(()=>this.error('请点击播放以启用人物视频'));return;
    }
    this.host.style.visibility='hidden';
    let index=0;const draw=()=>{this.image.src=clip.frames[index++%clip.frames.length];if(data.mode==='sequence')this.timer=setTimeout(draw,1000/clip.fps);};draw();this.image.decode().then(reveal).catch(()=>{});
  }
}
window.CharacterPlayer=CharacterPlayer;
