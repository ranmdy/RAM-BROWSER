'use strict';
const {ipcRenderer} = require('electron');

ipcRenderer.once('card:init',async (_event,{art,sound,body,details})=>{
  const card = document.getElementById('card');
  const image = document.querySelector('.alert-illustration');
  const audio = document.querySelector('audio');
  card.dataset.art = art;
  image.src = '../assets/alerts/'+art+'.png';
  function render(preview) {
    const detail = document.getElementById('detail');
    card.classList.toggle('detailed',!!preview);
    document.getElementById('source').textContent = preview ? (preview.source || 'Discord') : 'RAM Browser';
    document.getElementById('body').textContent = preview?.heading || body;
    detail.textContent = preview?.detail || '';
    detail.hidden = !detail.textContent;
  }
  render(details);
  ipcRenderer.on('card:details',(_event,preview)=>render(preview));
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
