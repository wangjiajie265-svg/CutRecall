"use strict";
const $=id=>document.getElementById(id),A=CutRecall;
const icons={
  add:"M12 5v14M5 12h14",
  play:"M6 4v16l14-8z",pause:"M7 5h3v14H7zM14 5h3v14h-3z",
  next:"M5 5v14l10-7zM19 5v14",prev:"M19 5v14L9 12zM5 5v14",
  save:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  lock:"M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3",
  refresh:"M3 11a9 9 0 1 1 2 7M3 4v7h7",
  file:"M5 3h9l5 5v13H5zM9 13h6M9 17h5M14 3v5h5",
  clips:"M3 5h18v14H3zM8 5v14m8-14v14M3 10h5m8 0h5M3 14h5m8 0h5",
  map:"M3 6h3c6 0 6 12 12 12h3M3 18h3c6 0 6-12 12-12h3",
  cc:"M2 5h20v14H2zM10 10H6v4h4m8-4h-4v4h4",
  info:"M12 8h.01M12 12v4M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
  edit:"M4 16 16 4l4 4L8 20H4zM13 7l4 4"
};
function icon(name){
  const ns="http://www.w3.org/2000/svg",el=document.createElementNS(ns,"svg"),p=document.createElementNS(ns,"path");
  const size=["prev","next","play","pause","cc","clips","map"].includes(name)?18:16;
  for(const [key,val] of Object.entries({viewBox:"0 0 24 24",width:size,height:size,"aria-hidden":"true",stroke:"currentColor",fill:["play","pause","prev","next"].includes(name)?"currentColor":"none","stroke-width":1.8,"stroke-linecap":"round","stroke-linejoin":"round"}))el.setAttribute(key,val);
  p.setAttribute("d",icons[name]);el.append(p);return el;
}
for(const el of document.querySelectorAll("[data-icon]"))el.prepend(icon(el.dataset.icon));
const pad=n=>String(n).padStart(2,"0"),minsec=t=>pad(Math.floor(t/60))+":"+pad(Math.floor(t%60));
const stamp=t=>A.stamp(t).slice(3,11).replace(",",".");
const element=(tag,css,text)=>{
  const el=document.createElement(tag);el.className=css;if(text!=null)el.textContent=text;return el;
};
let state,tab="output",context,player,frame,cursor=0,onSource=false,editing,busy=false;
function sampleData(base64){
  const raw=atob(base64),data=new Float32Array(raw.length/2);
  for(let i=0;i<data.length;i++)data[i]=((raw.charCodeAt(2*i)+256*raw.charCodeAt(2*i+1))<<16>>16)/32768;
  return data;
}
function match(a,b){
  const code=$("engine").textContent+
    "\nself.onmessage=e=>postMessage(CutRecall.match(e.data[0],e.data[1]));";
  const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
  let worker;
  return new Promise((resolve,reject)=>{
    worker=new Worker(url);
    worker.onmessage=e=>resolve(e.data);
    worker.onerror=()=>reject(Error("匹配失败，请检查浏览器是否允许本地 Worker。"));
    worker.postMessage([a,b]);
  }).finally(()=>{worker?.terminate();URL.revokeObjectURL(url)});
}
async function load(data){
  stop();
  const mapping=await match(data.a,data.b),report=A.remap(data.cues,mapping.regions);
  const clips=[];
  let end=0,reused=0;
  function gap(to){
    if(to-end>.0001)clips.push({gap:true,dst:end,length:to-end,color:"#acb3c5"});
  }
  for(const r of mapping.regions){
    gap(r.dst);
    if(clips.some(c=>!c.gap&&Math.min(c.src+c.length,r.src+r.length)-Math.max(c.src,r.src)>.15))reused++;
    clips.push({...r,color:palette[r.id%palette.length]});end=r.dst+r.length;
  }
  gap(mapping.targetLength);
  state={...data,report,mapping,clips,peaksA:peaks(data.a),peaksB:peaks(data.b)};
  $("name").textContent=data.name;$("sample").hidden=!data.demo;
  $("durationA").textContent=stamp(mapping.sourceLength);$("durationB").textContent=stamp(mapping.targetLength);
  $("rate").textContent=(100*mapping.regions.reduce((s,r)=>s+r.length,0)/mapping.targetLength).toFixed(1)+"%";
  $("count").textContent=mapping.regions.length;
  $("reuse").textContent="复用 "+reused+" 段";
  $("parts").textContent="含未匹配 "+clips.filter(r=>r.gap&&r.length>=.08).length+" 段";
  tab="output";
  renderClips();select(clips.find(r=>!r.gap)||clips[0],0,false);
}
function renderClips(){
  $("clips").replaceChildren();
  for(const r of state.clips){
    const btn=element("button","row");
    btn.style.setProperty("--tint",r.color+"85");
    const info=element("span","clip");
    info.append(element("time","",stamp(r.dst)+" — "+stamp(r.dst+r.length)),
      element("small","",r.gap?"未匹配 · 试听检查":"原版 "+stamp(r.src)+" — "+stamp(r.src+r.length)));
    btn.append(element("span","tag",r.gap?"—":pad(r.id+1)),info,element("span","duration",r.length.toFixed(2)+" s"),icon("play"));
    btn.onclick=()=>{select(r,0,false);play()};
    $("clips").append(btn);
  }
}
function select(r,offset=0,source=onSource){
  stop();state.chosen=r;cursor=Math.min(r.length,Math.max(0,offset));onSource=source&&!r.gap;
  $("src").disabled=!!r.gap;
  $("src").classList.toggle("active",onSource);$("dst").classList.toggle("active",!onSource);
  $("detail").textContent=r.gap?"未匹配 · "+r.length.toFixed(2)+" s":"片段 "+pad(r.id+1)+"  /  "+r.length.toFixed(2)+" s"+(r.votes?"  ·  "+r.votes+" 个匹配点":"  ·  已分段");
  const list=$("clips");
  Array.from(list.children).forEach((el,i)=>{
    const active=state.clips[i]===r;
    el.classList.toggle("chosen",active);
    if(active)reveal(el,list);
  });
  drawMap($("map"),state);refresh();renderCues();
}
function reveal(el,list){
  const a=el.getBoundingClientRect(),b=list.getBoundingClientRect();
  if(a.top<b.top||a.bottom>b.bottom)list.scrollTop+=a.top-b.top;
}
function renderCues(){
  const {report,chosen}=state,box=$("captions");
  $("ready").textContent=report.output.length;$("review").textContent=report.review.length;
  $("srt").disabled=!report.output.length;
  for(const [key,label] of [["output","可导出"],["review","待复核"],["dropped","未使用"]]){
    const el=$(key==="review"?"pending":key);
    el.textContent=label+" "+report[key].length;
    el.classList.toggle("active",tab===key);el.onclick=()=>{tab=key;renderCues()};
  }
  const rows=report[tab],frag=document.createDocumentFragment();
  let first;
  for(const row of rows){
    const canEdit=tab!=="dropped";
    const linked=canEdit&&!chosen.gap&&row.region===chosen.id;
    const el=element("button","row"+(linked?" linked":""));
    el.style.setProperty("--color",canEdit?palette[row.region%palette.length]:"#bec4d3");
    el.append(element("span","stripe"),element("time","",stamp(row.start)),
      element("span","line",row.text),element("span","tail"));
    el.lastChild.append(icon(canEdit?"edit":"play"));
    el.title=canEdit?"校对字幕与新版时间":"原版时间 · 点击试听";
    el.onclick=()=>canEdit?openEditor(row):audition(state.a,row.start,row.end);
    frag.append(el);if(linked&&!first)first=el;
  }
  if(!rows.length)frag.append(element("div","blank",state.cues.length?
    ({review:"没有需要复核的片段",output:"当前没有可直接导出的字幕",dropped:"全部原字幕都有对应片段"})[tab]:
    "导入原版 SRT 后，可以在这里校对新版字幕。"));
  box.replaceChildren(frag);if(first)reveal(first,box);
}
function refresh(){
  const r=state.chosen;
  $("headA").hidden=!!r.gap;
  if(!r.gap)$("headA").style.left=100*(r.src+cursor)/state.mapping.sourceLength+"%";
  $("headB").style.left=100*(r.dst+cursor)/state.mapping.targetLength+"%";
  $("clock").textContent=stamp((onSource?r.src:r.dst)+cursor);
  $("scrub").value=Math.round(1000*cursor/r.length);
  $("scrub").style.background="linear-gradient(to right,#b7a9ff "+(cursor/r.length*100)+"%,#454a64 0)";
}
function stop(){
  if(player){player.onended=null;player.stop();player.disconnect();player=null}
  cancelAnimationFrame(frame);
  $("play").replaceChildren(icon("play"));
  $("play").ariaLabel="播放选段";
}
function begin(data,start,end){
  stop();
  context??=new AudioContext();
  if(context.state!=="running")context.resume();
  const i=Math.floor(start*A.rate),samples=data.subarray(i,Math.ceil(end*A.rate));
  if(!samples.length)return;
  const buffer=context.createBuffer(1,samples.length,A.rate);
  buffer.copyToChannel(samples,0);
  player=context.createBufferSource();player.buffer=buffer;player.connect(context.destination);
  player.onended=stop;player.start();
  $("play").replaceChildren(icon("pause"));$("play").ariaLabel="暂停";
}
function audition(data,start,end){begin(data,start,end)}
function play(){
  if(!state)return;
  const r=state.chosen,from=onSource?r.src:r.dst;
  if(cursor>=r.length-.001)cursor=0;
  begin(onSource?state.a:state.b,from+cursor,from+r.length);
  if(!player)return;
  const zero=context.currentTime-cursor;
  const tick=()=>{
    cursor=Math.min(r.length,Math.max(0,context.currentTime-zero));refresh();
    frame=requestAnimationFrame(tick);
  };
  player.onended=()=>{stop();cursor=0;refresh()};
  tick();
}
$("play").onclick=()=>player?stop():play();
for(const key of ["src","dst"])$(key).onclick=()=>{
  if(!state)return;
  const playing=!!player;
  select(state.chosen,cursor,key==="src");
  if(playing)play();
};
$("scrub").oninput=e=>{
  if(!state)return;
  stop();cursor=state.chosen.length*e.target.value/1000;refresh();
};
for(const key of ["prev","next"])$(key).onclick=()=>{
  if(!state)return;
  const {clips,chosen}=state;
  select(clips[(clips.indexOf(chosen)+(key==="prev"?-1:1)+clips.length)%clips.length]);
};
document.addEventListener("keydown",e=>{
  if(e.code==="Escape")setMenu(false);
  if(e.code!=="Space"||e.repeat||document.querySelector("dialog[open]")||/INPUT|BUTTON|TEXTAREA/.test(e.target.tagName))return;
  e.preventDefault();$("play").click();
});
function openEditor(row){
  const r=state.clips.find(c=>!c.gap&&c.id===row.region);
  select(r,row.start-r.dst,false);
  editing=row;
  $("editTitle").textContent=tab==="review"?"复核被截断的字幕":"校对字幕";
  $("hint").textContent=(tab==="review"?"只保留了原句的一部分，请试听并删去未保留的文字。":"")+
    "可调整范围 "+r.dst.toFixed(3)+" 至 "+(r.dst+r.length).toFixed(3)+" 秒。";
  $("text").value=row.text;
  $("from").value=row.start.toFixed(3);$("to").value=row.end.toFixed(3);
  $("errorEdit").textContent="";$("edit").showModal();
}
function revised(){
  const r=state.chosen,start=$("from").valueAsNumber,end=$("to").valueAsNumber;
  const text=$("text").value.trim();
  if(!(start>=r.dst-.00051&&end<=r.dst+r.length+.00051&&end>start)){
    $("errorEdit").textContent="起止时间需在所选片段内，并且终点应晚于起点。";return;
  }
  if(!text||/\n\s*\n/.test(text)){
    $("errorEdit").textContent="请输入字幕正文，去掉空白行。";return;
  }
  $("errorEdit").textContent="";
  return {start,end,text};
}
$("hear").onclick=()=>{const r=revised();if(r)audition(state.b,r.start,r.end)};
$("editor").onsubmit=e=>{
  e.preventDefault();const r=revised();if(!r)return;
  const {report}=state;
  if(report.review.includes(editing)){
    report.review.splice(report.review.indexOf(editing),1);report.output.push(editing);
  }
  Object.assign(editing,r,{confirmed:true});
  report.output.sort((a,b)=>a.start-b.start);
  $("edit").close();renderCues();
};
$("edit").onclose=stop;
function setMenu(open){
  $("exports").hidden=!open;$("save").setAttribute("aria-expanded",String(open));
}
$("save").onclick=()=>setMenu($("exports").hidden);
document.addEventListener("click",e=>{if(!e.target.closest(".export"))setMenu(false)});
function download(name,content,type){
  const a=element("a","");a.download=name;a.href=URL.createObjectURL(new Blob([content],{type}));
  a.click();setMenu(false);setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
$("srt").onclick=()=>download("CutRecall.srt","\uFEFF"+A.srt(state.report.output),"application/x-subrip");
$("json").onclick=()=>{
  const {name,names,mapping,report,cues,clips}=state;
  const gaps=clips.filter(c=>c.gap).map(({dst,length})=>({dst,length}));
  download("CutRecall.json",JSON.stringify({version:1,name,names,units:"seconds",mapping,gaps,
    originalCues:cues,...report},null,2),"application/json");
};
function block(value){
  busy=value;
  $("progress").hidden=!value;
  for(const id of ["demo","open","save","play","prev","next"])$(id).disabled=value;
}
async function demo(){
  if(busy)return;
  block(true);
  try{
    const pair=JSON.parse($("bundle").textContent);
    await load({name:"爱丽丝漫游奇境",names:["Alice · 01","Alice · Recut"],demo:true,
      a:sampleData(pair.a),b:sampleData(pair.b),cues:A.parseSrt(pair.cues)});
  }catch(e){$("name").textContent=e.message}
  finally{block(false)}
}
$("demo").onclick=()=>{
  if(!state||(!state.report.output.some(x=>x.confirmed)&&state.demo)
    ||confirm("重载将清除当前工作区，是否继续？"))demo();
};
$("open").onclick=()=>{stop();$("error").textContent="";$("importer").showModal()};
$("guide").onclick=()=>$("about").showModal();
for(const b of document.querySelectorAll("[data-close]"))b.onclick=()=>b.closest("dialog").close();
async function decode(file){
  if(!file.size||file.size>80*1024*1024)throw Error("音频不能为空或超过 80 MB。");
  const decoder=new OfflineAudioContext(1,1,A.rate);
  let decoded;
  try{decoded=await decoder.decodeAudioData(await file.arrayBuffer())}
  catch{throw Error("无法解码 "+file.name+"，请尝试 WAV 或 MP3。")}
  if(decoded.duration<1||decoded.duration>900)throw Error("每份音频的时长应在 1 秒至 15 分钟之间。");
  const data=new Float32Array(decoded.length);
  for(let c=0;c<decoded.numberOfChannels;c++){
    const x=decoded.getChannelData(c);
    for(let i=0;i<data.length;i++)data[i]+=x[i]/decoded.numberOfChannels;
  }
  return data;
}
$("importer").oncancel=e=>{if(busy)e.preventDefault()};
$("files").onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const aFile=$("original").files[0],bFile=$("target").files[0],srt=$("subtitle").files[0];
  const controls=Array.from($("files").elements);
  block(true);controls.forEach(x=>x.disabled=true);
  $("error").textContent="正在解码并比对…";
  try{
    if(srt?.size>2*1024*1024)throw Error("字幕文件限 2 MB。");
    const cues=srt?A.parseSrt(await srt.text()):[];
    const a=await decode(aFile),b=await decode(bFile);
    await load({name:bFile.name.replace(/\.[^.]+$/,"")||bFile.name,names:[aFile.name,bFile.name],a,b,cues});
    $("importer").close();
  }catch(err){$("error").textContent=err.message}
  finally{block(false);controls.forEach(x=>x.disabled=false)}
};
new ResizeObserver(()=>{if(state)drawMap($("map"),state)}).observe($("map"));
demo();
