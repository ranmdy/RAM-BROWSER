'use strict';

const {randomUUID}=require('node:crypto');

// Only a release on an exposed tab strip can join two windows. Keep the new
// grip reachable even on displays with negative origins or a visible Dock.
function dropDestination(windows,source,point) {
  const {x,y}=point;
  const inside=b=>x>=b.x && x<b.x+b.width && y>=b.y && y<b.y+b.height;
  if (inside(source.win.getBounds())) return null;
  for (const ws of windows) {
    if (ws===source || ws.win.isDestroyed() || !ws.win.isVisible() || ws.win.isMinimized()) continue;
    const bounds=ws.win.getContentBounds();
    if (inside(bounds) && y<bounds.y+42) return ws;
  }
  return null;
}

function positionWindow(screen,win,source,point) {
  const from=source.getBounds();
  const anchor=point || {x:from.x+52,y:from.y+54};
  const area=screen.getDisplayNearestPoint(anchor).workArea;
  const width=Math.min(area.width,Math.max(500,Math.min(1000,from.width)));
  const height=Math.min(area.height,Math.max(400,Math.min(760,from.height)));
  const x=Math.min(area.x+area.width-width,Math.max(area.x,anchor.x-(point?130:0)));
  const y=Math.min(area.y+area.height-height,Math.max(area.y,anchor.y-(point?20:0)));
  win.setBounds({x,y,width,height});
}

// Keep the document, history, network connections and Chromium session alive.
// The destination shell has completed its startup before the source changes.
function transfer(source,target,tab,view,grants) {
  const id='moved-'+randomUUID();
  const wc=view?.webContents;
  const incoming={
    id, container:tab.container, title:wc?.getTitle() || tab.title,
    url:wc?.getURL() || tab.url, failed:tab.failed, live:!!view,
    loading:wc?.isLoading(), canGoBack:wc?.navigationHistory.canGoBack(),
    canGoForward:wc?.navigationHistory.canGoForward(),
    excludeFromRestore:tab.excludeFromRestore===true
  };
  const attached=view && source.win.contentView.children.includes(view);
  if (attached) source.win.contentView.removeChildView(view);
  try {
    // Electron dispatches IPC asynchronously. Complete the owner change in
    // this same main-process turn, before the shell can request tabview:show.
    target.win.webContents.send('tabs:received',incoming);
  } catch (error) {
    if (attached) source.win.contentView.addChildView(view);
    throw error;
  }
  if (view) {
    source.tabViews.delete(tab.id);
    target.tabViews.set(id,view);
    view.setOwner(target,id);
    for (const ids of grants.values()) {
      if (ids.delete(source.win.id+':'+tab.id)) ids.add(target.win.id+':'+id);
    }
  }
  return incoming;
}

// Store the detached groups as lengths at the end of a single encrypted tab
// list. Earlier releases can still read every URL and its original container.
function packLayout(parts,windows) {
  const tabs=parts.flatMap(part=>part.tabs);
  const detached=[];
  for (const ws of windows.values()) {
    if (!ws.extraNumber || ws.profile || !ws.saved?.tabs.length || ws.win.isDestroyed()) continue;
    const parent=windows.get(ws.returnTo);
    const {tabs:group,activeIndex}=ws.saved;
    detached.push({number:ws.extraNumber,count:group.length,activeIndex,
      from:parent?.extraNumber || (parent?.part ?? 0)+1,bounds:ws.win.getNormalBounds()});
    tabs.push(...group);
  }
  return {tabs,activeIndex:parts[0].activeIndex,detached};
}

function unpackLayout(snapshot) {
  const flat={base:snapshot,detached:[]};
  if (!Array.isArray(snapshot?.detached) || !snapshot.detached.length) return flat;
  // If the layout metadata is unusable, restore the entire list together.
  let offset=snapshot.tabs.length;
  const detached=[], seen=new Set();
  for (const group of [...snapshot.detached].reverse()) {
    if (!Number.isSafeInteger(group?.count) || group.count<1 || group.count>offset ||
        !Number.isSafeInteger(group.number) || group.number<2 || seen.has(group.number)) return flat;
    seen.add(group.number);
    const tabs=snapshot.tabs.slice(offset-group.count,offset);
    offset-=group.count;
    detached.push({...group,saved:{tabs,activeIndex:group.activeIndex}});
  }
  const base={activeIndex:snapshot.activeIndex,tabs:snapshot.tabs.slice(0,offset)};
  return {base,detached:detached.reverse()};
}

function restoreBounds(screen,win,bounds) {
  if (!bounds || ![bounds.x,bounds.y,bounds.width,bounds.height].every(Number.isSafeInteger)) return;
  const area=screen.getDisplayMatching(bounds).workArea;
  const width=Math.min(area.width,Math.max(500,bounds.width));
  const height=Math.min(area.height,Math.max(400,bounds.height));
  win.setBounds({width,height,
    x:Math.max(area.x,Math.min(bounds.x,area.x+area.width-width)),
    y:Math.max(area.y,Math.min(bounds.y,area.y+area.height-height))});
}

module.exports={dropDestination,positionWindow,transfer,packLayout,unpackLayout,restoreBounds};
