'use strict';

let telegramDraftChat='';
async function openTelegramSetup() {
  telegramDraftChat=await phantom.telegram.setup();
  if (!telegramDraftChat || lockScreenMode) return;
  openSettings();
  $('[data-section="telegram"]').click();
  $('.settings-main').scrollTop=0;
}

function initTelegram() {
  const panel=$('#tgPanel');
  const token=$('#tgToken');
  const chat=$('#tgChat');
  const topic=$('#tgTopic');
  const enabled=$('#tgEnabled');
  const previews=$('#tgDetails');
  const feedback=$('#tgFeedback');
  const active=()=>$('#settingsView').classList.contains('open') &&
    $('#s-telegram').classList.contains('active') && !lockScreenMode;
  let saved=null, epoch=0;
  function clear() {
    epoch++;
    saved=null;
    token.value=chat.value=topic.value='';
    enabled.checked=previews.checked=false;
    $('#tgState').textContent='Unlock a regular profile to configure Telegram.';
    $('#tgRemove').hidden=true;
    feedback.textContent='';
    panel.disabled=true;
  }
  function display(state) {
    saved=state;
    panel.disabled=false;
    token.value='';
    token.placeholder=state.configured ? 'Token saved · leave blank to keep it' : 'Paste the full token from @BotFather';
    chat.value=telegramDraftChat || state.chat;
    telegramDraftChat='';
    topic.value=state.topic;
    enabled.checked=state.enabled;
    previews.checked=state.previews;
    $('#tgRemove').hidden=!state.configured;
    $('#tgState').textContent=state.enabled ? 'On · '+state.chat+(state.topic?' · Topic '+state.topic:'') : 'Off · Save changes to apply your settings.';
    feedback.textContent=state.status;
  }
  async function refresh() {
    if (!active()) return clear();
    const ticket=++epoch;
    const state=await phantom.telegram.get().catch(()=>null);
    if (ticket!==epoch || !active()) return;
    if (!state) return clear();
    if (state.revision!==saved?.revision || state.owner!==saved?.owner) display(state);
    if (telegramDraftChat) { chat.value=telegramDraftChat; telegramDraftChat=''; }
  }
  async function manage(action) {
    if (!active() || !saved || panel.disabled) return;
    const previous=saved;
    const input={owner:saved.owner,revision:saved.revision};
    if (action!=='remove') Object.assign(input,{token:token.value,chat:chat.value,topic:topic.value,
      enabled:enabled.checked,previews:previews.checked});
    panel.disabled=true;
    feedback.textContent=action==='test' ? 'Sending a sample to Telegram…' : 'Saving…';
    const result=await phantom.telegram.manage(action,input).catch(()=>null);
    if (!active() || !saved || saved.owner!==previous.owner ||
        (saved!==previous && saved.revision!==result?.state?.revision)) return;
    panel.disabled=false;
    if (!result?.ok) {
      feedback.textContent=result?.error || 'Unable to complete this request.';
      return;
    }
    if (result.state) display(result.state);
    feedback.textContent=action==='test' ? 'Telegram accepted the test. Save changes to apply these settings.' :
      action==='remove' ? 'Disconnected. The saved token and chat were removed.' : 'Telegram settings saved.';
  }
  $('#tgSave').onclick=()=>manage('save');
  $('#tgTest').onclick=()=>manage('test');
  $('#tgRemove').onclick=()=>manage('remove');
  panel.oninput=()=>{feedback.textContent='Unsaved changes';};
  const observer=new MutationObserver(refresh);
  for (const element of [$('#settingsView'),$('#s-telegram'),$('#pinOverlay')])
    observer.observe(element,{attributes:true,attributeFilter:['class']});
  phantom.telegram.onChange(refresh);
  phantom.telegram.onStatus(message=>{
    if (active() && saved && !panel.disabled) feedback.textContent=message;
  });
  phantom.security.onLock(clear);
  phantom.privacy.onPanic(clear);
  phantom.session.onReset(clear);
}
