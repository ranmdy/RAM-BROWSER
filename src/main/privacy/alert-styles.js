'use strict';

const path = require('node:path');

// Only these local assets can be selected. The first pair preserves the
// original three-second chime for the first profile.
const artworks = ['dunes','tide','orbit','grove','bloom','beacon'];
const sounds = {
  signal:'RamAlert.wav', ripple:'RamRipple.wav', nova:'RamNova.wav',
  timber:'RamTimber.wav', petal:'RamPetal.wav', harbor:'RamHarbor.wav'
};
const tones = Object.keys(sounds);

function defaultStyle(index = 0) {
  const position = Math.max(0,index) % artworks.length;
  return { art:artworks[position], tone:tones[position] };
}

function resolveStyle(value, fallback = defaultStyle()) {
  return {
    art:artworks.includes(value?.art) ? value.art : fallback.art,
    tone:tones.includes(value?.tone) ? value.tone : fallback.tone
  };
}

function notificationStyle(value, platform = process.platform) {
  const {art,tone} = resolveStyle(value);
  return {
    icon:path.join(__dirname,'../../assets/alerts',art+'.png'),
    ...(platform === 'darwin' ? {sound:sounds[tone]} : {})
  };
}

module.exports = { artworks, tones, defaultStyle, resolveStyle, notificationStyle };
