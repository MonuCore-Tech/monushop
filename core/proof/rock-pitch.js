'use strict';
// Proof coordinates only. Deterministic breaks stay fixed through pan, zoom and export.
const G = require('../geom');
const n = x => +x.toFixed(4);
const xy = p => n(p[0])+','+n(-p[1]);
function pitchEdges(path, sidesOnly=false) {
  if (path.length!==1 || !path[0].closed) return null;
  const pts=G.flatten(path,.012)[0].pts.slice();
  if (pts.length<3) return null;
  const last=pts.at(-1);
  if(Math.hypot(pts[0][0]-last[0],pts[0][1]-last[1])<1e-6) pts.pop();
  const box=G.bbox(path);
  if(Math.min(box.w,box.h)<.45) return null;
  let seed=179;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const contour=[], facets=[];
  let count=0;
  for (let i=0;i<pts.length;i++) {
    const a=pts[i], b=pts[(i+1)%pts.length], dx=b[0]-a[0],dy=b[1]-a[1];
    const len=Math.hypot(dx,dy);
    if(len<.55 || (!sidesOnly && Math.abs(dy)<.001) || (sidesOnly && (Math.abs(dx)>.001 || Math.abs(dy)<box.h*.5 ||
        Math.min(Math.abs(a[0]-box.x0),Math.abs(a[0]-box.x1))>.001))) {
      contour.push(a); continue;
    }
    const step=Math.max(.06,len/1500);
    const sx=dx/len, sy=dy/len;
    const inward=(a[0]+b[0]-box.x0-box.x1)*sy-(a[1]+b[1]-box.y0-box.y1)*sx>0?-1:1;
    const point=(t,r)=>[a[0]+sx*t+sy*inward*r,a[1]+sy*t-sx*inward*r];
    let t=0,prev=a,inside=a;
    contour.push(a);
    while(t<len) {
      const end=Math.min(len,t+step*(1.8+rand()*7));
      const depth=(sidesOnly ? .18 : .145)*(.22+rand()**1.6);
      const next=point(end,end===len?0:depth);
      const lip=point(end,end===len?0:depth+.04+rand()*.19);
      const mid=point((t+end)/2,depth*(.35+rand()*.9));
      if(end<len) contour.push(mid,next); else contour.push(mid);
      const light=rand()+inward*(sx*.32-sy*.14)>.52;
      const tri=(points,white,opacity)=>'<path d="M'+points.map(xy).join('L')+'Z" fill="'+(white?'white':'black')+'" opacity="'+n(opacity)+'"/>';
      facets.push(tri([prev,mid,inside],light,.14+rand()*.46),tri([mid,next,lip,inside],rand()>.68? !light:light,.09+rand()*.36));
      prev=next;inside=lip;t=end;count++;
    }
  }
  if(!count) return null;
  return {outline:'M'+contour.map(xy).join('L')+'Z',facets:facets.join('')};
}

// A seamless, inch-scaled relief map. Blend fractured ridges at several sizes
// with the selected granite, so small tool marks sit on broader breaks.
let tile;
function relief() {
  if(tile) return tile;
  const w=1408,h=352;
  const data=Buffer.alloc(w*h*4,255);
  const heights=new Float32Array(w*h);
  let seed=331;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  for(const [cols,rows,amp] of [[13,6,1],[34,11,.47],[71,23,.21],[158,52,.075],[315,99,.03]]) {
    const sites=Array.from({length:cols*rows},()=>[rand(),rand(),rand()*.38]);
    for(let y=0;y<h;y++) for(let x=0;x<w;x++){
      const v=y*rows/h,u=x*cols/w-.52*Math.sin(2*Math.PI*y/h)+.12*Math.sin(6*Math.PI*y/h+Math.sin(8*Math.PI*x/w));
      let first=Infinity,second=Infinity;
      for(let j=Math.floor(v)-1;j<=Math.floor(v)+1;j++)for(let i=Math.floor(u)-1;i<=Math.floor(u)+1;i++){
        const p=sites[((j+rows)%rows)*cols+(i+cols)%cols];
        const d=(u-i-p[0])**2+(v-j-p[1])**2+p[2];
        if(d<first){second=first;first=d}else if(d<second)second=d;
      }
      heights[y*w+x]+=amp*(Math.sqrt(second-first)*.7-first*.3);
    }
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=y*w+x;
    const dx=heights[y*w+(x+1)%w]-heights[i],dy=heights[(y+1)%h*w+x]-heights[i];
    const gray=Math.max(0,Math.min(255,122+105*Math.tanh(10*(dy+.46*dx))+32*(rand()-.5)));
    data.fill(gray,i*4,i*4+3);
  }
  tile='data:image/jpeg;base64,'+require('jpeg-js').encode({data,width:w,height:h},91).data.toString('base64');
  return tile;
}
module.exports={pitchEdges,relief};
