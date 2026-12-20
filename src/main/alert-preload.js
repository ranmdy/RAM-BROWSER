'use strict';
const {ipcRenderer} = require('electron');

ipcRenderer.once('card:init',async (_event,{art,sound,body})=>{
  const card = document.getElementById('card');
  const image = document.querySelector('.alert-illustration');
  const audio = document.querySelector('audio');
  card.dataset.art = art;
  image.src = '../assets/alerts/'+art+'.png';
  document.getElementById('body').textContent = body;
  audio.src = sound;
  card.onclick = () => ipcRenderer.send('card:open');
  document.getElementById('dismiss').onclick = () => ipcRenderer.send('card:dismiss');
  try {
    await image.decode();
    ipcRenderer.on('card:play',()=>{
      if (audio.paused) audio.play().catch(()=>ipcRenderer.send('card:failed'));
    });
    ipcRenderer.send('card:ready');
  } catch { ipcRenderer.send('card:failed'); }
});
