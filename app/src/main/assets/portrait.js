'use strict';

const Portrait=(()=>{
  const normal=src=>/^data:image\/jpeg;base64,[a-zA-Z0-9+/=]{8,200000}$/.test(src||'')?src:'';
  let mode='keep',original='';
  function circle(src=normal(Host.portrait?.())){
    return src?`<img class="localFace" alt="我的头像" src="${src}">`:`<span class="defaultFace" aria-label="系统默认头像">${icon('person',36)}</span>`;
  }
  function editor(){
    mode='keep';original=normal(Host.portrait?.());
    show('个人资料',`<div class="faceEditor"><span id="currentFace" class="profileSun">${circle(original)}</span>
      <div>${btn('facePick','本地选图','photo','tint mini')+btn('faceDefault','系统默认','person','light mini')}</div></div>
      <p class="hint">照片居中裁成头像，仅本机保存，不随备份、分享或 AI 请求发送。</p>`+
      input('nickname','昵称',db.profile.name,32)+input('originCity','常用出发地（可选）',db.profile.origin||'',30)+
      `<label>旅行品味<textarea id="taste" maxlength="300" rows="4" placeholder="喜欢怎样的旅行？">${h(db.profile.taste)}</textarea></label>
        <p class="hint">常用出发地用于预填查价。旅行品味会随主动提问发给小米 MiMo。</p>`,okBtn('saveProfile','保存'));
    if(db.profile.region)Regions.mark($('originCity'),{title:db.profile.region});
  }
  function set(src){
    if(!$('currentFace')){Host.forgetPreview?.();return;}
    if(src&&!normal(src))return toast('未能载入图片，请重新选择。');
    mode=src?'photo':'default';
    $('currentFace').innerHTML=circle(src);
  }
  function save(){
    const profile={name:val('nickname')||'旅行者',taste:val('taste'),origin:Regions.cityValue('originCity'),
      region:Regions.selected('originCity')?.title||''};
    if(mode!=='keep'){
      requireThat(Host.setPortrait?.(mode==='default')===true,'无法保存头像，请检查存储空间后重试。');
      mode='keep';
    }
    act(()=>{db.profile=profile;},'个人资料已保存');
  }
  return {circle,editor,set,save};
})();
