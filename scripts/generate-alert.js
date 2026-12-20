'use strict';

// Two three-note phrases with short attack and release ramps. Keep the
// full sound in a single native notification so Focus and mute still apply.
const fs = require('node:fs');
const path = require('node:path');
const rate = 44100;
const samples = new Float64Array(rate * 3);
for (const start of [0, 1.52]) {
  for (const [offset, hz, duration] of [[0,740,.35], [.27,988,.4], [.57,1245,.90]]) {
    for (let i = 0; i < duration * rate; i++) {
      const t = i / rate;
      const phase = 2 * Math.PI * hz * t;
      const gain = Math.min(1, t/.009) * Math.exp(-1.2*t) * Math.min(1, (duration-t)/(.46*duration));
      samples[Math.round((start + offset) * rate) + i] += gain *
        (Math.sin(phase) + .21*Math.sin(2.002*phase) + .1*Math.sin(3*phase));
    }
  }
}
const wave = Buffer.alloc(44 + samples.length * 2);
wave.write('RIFF');
wave.writeUInt32LE(wave.length - 8, 4);
wave.write('WAVEfmt ', 8);
wave.writeUInt32LE(16, 16);
wave.writeUInt16LE(1, 20);
wave.writeUInt16LE(1, 22);
wave.writeUInt32LE(rate, 24);
wave.writeUInt32LE(rate*2, 28);
wave.writeUInt16LE(2, 32);
wave.writeUInt16LE(16, 34);
wave.write('data', 36);
wave.writeUInt32LE(wave.length - 44, 40);
const peak = samples.reduce((max, value) => Math.max(max, Math.abs(value)), 0);
samples.forEach((value,i) => wave.writeInt16LE(Math.round(29000*value/peak), 44 + i*2));
fs.writeFileSync(path.join(__dirname, '../build/RamAlert.wav'), wave);
