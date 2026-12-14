"use strict";
const palette=["#a597ff","#59decc","#ffbd70","#f38ebc","#74baff","#c1de78","#ff947e","#87def8"];
// Cache peaks instead of scanning an entire recording on each selection.
function peaks(data){
  const array=new Float32Array(Math.ceil(data.length/64));
  let largest=.001;
  for(let j=0;j<data.length;j++){
    const v=Math.abs(data[j]),k=j>>6;
    if(v>array[k])array[k]=v;
    largest=Math.max(largest,v);
  }
  return array.map(x=>Math.sqrt(x/largest));
}
function drawMap(canvas,state){
  const g=canvas.getContext("2d"),dpr=Math.min(3,window.devicePixelRatio||1);
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(w<1||h<1)return;
  canvas.width=w*dpr;canvas.height=h*dpr;
  g.setTransform(dpr,0,0,dpr,0,0);
  const yA=h*.22,yB=h*.78,half=h*.104;
  const {mapping:m,chosen,clips}=state;
  const links=clips.filter(c=>!c.gap).sort((a,b)=>(a===chosen)-(b===chosen));
  const scaleA=w/m.sourceLength,scaleB=w/m.targetLength;
  const ribbons=[];
  for(const r of links){
    const a=r.src*scaleA,b=r.dst*scaleB,x=a+r.length*scaleA,y=b+r.length*scaleB;
    const top=yA+half,bot=yB-half;
    const p=new Path2D();
    p.moveTo(a,top);p.bezierCurveTo(a,h*.53,b,h*.47,b,bot);
    p.lineTo(y,bot);p.bezierCurveTo(y,h*.47,x,h*.53,x,top);p.closePath();
    const gradient=g.createLinearGradient(0,top,0,bot);
    const active=r===chosen;
    gradient.addColorStop(0,r.color+(active?"bc":"79"));
    gradient.addColorStop(.5,r.color+(active?"7c":"42"));
    gradient.addColorStop(1,r.color+(active?"bc":"83"));
    g.fillStyle=gradient;g.fill(p);
    g.strokeStyle=r.color+(active?"ea":"96");g.lineWidth=active?1.6:.8;g.stroke(p);
    ribbons.push([p,r]);
  }
  for(const [top,mid,length,scale,amps] of [
    [true,yA,m.sourceLength,scaleA,state.peaksA],
    [false,yB,m.targetLength,scaleB,state.peaksB]]){
    const edge=mid-half;
    g.font='11px Consolas, monospace';
    const every=[1,2,5,10,15,20,30,60,120,180,300,600,900].find(x=>x*scale>=72)||900;
    g.beginPath();
    for(let t=0;t<length;t+=every/5){
      const x=t*scale,big=Math.abs(t/every-Math.round(t/every))<.001;
      if(big&&x<w-33){
        g.textAlign=t===0?"left":"center";g.fillStyle="#b1b7d1";
        g.fillText(minsec(t),t===0?0:x,top?15:h-6);
      }
      const start=top?edge-3:mid+half+3;
      g.moveTo(x,start);g.lineTo(x,start+(top?-1:1)*(big?6:2));
    }
    g.lineWidth=1;g.strokeStyle="#ffffff38";g.stroke();
    g.save();g.beginPath();g.roundRect(0,edge,w,2*half,5);g.clip();
    g.fillStyle="#292e45";g.fillRect(0,edge,w,half*2);
    g.beginPath();
    for(let x=-2*half;x<w;x+=7){g.moveTo(x,mid+half);g.lineTo(x+2*half,edge)}
    g.strokeStyle="#ffffff12";g.stroke();
    const colors=Array(Math.ceil(w)).fill("#838ca5");
    for(const r of links){
      const start=(top?r.src:r.dst)*scale,width=r.length*scale;
      const color=r.color;
      g.fillStyle="#202339";g.fillRect(start,edge,width,half*2);
      g.fillStyle=color+(r===chosen?"52":"30");g.fillRect(start,edge,width,half*2);
      colors.fill(color,Math.round(start),Math.round(start+width));
    }
    const stride=w>750?2:1;
    for(let i=0;i<w;i+=stride){
      let v=0;
      for(let k=Math.floor(i*amps.length/w);k<Math.min(amps.length,(i+stride)*amps.length/w);k++)v=Math.max(v,amps[k]);
      const size=Math.min(half-4,Math.max(.65,v*half*1.1));
      g.fillStyle=colors[i];g.fillRect(i,mid-size,stride===1?.8:1.35,2*size);
    }
    g.restore();
    for(const r of links){
      const x=(top?r.src:r.dst)*scale,width=r.length*scale;
      if(width<3)continue;
      g.beginPath();g.roundRect(x+.7,edge+.6,width-1.4,half*2-1.2,Math.min(5,width/3));
      g.strokeStyle=r.color+(r===chosen?"ff":"99");g.lineWidth=r===chosen?1.7:.85;g.stroke();
      if(!top&&width>44&&w>520){
        g.fillStyle="#191c30";g.beginPath();g.roundRect(x+5,edge+5,25,16,4);g.fill();
        g.fillStyle=r.color;g.font="bold 11px Consolas, monospace";g.textAlign="center";
        g.fillText(pad(r.id+1),x+17,edge+17);
      }
    }
  }
  canvas.onclick=e=>{
    const {offsetX:x,offsetY:y}=e;
    if(y<yA+half || y>yB-half){
      const top=y<h/2,t=x/(top?scaleA:scaleB),key=top?'src':'dst';
      const item=(top?links.slice().reverse():clips).find(r=>t>=r[key]&&t<r[key]+r.length);
      if(item)select(item,t-item[key],top);
    }else{
      const hit=ribbons.slice().reverse().find(([p])=>g.isPointInPath(p,x*dpr,y*dpr));
      if(hit)select(hit[1]);
    }
  };
}
