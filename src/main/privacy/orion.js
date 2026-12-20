'use strict';

const {randomUUID} = require('node:crypto');
const {execFile} = require('node:child_process');
const {promisify} = require('node:util');
const path = require('node:path');
const fs = require('node:fs');
const {CONTAINERS} = require('./session-policy');
const {encryptJson,decryptJson} = require('../profiles/encryption');
const {isLocalAddress} = require('../../shared/link-sanitiser');

// The only source is an explicit window preview or text pasted into the
// assistant. Never open Orion profile files, inspect pages or follow links.
function preview(values) {
  if (!Array.isArray(values) || values.length > 500) return {error:'Limit the selection to 500 tabs.'};
  const urls = [];
  let trimmed = 0;
  for (const value of values) {
    if (typeof value !== 'string' || value.length > 8192 || !/^https?:\/\//i.test(value)) continue;
    try {
      const url = new URL(value);
      if (url.username || url.password || isLocalAddress(url.href) || !url.hostname.includes('.')) continue;
      const route = decodeURIComponent(url.pathname);
      if (/(?:^|\/)(?:logout|sign-?out|oauth2?|sso|callback|reset[-_]?password|magic[-_]?link|verify|token|authorize)(?:\/|$)/i.test(route)) continue;
      if (url.search || url.hash) trimmed++;
      url.search = '';
      url.hash = '';
      if (url.href.length <= 4096) urls.push(url.href);
    } catch { /* Malformed address or escape sequence. */ }
  }
  return {urls,trimmed,skipped:values.length-urls.length};
}

const errors = {
  permission:'Allow RAM Browser to control Orion in macOS Privacy & Security → Automation, or paste tab links.',
  changed:'Orion changed windows. Bring the intended window forward and try again.',
  closed:'Open an Orion window first, or paste tab links.',
  empty:'No readable tabs in the front window. Try Copy Tab Links.',
  large:'Choose up to 500 tabs using Copy Tab Links.',
  unavailable:'Orion couldn’t share that window. Try Copy Tab Links.'
};
async function readWindow(packaged) {
  if (process.platform !== 'darwin') return {error:'Paste tab links to import on this device.'};
  const helper = path.join(path.dirname(process.execPath),'ram-orion');
  const args = packaged ? [] : [path.resolve(__dirname,'../../../native/OrionWindow.swift')];
  try {
    const {stdout} = await promisify(execFile)(packaged ? helper : '/usr/bin/swift', args,
      {timeout:90000,maxBuffer:6*1024*1024,encoding:'utf8'});
    const data = JSON.parse(stdout);
    if (!Array.isArray(data.urls)) return {error:errors[data.error] || errors.unavailable};
    return {...preview(data.urls),instances:data.instances};
  } catch { return {error:errors.unavailable}; }
}

// One small encrypted list per container allows a targeted wipe even when
// the profile key isn't available. No second copy of login state is stored.
function filename(dir,container) {
  if (!CONTAINERS.includes(container)) throw Error('Invalid destination');
  return path.join(dir,'orion-'+container+'.enc');
}
function read(dir,key,container) {
  let blob;
  try { blob = fs.readFileSync(filename(dir,container)); }
  catch (err) { if (err.code==='ENOENT') return []; throw err; }
  return decryptJson(blob,key);
}
function clear(dir,container) {
  for (const name of container ? [container] : CONTAINERS) {
    const file = filename(dir,name);
    fs.rmSync(file,{force:true});
    fs.rmSync(file+'.tmp',{force:true});
  }
}
function write(dir,key,container,groups) {
  if (!groups.length) return clear(dir,container);
  const file = filename(dir,container);
  const blob = encryptJson(groups,key);
  if (blob.length > 2*1024*1024) throw Error('List too large');
  try {
    fs.writeFileSync(file+'.tmp',blob,{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  } finally { fs.rmSync(file+'.tmp',{force:true}); }
}
function rekey(dir,oldKey,key) {
  for (const container of CONTAINERS) {
    try {
      const groups = read(dir,oldKey,container);
      if (groups.length) write(dir,key,container,groups);
    } catch { clear(dir,container); }
  }
}
function manage(dir,key,request) {
  const {action,container,id} = request;
  const groups = read(dir,key,container);
  if (action==='add') {
    const {urls} = preview(request.urls);
    const name = typeof request.name==='string' && request.name.trim();
    if (!urls?.length || urls.length!==request.urls.length || !name || name.length>60) throw Error('Invalid group');
    if (groups.some(g=>g.name===name)) return {error:'Choose a different window name for this container.'};
    groups.push({id:randomUUID(),name,urls,checked:[]});
  } else if (action==='remove' || action==='check') {
    const i = groups.findIndex(g=>g.id===id);
    if (i<0) throw Error('Group missing');
    if (action==='remove') groups.splice(i,1);
    else {
      const group = groups[i];
      if (!group.urls.some(url=>new URL(url).host===request.site)) throw Error('Unknown site');
      group.checked = group.checked.filter(site=>site!==request.site);
      if (request.checked===true) group.checked.push(request.site);
    }
  } else if (action==='list') return {groups};
  else throw Error('Invalid action');
  write(dir,key,container,groups);
  return {groups};
}
module.exports = {preview,readWindow,manage,clear,rekey};
