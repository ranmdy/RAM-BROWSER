'use strict';

// Original miniature prints. Generate the checked-in PNGs with librsvg.
const {execFileSync} = require('node:child_process');
const path = require('node:path');
let seed = 51;
const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const repeat = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('');
const circle = (x,y,r,c) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#${c}"/>`;
const shape = (c,d) => `<path fill="#${c}" d="${d}"/>`;
const line = (c,w,d) => `<path stroke="#${c}" stroke-width="${w}" fill="none" d="${d}"/>`;
const star = (x,y,size) => `<g transform="translate(${x} ${y}) scale(${size})">${shape('fff8dc','M0 -1Q.07 -.06 .77 0Q.07 .06 0 1Q-.07 .06 -.77 0Q-.07 -.06 0 -1')}</g>`;
const birds=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})">${shape('142d40','M0 0Q14 -4 22 5Q30 -6 42 -6Q28 -2 22 12Q14 3 0 0M38 21Q45 19 52 24Q57 18 65 19L52 29Z')}</g>`;
function print(id,top,bottom,art) {
  const grain=repeat(10500,()=>circle(Math.floor(rand()*400),Math.floor(rand()*400),rand()>.5?.8:1.45,rand()>.5?'fffee6':'241237'));
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400">
  <defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#${top}"/><stop offset="1" stop-color="#${bottom}"/></linearGradient></defs>
  <rect width="400" height="400" fill="url(#sky)"/>${art}<g opacity=".085">${grain}</g></svg>`;
  execFileSync('rsvg-convert',['-w','512','-h','512','-o',path.resolve(__dirname,'../src/assets/alerts',id+'.png')],{input:svg});
}

print('dunes','e44534','ffcf71',
  circle(246,154,107,'ffea94')+
  shape('ffb051','M0 120Q120 151 185 210T410 201V410H0Z')+
  shape('e6672f','M-5 200 Q120 270 265 205 Q348 167 410 177 L410 410H-5Z')+
  shape('ab3431','M410 177Q200 225 159 363H410Z')+
  shape('ff9340','M0 209Q101 183 231 278T410 309V410H0Z')+
  shape('72233b','M-10 208 Q95 190 160 269T420 326V410H-10Z')+
  shape('341937','M0 358Q173 376 295 320Q380 281 410 288V410H0Z')+
  line('ffbc61',2,'M0 212Q78 200 149 261M237 341Q356 286 400 290')+
  birds(66,84,1.22));
const pines=(x,y,h,c)=>`<g transform="translate(${x} ${y}) scale(${h/100})">${shape(c,'M0 -100L-13 -60L-7 -63L-21 -34L-10 -38L-28 -8L-3 -15V0H3V-15L28 -8L10 -38L21 -34L7 -63L13 -60Z')}</g>`;
print('grove','388a8b','ffeda4',
  circle(151,134,76,'fff5c7')+
  shape('82b498','M0 177L79 138L122 161L155 152L223 201L329 113L400 159V410H0Z')+
  shape('46968a','M0 125L65 179L121 198L208 257L400 150V410H0Z')+
  shape('205f61','M0 290L94 277L170 253L400 165V410H0Z')+
  repeat(58,i=>pines(i*7,331-i*2.5,24+rand()*62,'205f61'))+
  shape('113c43','M0 212Q180 304 410 334V410H0Z')+
  repeat(52,i=>pines(i*8,250+i*2.8,15+rand()*90,'113c43'))+
  shape('092b36','M0 365L400 287V410H0Z')+
  pines(311,366,257,'092b36')+pines(365,346,189,'092b36')+pines(253,387,194,'092b36')+birds(202,60,1));
print('orbit','201844','bf70de',
  repeat(94,()=>circle(rand()*400,rand()*330,.5+rand()*1.6,'fff6e6'))+
  star(78,66,19)+star(337,232,21)+star(107,274,10)+star(256,29,9)+
  '<g transform="translate(209 165) rotate(-24)">'+
  '<ellipse rx="197" ry="36" fill="none" stroke="#f6cfef" stroke-width="17"/>'+
  circle(0,0,105,'ffae91')+
  shape('fa779d','M-105 0Q0 -41 105 0A105 105 0 0 1 -105 0')+
  shape('c34f94','M-78 70Q-25 24 95 44A105 105 0 0 1 -78 70')+
  line('ffe1ee',18,'M-197 0A197 36 0 0 0 197 0')+
  line('e4bfff',3,'M-221 0A221 52 0 0 0 221 0')+'</g>'+
  shape('64368a','M0 264L104 324L192 288L235 312L327 265L410 327V410H0Z')+
  shape('281944','M0 305L92 351L176 324L200 341L276 316L310 325L410 268V410H0Z'));
print('tide','2a79b1','ffedb9',
  circle(290,117,67,'fff2cb')+birds(202,67,.66)+
  shape('066b9d','M0 310L400 225V410H0Z')+
  shape('63d5ce','M0 257C45 90 176 53 233 143C137 155 187 323 400 250V410H0Z')+
  shape('0077a1','M0 292Q81 99 215 138C27 253 302 356 400 259V410H0Z')+
  shape('153763','M0 347Q105 146 178 158C54 285 253 365 400 262V410H0Z')+
  shape('edffec','M-4 254C50 49 209 40 252 152Q230 135 218 169Q199 145 187 178Q174 147 145 171Q153 138 107 165Q110 137 63 186L72 157Z')+
  repeat(55,()=>circle(113+rand()*156,69+rand()*91,1+rand()*5,'fff9df'))+
  shape('1476a1','M0 280Q142 429 400 256V410H0Z')+
  shape('4dc6c5','M0 327Q210 427 400 240Q350 361 185 410H0Z')+
  line('fff5c8',5,'M16 239Q41 182 85 161M110 363Q262 373 397 245M163 199Q135 244 197 278')+
  shape('132d58','M0 310Q174 468 410 294V410H0Z'));
const flower=(x,y,s,rot,petals,inner)=>`<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">${repeat(7,i=>`<g transform="rotate(${i*360/7})">${shape(petals,'M0 0C-100 -110 -16 -155 0 -127C55 -160 74 -76 0 0')}${line(inner,2,'M0 -14L-9 -84M5 -20L17 -77M-7 -23L-22 -63')}</g>`)}${circle(0,0,39,inner)}${repeat(14,i=>circle(Math.sin(i*.449)*29,Math.cos(i*.449)*29,4,'321c3d'))}${circle(0,0,18,'3a1e3c')}</g>`;
print('bloom','321c46','7d2751',
  shape('749b85','M400 0Q278 38 284 178Q396 135 400 0M0 400Q18 228 188 232Q180 368 0 400M109 0Q217 14 211 112Q130 92 109 0')+
  shape('347069','M-5 201Q74 211 94 293Q31 302 -5 201M225 403Q170 352 209 280Q264 357 225 403')+
  flower(65,39,.72,36,'ffb1ac','e25858')+flower(316,327,.94,16,'ffb28a','f3484a')+
  flower(188,181,1.04,9,'f74854','ffbb49')+star(344,176,22)+star(94,358,19));
print('beacon','152849','56788d',
  repeat(50,()=>circle(rand()*400,rand()*225,rand()*1.9,'ffe8b6'))+
  circle(103,87,46,'ffddb2')+circle(121,74,43,'1d3454')+
  shape('ffc467','M225 138L-4 119V52Z')+
  shape('ee905a','M218 142L-4 172V119Z')+
  shape('143251','M0 287L400 237V410H0Z')+
  shape('f8deb0','M194 300L215 160H257L277 300Z')+
  shape('dc5344','M206 218L211 182L265 221L272 264Z')+
  shape('16203a','M202 163V153H211V122H199L234 91L270 122H261V153H270V163Z')+
  shape('ffe593','M219 126H253V151H219Z')+
  star(235,138,27)+shape('202139','M-10 409L89 363L119 318L169 303L190 266L310 256L395 315L410 412Z')+
  line('ed995f',4,'M96 358L119 317L161 303L190 266L254 260M0 302L89 296M10 335L45 331')+star(329,69,14));
