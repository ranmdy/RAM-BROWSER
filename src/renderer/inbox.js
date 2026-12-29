'use strict';

let workspace = null;
let workspaceEpoch = 0;
let historyEpoch = 0;
let profileStyle;
function closeInboxPanel() {
  historyEpoch++;
  $('#inboxShade').hidden=true;
  $('#inboxList').replaceChildren();
  $('#slotName').value='';
  $('#slotPreview').replaceChildren();
  $('#editSlot').replaceChildren();
}
function inboxCount(count) {
  $('#inboxCount').textContent=count || '';
  $('#inboxCount').hidden=!count;
  $('#openInbox').setAttribute('aria-label','Notification history · '+count+' unread');
}
function applyWorkspace(state) {
  workspace=state;
  $('#openInbox').hidden=$('#workspaceOptions').hidden=!state;
  if (!state) closeInboxPanel();
  inboxCount(state?.unread || 0);
  const number=state?.extraNumber || (state?.divided && state.index!=null ? state.index+1 : null);
  document.title='RAM Browser'+(number ? ' · Window '+number : '');
  for (const slot of discordSlots.values()) {
    slot.base ||= slot.label;
    slot.name=state?.labels[slot.id]?.name;
    slot.label=slot.name || slot.base;
  }
  for (const tab of tabs.values()) renderTab(tab);
  if (activeTab()) updateToolbarForTab(activeTab());
  if (number) document.body.dataset.windowNumber=number;
  else delete document.body.dataset.windowNumber;
}
async function refreshWorkspace() {
  const epoch=++workspaceEpoch;
  const state=await phantom.discord.workspace();
  if (epoch===workspaceEpoch) applyWorkspace(state);
}
function editorPreview() {
  const slot=discordSlots.get($('#editSlot').value);
  if (!workspace || !slot) return;
  const preview=$('#slotPreview');
  paintAlert(preview,$('#slotArt').value || profileStyle.art);
  const index=[...discordSlots.keys()].indexOf(slot.id);
  const header='Window '+(workspace.divided?Math.floor(index/5)+1:1);
  preview.querySelector('.alert-brand').textContent=header+' · '+($('#slotName').value.trim() || slot.short);
  preview.querySelector('strong').textContent='Notification preview';
}
function populateSlot() {
  const slot=discordSlots.get($('#editSlot').value);
  if (!workspace || !slot) return;
  const custom=workspace.labels[slot.id];
  $('#slotName').placeholder=slot.short;
  $('#slotName').value=custom?.name || '';
  $('#slotArt').value=custom?.art || '';
  $('#slotTone').value=custom?.tone || '';
  $('#slotFeedback').textContent='';
  editorPreview();
}
async function displayHistory(action) {
  const epoch=++historyEpoch;
  const entries=await phantom.discord.inbox(action);
  if (!entries || epoch!==historyEpoch || !workspace || $('#inboxShade').hidden) return;
  const list=$('#inboxList');
  list.replaceChildren();
  const count=entries.filter(e=>e.unread).length;
  $('#inboxStatus').textContent=count+' unread';
  $('#readInbox').disabled=!count;
  $('#clearInbox').disabled=!entries.length;
  if (!entries.length) {
    const empty=document.createElement('p');
    empty.textContent='No notifications yet.';
    list.append(empty);
  }
  for (const entry of entries) {
    const row=document.createElement('button');
    row.className='inbox-row';
    if (entry.unread) row.classList.add('unread');
    const img=document.createElement('img');
    img.src='src/assets/alerts/'+entry.art+'.png';
    img.alt='';
    const copy=document.createElement('span');
    const source=document.createElement('b');
    source.textContent=entry.source;
    const sender=document.createElement('strong');
    sender.textContent=entry.heading;
    const text=document.createElement('span');
    text.textContent=entry.detail;
    copy.append(source,sender,text);
    const time=document.createElement('time');
    time.textContent=new Date(entry.time).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
    time.title=new Date(entry.time).toLocaleString();
    row.append(img,copy,time);
    row.onclick=async()=>{
      closeInboxPanel();
      if (!await phantom.discord.inbox('open',entry.id)) showToast('This tab is no longer available.');
    };
    list.append(row);
  }
}
async function showInboxPanel(edit,id) {
  if (!workspace || lockScreenMode || $('#pinOverlay').classList.contains('show')) return;
  $('#inboxShade').hidden=false;
  $('#inboxTitle').textContent=edit?'Discord workspace':'Notifications';
  $('#historyView').hidden=edit;
  $('#editorView').hidden=!edit;
  $('#showHistory').setAttribute('aria-pressed',String(!edit));
  $('#showEditor').setAttribute('aria-pressed',String(edit));
  $('#closeInbox').focus();
  if (!edit) return displayHistory();
  profileStyle=await phantom.privateAlerts.get();
  if (!workspace || $('#inboxShade').hidden) return;
  $('#workspaceLayout').value=workspace.split?'split':'single';
  $('#layoutNote').textContent=workspace.divided!==workspace.split ?
    'Saved. Quit and reopen RAM Browser to apply this layout.' : 'Layout changes apply the next time you start RAM Browser.';
  $('#macHistory').checked=workspace.macHistory;
  const select=$('#editSlot');
  select.replaceChildren();
  for (const s of discordSlots.values()) select.add(new Option(s.short+' · '+s.label,s.id));
  if (discordSlots.has(id)) select.value=id;
  for (const [selector,items] of [['#slotArt',profileStyle.artworks],['#slotTone',profileStyle.tones]]) {
    $(selector).replaceChildren(new Option('Profile default',''));
    for (const item of items) $(selector).add(new Option(item[0].toUpperCase()+item.slice(1),item));
  }
  populateSlot();
}
async function saveWorkspace(change) {
  if (!workspace) return;
  const owner=workspace.owner;
  const state=await phantom.discord.configure({owner,...change}).catch(()=>null);
  if (!state || owner!==workspace?.owner) return showToast('Could not save workspace settings.');
  applyWorkspace(state);
  if (change.id) {
    const slot=discordSlots.get(change.id);
    $('#editSlot').selectedOptions[0].textContent=slot.short+' · '+slot.label;
    $('#slotFeedback').textContent='Saved for '+slot.short;
  }
  if ('split' in change) $('#layoutNote').textContent=state.divided!==state.split ?
    'Saved. Quit and reopen RAM Browser to apply this layout.' : 'This layout is active.';
}
async function initInbox() {
  phantom.discord.onChange(refreshWorkspace);
  phantom.discord.onInbox(state=>{
    if (!state) { workspaceEpoch++; applyWorkspace(null); return; }
    if (!workspace) return;
    const previous=workspace.badges;
    Object.assign(workspace,state);
    inboxCount(state.unread);
    for (const tab of tabs.values()) {
      if (previous[tab.id]!==state.badges[tab.id]) renderTab(tab);
    }
    if (!$('#inboxShade').hidden && !$('#historyView').hidden) displayHistory();
  });
  $('#openInbox').onclick=$('#showHistory').onclick=()=>showInboxPanel(false);
  $('#manageSlots').onclick=$('#showEditor').onclick=()=>showInboxPanel(true,activeTab()?.container);
  $('#ctxCustomize').onclick=()=>{
    const id=tabs.get(_ctxTabId)?.container;
    hideTabContextMenu();
    showInboxPanel(true,id);
  };
  $('#closeInbox').onclick=closeInboxPanel;
  $('#inboxShade').onclick=e=>{if(e.target===$('#inboxShade')) closeInboxPanel();};
  document.addEventListener('keydown',e=>{
    if (e.key==='Escape' && !$('#inboxShade').hidden) {e.stopImmediatePropagation(); closeInboxPanel();}
  },true);
  $('#readInbox').onclick=()=>displayHistory('read');
  $('#clearInbox').onclick=()=>displayHistory('clear');
  $('#editSlot').onchange=populateSlot;
  $('#openSlot').onclick=async()=>{
    const id=$('#editSlot').value;
    if (!workspace || !discordSlots.has(id)) return;
    const owner=workspace.owner;
    const ok=await phantom.discord.openSlot(owner,id).catch(()=>false);
    if (owner!==workspace?.owner) return;
    if (ok) closeInboxPanel();
    else $('#slotFeedback').textContent='Could not open the tab. Try again once the windows finish loading.';
  };
  phantom.discord.onShowSlot((owner,container)=>{
    if (!workspace || workspace.owner!==owner || !discordSlots.has(container) ||
        lockScreenMode || $('#pinOverlay').classList.contains('show')) return;
    closeInboxPanel();
    closeSettings();
    closeAllPopovers();
    const tab=[...tabs.values()].find(t=>t.container===container && isDiscordTab(t));
    if (tab) activateTab(tab.id);
    else createTab({url:'https://discord.com/app',container,active:true});
  });
  $('#slotName').oninput=$('#slotArt').onchange=editorPreview;
  $('#workspaceLayout').onchange=e=>saveWorkspace({split:e.target.value==='split'});
  $('#macHistory').onchange=e=>saveWorkspace({macHistory:e.target.checked});
  $('#testPair').onclick=async()=>{
    const button=$('#testPair');
    button.disabled=true;
    const ok=await phantom.discord.testPair($('#editSlot').value).catch(()=>false);
    $('#slotFeedback').textContent=ok ? 'Sent two test alerts using saved styles.' : 'Enable alerts and let two Discord tabs finish loading, including the selected tab.';
    setTimeout(()=>{button.disabled=false;},8000);
  };
  $('#saveSlot').onclick=()=>saveWorkspace({id:$('#editSlot').value,name:$('#slotName').value,art:$('#slotArt').value,tone:$('#slotTone').value});
  await refreshWorkspace();
}
