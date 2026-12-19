'use strict';
// The start page is drawn locally, including a seeded alpine silhouette.
// No wallpaper requests, external fonts, tiles or browsing history.
function drawRange() {
  const svg = document.getElementById('landscape');
  let seed = 824;
  const noise = () => ((seed = (seed*16807)%2147483647) / 2147483647)-0.5;
  const layers = [
    [76,89,74,111,65,88,104,127,126,148,140,159,125,117,88,104,56,39,74,49,96,68,76,33,48],
    [62,82,104,99,118,147,133,158,164,171,188,181,163,142,120,111,134,103,78,107,110,120,95,113,97],
    [110,120,129,149,174,169,189,182,199,206,200,218,211,187,194,173,164,154,177,151,146,155,115,96,70],
    [129,148,163,177,182,210,201,210,227,221,237,246,236,215,222,212,203,186,183,179,194,174,159,143,133],
    [170,172,206,217,224,219,238,253,256,261,271,275,254,249,238,235,220,216,212,223,208,210,184,173,146]
  ];
  function add(tag,attrs) {
    const el = document.createElementNS(svg.namespaceURI,tag);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
    svg.append(el);
  }
  add('circle',{cx:1095,cy:43,r:34,fill:'var(--sun)'});
  layers.forEach((ys,i)=>{
    let d = 'M0 261';
    const pts = [];
    function ridge(x,y,x1,y1,n) {
      if (!n) { pts.push([x,y]); return; }
      const mid=(x+x1)/2;
      const h=(y+y1)/2 + noise()*(x1-x)**0.79*(1.25-i*0.17);
      ridge(x,y,mid,h,n-1);
      ridge(mid,h,x1,y1,n-1);
    }
    for(let j=1;j<ys.length;j++) ridge((j-1)*60,ys[j-1],j*60,ys[j],6);
    for(const [x,y] of pts) d+='L'+x.toFixed(1)+' '+y.toFixed(1);
    d += 'L1440 261Z';
    if (i>=2) {
      for (let k=0;k<pts.length;k+=2) {
        const [x,y]=pts[k], h=(i-1)*(noise()+.55)*(i===4?9:4);
        d+='M'+x+' '+(y+3).toFixed(1)+'l-'+(h*.22).toFixed(1)+' 0L'+x+' '+(y-h).toFixed(1)+'l'+(h*.22).toFixed(1)+' '+(h+3).toFixed(1)+'Z';
      }
    }
    add('path',{d,fill:'var(--hill'+i+')'});
  });
}
