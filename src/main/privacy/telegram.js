'use strict';

// Only a native settings action can change the destination. Never accept a
// base URL, request options, or Telegram markup from a page or the renderer.
const targetPattern = /^(?:-?[1-9]\d{0,15}|@[a-zA-Z][a-zA-Z0-9_]{3,31})$/;
const tokenPattern = /^[1-9]\d{3,15}:[A-Za-z0-9_-]{24,128}$/;
const privateText = 'RAM Browser · Private notification';
const testText = 'RAM Browser · Telegram test\nThis chat can receive notifications.';
const invalid = error => ({ok:false,error});

function settings(input, saved) {
  const token = typeof input?.token==='string' && input.token.trim() ? input.token.trim() : saved?.token;
  const chat = typeof input?.chat==='string' ? input.chat.trim() : '';
  const topic = typeof input?.topic==='string' ? input.topic.trim() : '';
  if (typeof token!=='string' || !tokenPattern.test(token))
    return invalid('Enter the full bot token from @BotFather, including the colon.');
  if (!targetPattern.test(chat) || (!chat.startsWith('@') && !Number.isSafeInteger(Number(chat))))
    return invalid('Enter a numeric chat ID or a public @channel or @group name.');
  if (topic && (!/^[1-9]\d{0,9}$/.test(topic) || Number(topic)>2147483647))
    return invalid('Enter a positive topic ID or leave it blank.');
  return {ok:true,value:{token,chat,topic,enabled:input.enabled===true,previews:input.previews===true}};
}

function formatAlert({source,heading,detail,redacted}, previews) {
  if (redacted) return privateText;
  const clean = value => typeof value==='string' ?
    value.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,300) : '';
  return [clean(source) || 'RAM Browser', ...(previews ? [clean(heading),clean(detail)] : [])]
    .filter(Boolean).join('\n');
}

async function post(fetch,config,text,signal) {
  const payload = {chat_id:config.chat,text,protect_content:true,link_preview_options:{is_disabled:true}};
  if (config.topic) payload.message_thread_id=Number(config.topic);
  try {
    const response=await fetch('https://api.telegram.org/bot'+config.token+'/sendMessage',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload),
      credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal
    });
    const data=await response.json().catch(()=>null);
    if (response.ok && data?.ok===true) return {ok:true};
    const code=data?.error_code || response.status;
    if (code===429) {
      const seconds=Number(data?.parameters?.retry_after);
      return {ok:false,error:'Telegram is limiting messages. Please wait.',
        retry:Number.isSafeInteger(seconds) && seconds>0 ? seconds : 30};
    }
    if (code===401 || code===404) return invalid('Telegram rejected the token. Replace it with the full bot token.');
    if (code===403) return invalid('Allow this bot to post in the destination chat.');
    if (code===400) return invalid('Check the chat and topic IDs. Start the bot or add it to the group first.');
    return invalid('Telegram did not confirm delivery.');
  } catch {
    // Network exceptions and Telegram descriptions can contain the bot URL.
    return invalid('Delivery not confirmed. Check your connection and RAM routing settings.');
  }
}

function createRelay({fetch,canSend,notify=()=>{},now=Date.now}) {
  let config=null, revision=0, generation=0, timer=null, sending=false, next=0;
  let pending=[], status='';
  const active=new Set();
  function state() {
    return {revision,configured:!!config,chat:config?.chat || '',topic:config?.topic || '',
      enabled:!!config?.enabled,previews:!!config?.previews,status};
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    timer=null;
    for (const controller of active) controller.abort();
    active.clear();
    for (const item of pending) item.confirm?.(false);
    pending=[];
    sending=false;
    status='';
  }
  function configure(value) {
    stop();
    revision++;
    const parsed=settings(value);
    config=parsed.ok ? parsed.value : null;
    next=0;
  }
  async function deliver(destination,text) {
    if (!canSend()) return invalid('Delivery blocked by the current RAM network or privacy settings.');
    const controller=new AbortController();
    active.add(controller);
    const timeout=setTimeout(()=>controller.abort(),12000);
    try { return await post(fetch,destination,text,controller.signal); }
    finally { clearTimeout(timeout); active.delete(controller); }
  }
  function report(message) { status=message; notify(message); }
  function schedule() {
    if (sending || timer || !pending.length) return;
    timer=setTimeout(flush,Math.max(180,next-now()));
  }
  async function flush() {
    timer=null;
    const ticket=generation;
    const batch=[];
    let length=0;
    while (pending.length && length+pending[0].text.length+2<=4000) {
      // A diagnostic receipt must cover only its own samples. Never mix
      // real alerts into a test message, even in the same batching interval.
      if (batch.length && !!pending[0].confirm !== !!batch[0].confirm) break;
      const item=pending.shift();
      batch.push(item);
      length+=item.text.length+2;
    }
    sending=true;
    // Telegram permits ~1 message/second per chat and 20/minute per group.
    next=now()+(/^[1-9]/.test(config.chat) ? 1100 : 3100);
    const result=await deliver(config,batch.map(item=>item.text).join('\n\n'));
    for (const item of batch) item.confirm?.(generation===ticket && result.ok);
    if (generation!==ticket) return;
    sending=false;
    if (result.retry) {
      next=Math.max(next,now()+1000*Math.min(result.retry,86400));
      if (result.retry<=60 && batch.every(item=>!item.retried && !item.confirm)) {
        for (const item of batch) item.retried=true;
        pending=batch.concat(pending);
        for (const item of pending.splice(100)) item.confirm?.(false);
      }
    }
    report(result.ok ? 'Last delivery confirmed by Telegram.' : result.error);
    schedule();
  }
  function forward(alert,tracked=false) {
    if (!config?.enabled) return false;
    if (pending.length>=100) { report('Telegram queue full. Some alerts were skipped.'); return false; }
    const item={text:formatAlert(alert,config.previews)};
    const receipt=tracked && new Promise(resolve=>{ item.confirm=resolve; });
    pending.push(item);
    schedule();
    return receipt;
  }
  return {state,configure,stop,forward,
    idle:()=>!pending.length && !sending && !active.size && next-now()<=3100,
    parse:value=>settings(value,config),
    test:destination=>deliver(destination,testText)
  };
}
module.exports={settings,formatAlert,post,createRelay};
