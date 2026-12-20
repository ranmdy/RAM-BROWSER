'use strict';

function initOrion() {
  const panel = $('#s-orion');
  const container = $('#orionContainer');
  const dest = $('#orionDestination');
  const review = $('#orionReview');
  const saved = $('#orionSaved');
  const list = $('#orionRows');
  const status = $('#orionStatus');
  let owner, policy, version = 0, groups = [], selected = [], profileNames = new Set();
  for (const id of Object.keys(partitionByContainer)) container.add(new Option(id[0].toUpperCase()+id.slice(1),id));

  function note(text,error=false) {
    status.textContent = text;
    status.dataset.error = String(error);
  }
  function el(tag,text,cls) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function button(text,fn,primary=false) {
    const b = el('button',text,'s-btn'+(primary?' primary':''));
    b.onclick = fn;
    return b;
  }
  function discard() {
    selected = [];
    $('#orionLibrary').prepend($('#orionContainerRow'));
    list.replaceChildren();
    review.hidden = true;
    $('#orionSource').hidden = false;
    if (owner && policy) $('#orionOwner').textContent = owner.name+' · '+(policy.remember?'Persistent':'Private');
    for (const id of ['orionLinks','orionName','orionProfile']) $('#'+id).value = '';
    $('#orionPaste').open = false;
    $('#orionCount').textContent = $('#orionSummary').textContent = '';
    note('');
  }
  function reset() {
    version++;
    discard();
    owner = policy = null;
    groups = [];
    profileNames.clear();
    $('#orionPolicy').textContent = '';
    dest.replaceChildren();
    saved.replaceChildren();
    $('#orionOwner').textContent = 'Destination container';
    $('#orionCancel').disabled = $('#orionSave').disabled = $('#orionRead').disabled = $('#orionParse').disabled = container.disabled = false;
  }
  function renderPolicy() {
    const fresh = dest.value==='new';
    $('#orionOwner').textContent = fresh ? 'Destination container' : owner.name+' · Persistent';
    const previous = new Set(fresh ? [] : groups.flatMap(g=>g.urls.map(u=>new URL(u).host)));
    for (const {hint,host,frequency} of selected) {
      hint.textContent = previous.has(host) ? 'Already listed' : frequency>1 ? frequency+' tabs' : '';
    }
    $('#orionNew').hidden = !fresh;
    $('#orionSave').textContent = fresh ? 'Create profile & save' : 'Save window';
    $('#orionPolicy').textContent = fresh ?
      'Creates a separate profile without a PIN and enables Remember sign-ins. Your active profile stays open.' :
      'Save an encrypted list in '+owner.name+' / '+container.selectedOptions[0].text+'. Opening tabs is a separate step.'+
      (policy.hours || policy.wipeOnQuit ? ' Your wipe settings can remove saved windows.' : '');
  }
  async function run(fn) {
    const v = version;
    try {
      const result = await fn();
      if (v!==version) return;
      if (result.error) { note(result.error,true); return; }
      return result;
    } catch { if (v===version) note('Could not finish. Unlock the main window and try again.',true); }
  }
  function manage(request) {
    return run(()=>phantom.orion.manage({...request,owner:owner.uuid,container:container.value}));
  }
  async function load() {
    reset();
    const v = version;
    const info = await run(()=>Promise.all([phantom.profiles.active(),phantom.storage.get(),phantom.profiles.list()]));
    if (!info || v!==version) return;
    [owner,policy] = info;
    profileNames = new Set(info[2].map(p=>p.name));
    if (!owner || !policy.writable) { note('Unlock the main RAM window to import.',true); return; }
    if (policy.remember) dest.add(new Option(owner.name+' · current profile','current'));
    dest.add(new Option('New saved profile','new'));
    $('#orionOwner').textContent = owner.name+' · '+(policy.remember?'Persistent':'Private');
    await reloadGroups();
  }
  async function reloadGroups() {
    groups = [];
    saved.replaceChildren();
    if (!policy?.remember) {
      saved.append(el('p','Private browsing is active. Save to a fresh profile to keep the current session intact.'));
      return;
    }
    const result = await manage({action:'list'});
    if (result) renderGroups(result.groups);
  }
  function openTabs(urls) {
    if (!owner || owner.uuid!==currentProfile?.uuid || lockScreenMode || !urls.length) return;
    const available = [...tabs.values()].filter(tab=>tab.container===container.value);
    let first;
    for (const url of urls) {
      const at = available.findIndex(tab=>tab.url===url);
      const tab = at<0 ? createTab({title:titleFromUrl(url),url,container:container.value,active:false,deferred:true}) :
        available.splice(at,1)[0];
      first ||= tab;
    }
    closeSettings();
    activateTab(first.id);
    snapshotTabs();
  }
  function renderGroups(items,expanded) {
    groups = items;
    saved.replaceChildren();
    if (!items.length) { saved.append(el('p','No windows saved in this container yet.')); return; }
    saved.append(el('p','Check each site after confirming access. Your progress is saved here. Pages load as you select them.'));
    for (const g of items) {
      const sites = new Set(g.urls.map(url=>new URL(url).host));
      const section = el('details');
      section.open = g.id===expanded || items.length===1;
      section.append(el('summary',g.name+' · '+g.urls.length+(g.urls.length===1?' tab':' tabs')+' · '+g.checked.length+'/'+sites.size+' sites checked'));
      const bar = el('progress');
      bar.max = sites.size;
      bar.value = g.checked.length;
      bar.setAttribute('aria-label','Sites checked');
      section.append(bar);
      for (const site of sites.keys()) {
        const row = el('div','','s-row');
        const label = el('label','','orion-site');
        const check = el('input');
        check.type = 'checkbox';
        check.checked = g.checked.includes(site);
        check.onchange = async ()=>{
          check.disabled = true;
          const result = await manage({action:'check',id:g.id,site,checked:check.checked});
          if (result) renderGroups(result.groups,g.id);
          else { check.checked = !check.checked; check.disabled = false; }
        };
        label.append(check,el('span',site));
        row.append(label,button('Visit',()=>openTabs(g.urls.filter(value=>new URL(value).host===site))));
        section.append(row);
      }
      const actions = el('div','','s-row');
      const remove = button('Remove list',async()=>{
        if (!remove.dataset.confirm) {
          remove.dataset.confirm = 'yes';
          remove.textContent = 'Confirm removal';
          remove.onblur = ()=>{ delete remove.dataset.confirm; remove.textContent = 'Remove list'; };
          return;
        }
        const result = await manage({action:'remove',id:g.id});
        if (result) renderGroups(result.groups);
      });
      actions.append(remove,button('Open tabs',()=>openTabs(g.urls),true));
      section.append(actions);
      saved.append(section);
    }
  }
  async function preview(text) {
    if (!owner || !policy?.writable) return note('Open the main RAM window to import.',true);
    $('#orionRead').disabled = $('#orionParse').disabled = container.disabled = true;
    note('Preparing a local preview…');
    const v = version;
    const result = await run(()=>phantom.orion.preview(text));
    if (v!==version) return;
    $('#orionRead').disabled = $('#orionParse').disabled = container.disabled = false;
    if (!result) return;
    discard();
    const {urls,trimmed,skipped,instances} = result;
    if (!urls.length) return note('No supported web addresses. Skipped '+skipped+' entries.',true);
    review.hidden = false;
    $('#orionSource').hidden = true;
    const count = new Map();
    $('#orionNew').after($('#orionContainerRow'));
    for (const url of urls) {
      const host = new URL(url).host;
      count.set(host,(count.get(host)||0)+1);
    }
    $('#orionCount').textContent = urls.length+(urls.length===1?' tab':' tabs')+' · '+count.size+(count.size===1?' site':' sites');
    $('#orionSummary').textContent = (instances ? 'Front window · '+instances+' Orion instances running. ' : '')+
      skipped+' skipped.'+(trimmed?' Links with queries or fragments removed · '+trimmed:'');
    for (const url of urls) {
      const {host,pathname} = new URL(url);
      const label = el('label','','orion-site');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = true;
      const hint = el('small');
      selected.push({box,url,hint,host,frequency:count.get(host)});
      box.onchange = ()=>{ $('#orionSave').disabled = !selected.some(t=>t.box.checked); };
      const title = el('span',host);
      title.append(el('small',pathname));
      title.title = url;
      label.append(box,title,hint);
      list.append(label);
    }
    $('#orionSave').disabled = false;
    $('#orionName').value = 'Orion window '+(groups.length+1);
    let suggestion = 'Orion';
    for (let i=2; profileNames.has(suggestion); i++) suggestion = 'Orion '+i;
    $('#orionProfile').value = suggestion;
    renderPolicy();
  }
  $('#orionSave').onclick = async()=>{
    const urls = selected.filter(t=>t.box.checked).map(t=>t.url);
    const name = $('#orionName').value.trim();
    const create = dest.value==='new' ? $('#orionProfile').value.trim() : undefined;
    if (!name || !urls.length || create==='') return note('Add a name and select at least one tab.',true);
    $('#orionSave').disabled = $('#orionCancel').disabled = container.disabled = true;
    review.inert = true;
    const result = await manage({action:'add',urls,name,create});
    review.inert = false;
    $('#orionSave').disabled = $('#orionCancel').disabled = container.disabled = false;
    if (!result) return;
    discard();
    if (result.created) {
      profileNames.add(result.created);
      note('Saved in '+result.created+' / '+container.selectedOptions[0].text+'. Switch to that profile, return here and select the same container. Save private work before switching.');
      await loadProfiles();
    } else {
      renderGroups(result.groups,result.groups.at(-1).id);
      note('Window saved. Use Visit to check a site or Open tabs to continue.');
    }
  };
  $('#orionRead').onclick = ()=>preview();
  $('#orionParse').onclick = ()=>preview($('#orionLinks').value);
  $('#orionCancel').onclick = discard;
  dest.onchange = renderPolicy;
  container.onchange = async()=>{
    version++;
    await reloadGroups();
    if (!review.hidden && owner) renderPolicy();
  };
  const active = ()=>panel.classList.contains('active') && $('#settingsView').classList.contains('open') &&
    !$('#pinOverlay').classList.contains('show');
  let shown = false;
  const update = ()=>{
    const visible = active();
    if (visible===shown) return;
    shown = visible;
    if (visible) load(); else reset();
  };
  const observer = new MutationObserver(update);
  for (const node of [panel,$('#settingsView'),$('#pinOverlay')]) observer.observe(node,{attributes:true,attributeFilter:['class']});
  phantom.session.onReset(reset);
  phantom.session.onContainerCleared(()=>active() ? load() : reset());
  phantom.security.onLock(reset);
  phantom.profiles.onSwitch(()=>active() ? load() : reset());
  update();
}
