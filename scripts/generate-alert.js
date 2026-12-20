'use strict';

// Two repeating phrases with short attack and release ramps. Keep the
// full sound in a single native notification so Focus and mute still apply.
const fs = require('node:fs');
const path = require('node:path');
const rate = 44100;
// Notes are [start in seconds, frequency in Hz, duration in seconds].
// Signal, Ripple, Nova, Timber, Petal and Harbor each repeat once.
const phrases = [
  ['RamAlert', [[0,740,.35], [.27,988,.4], [.57,1245,.90]], 1.2, .21, .1],
  ['RamRipple', [[0,1319,.47],[.19,988,.51],[.39,784,.55],[.77,988,.68]], 2.8, .09, .04],
  ['RamNova', [[0,523,.75],[.21,784,.77],[.4,1047,.95],[.61,1568,.84]], 1.6, .13, .06],
  ['RamTimber', [[0,659,.37],[.16,659,.32],[.51,494,.44],[.85,784,.49]], 4.4, .34, .15],
  ['RamPetal', [[0,1397,.75],[.34,1175,.66],[.68,1760,.76]], 2, .08, .03],
  ['RamHarbor', [[0,622,.94],[.59,466,.88]], .97, .42, .18]
];
for (const [filename,notes,decay,second,third] of phrases) {
  const samples = new Float64Array(rate * 3);
  for (const start of [0, 1.52]) {
    for (const [offset, hz, duration] of notes) {
      for (let i = 0; i < duration * rate; i++) {
        const t = i / rate;
        const phase = 2 * Math.PI * hz * t;
        const gain = Math.min(1, t/.009) * Math.exp(-decay*t) * Math.min(1, (duration-t)/(.46*duration));
        samples[Math.round((start + offset) * rate) + i] += gain *
          (Math.sin(phase) + second*Math.sin(2.002*phase) + third*Math.sin(3*phase));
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
  fs.writeFileSync(path.join(__dirname, '../build/'+filename+'.wav'), wave);
}
