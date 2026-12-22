'use strict';

// Logical names deliberately have no hyphen. The session guard uses the
// final partition component to reject requests from dormant profiles.
const groups = ['default','work','social','research'];
const slots = groups.flatMap(group => Array.from({length:5},(_,i)=>({
  id: i ? group+(i+1) : group, group,
  label:group[0].toUpperCase()+group.slice(1)+' '+(i+1),
  short:group[0].toUpperCase()+(i+1)
})));
const initialTabs = () => slots.map(({id})=>({url:'https://discord.com/app',title:'Discord',container:id}));

const {artworks,tones} = require('./alert-styles');
function preferences(raw) {
  const labels = {};
  for (const {id} of slots) {
    const item = raw?.labels?.[id];
    if (!item) continue;
    const name = typeof item.name === 'string' ? Array.from(item.name
      .replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,' ')
      .replace(/\s+/g,' ').trim()).slice(0,24).join('') : '';
    labels[id] = {
      ...(name && {name}),
      ...(artworks.includes(item.art) && {art:item.art}),
      ...(tones.includes(item.tone) && {tone:item.tone})
    };
  }
  return {labels,split:raw?.split===true,macHistory:raw?.macHistory!==false};
}

// Keep each window's contribution separate until writing the encrypted snapshot.
// A single snapshot can be restored into either layout without copying sign-ins.
function distribute(snapshot,split) {
  const parts = Array.from({length:split?groups.length:1},()=>({tabs:[],activeIndex:0}));
  snapshot?.tabs?.forEach((tab,i)=>{
    const slot = slots.find(s=>s.id===tab.container);
    const part = parts[split && slot ? groups.indexOf(slot.group) : 0];
    if (i===snapshot.activeIndex) part.activeIndex = part.tabs.length;
    part.tabs.push(tab);
  });
  return parts;
}

function createInbox() {
  let next = 0;
  const entries = [];
  return {
    add(data,open,badgeTarget) {
      const entry = {...data,id:++next,time:Date.now(),unread:true};
      entries.unshift({entry,open,badgeTarget});
      if (entries.length>100) entries.pop();
      return entry;
    },
    list:()=>entries.map(({entry})=>({...entry})),
    unread:()=>entries.filter(({entry})=>entry.unread).length,
    // Viewing a tab dismisses its indicator without marking notification
    // history read. Targets stay in the main process, scoped to a live view.
    badges(views) {
      const counts = new Map();
      for (const {entry,badgeTarget} of entries) {
        if (entry.unread && badgeTarget) counts.set(badgeTarget,(counts.get(badgeTarget)||0)+1);
      }
      const result = {};
      for (const [id,view] of views) if (counts.has(view)) result[id]=counts.get(view);
      return result;
    },
    seen(view) {
      for (const item of entries) if (item.badgeTarget===view) item.badgeTarget=null;
    },
    open(id) {
      const item = entries.find(item=>item.entry.id===id);
      if (!item) return false;
      item.entry.unread=false;
      return item.open();
    },
    read() { for (const {entry} of entries) entry.unread=false; },
    clear() { entries.length=0; }
  };
}
module.exports={groups,slots,initialTabs,preferences,distribute,createInbox};
