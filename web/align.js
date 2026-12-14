/* CutRecall. The target is searched in independent local windows. Source
   offsets may jump backwards, repeat or vanish entirely. All audio is mono. */
"use strict";
const CutRecall=(()=>{
  const rate=8000,N=256,hop=160,ft=hop/rate,bands=18,span=25,step=10;
  const bitrev=new Uint8Array(N),win=[],sin=[],cos=[];
  for(let i=0;i<N;i++){
    let v=i;for(let j=0;j<8;j++){bitrev[i]=(bitrev[i]<<1)|(v&1);v>>=1}
    win.push(.5-.5*Math.cos(2*Math.PI*i/(N-1)));
    sin.push(-Math.sin(2*Math.PI*i/N));cos.push(Math.cos(2*Math.PI*i/N));
  }
  function features(samples){
    const n=Math.max(0,1+Math.floor((samples.length-N)/hop));
    const desc=new Float32Array(n*bands),power=new Float32Array(n);
    const re=new Float64Array(N),im=new Float64Array(N);
    const boundaries=[3,5,7,9,11,14,17,20,24,29,34,40,47,55,64,75,88,103,121];
    for(let i=0;i<n;i++){
      im.fill(0);
      for(let j=0;j<N;j++)re[bitrev[j]]=samples[i*hop+j]*win[j];
      for(let len=2;len<=N;len*=2){
        const half=len/2;
        for(let start=0;start<N;start+=len)for(let j=0;j<half;j++){
          const a=start+j,b=a+half,p=j*N/len;
          const x=re[b]*cos[p]-im[b]*sin[p],y=re[b]*sin[p]+im[b]*cos[p];
          re[b]=re[a]-x;im[b]=im[a]-y;re[a]+=x;im[a]+=y;
        }
      }
      let mean=0,sum=0,base=i*bands;
      for(let j=0;j<bands;j++){
        let energy=0;
        for(let f=boundaries[j];f<boundaries[j+1];f++)energy+=re[f]**2+im[f]**2;
        sum+=energy;
        const log=Math.log(energy/(boundaries[j+1]-boundaries[j])+1e-8);
        desc[base+j]=log;mean+=log/bands;
      }
      let norm=1e-9;
      for(let j=0;j<bands;j++)norm+=(desc[base+j]-=mean)**2;
      norm=Math.sqrt(norm);
      for(let j=0;j<bands;j++)desc[base+j]/=norm;
      power[i]=sum;
    }
    // Per-clip energy gate. Silent windows never vote for a source location.
    let peak=0;for(const p of power)peak=Math.max(peak,p);
    const floor=Math.max(peak*.00012,.00001);
    return {desc,power,floor,n};
  }

  // Each independent 13-bit table compares local spectral bands across
  // several frames. Deterministic projections keep builds reproducible.
  let seed=1246;
  function rnd(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n)}
  const tables=Array.from({length:6},()=>Array.from({length:13},()=>{
    const t=rnd(span-2)*bands,j=rnd(bands);
    return [t+j,t+(j+1+rnd(bands-1))%bands];
  }));
  function hash(f,i,table){
    let h=0;
    const x=f.desc,k=i*bands;
    for(const [a,b] of table){
      h=(h<<1)|Number(x[k+a]+x[k+bands+a]>x[k+b]+x[k+bands+b]);
    }
    return h;
  }
  function activity(f){
    const acc=new Int32Array(f.n+1);
    for(let i=0;i<f.n;i++)acc[i+1]=acc[i]+(f.power[i]>f.floor);
    return i=>acc[i+span]-acc[i]>=9;
  }
  function index(f){
    const buckets=tables.map(()=>new Map()),use=activity(f);
    for(let i=0;i<=f.n-span;i++)if(use(i)){
      for(let t=0;t<tables.length;t++){
        const h=hash(f,i,tables[t]),list=buckets[t].get(h);
        if(!list)buckets[t].set(h,[i]);
        else if(list.length<=300)list.push(i);
      }
    }
    return buckets;
  }
  function score(a,b,x,y,length){
    let sum=0,num=0,active=0;
    for(let i=0;i<length;i++){
      const aa=a.power[x+i]>a.floor,bb=b.power[y+i]>b.floor;
      if(!aa && !bb)continue;
      active++;
      if(!aa || !bb)continue;
      const u=(x+i)*bands,v=(y+i)*bands;
      let s=0;
      for(let k=0;k<bands;k++)s+=a.desc[u+k]*b.desc[v+k];
      sum+=s;num++;
    }
    return num>=Math.min(8,length*.45)?sum/(num+.3*(active-num)):0;
  }

  function anchors(a,b,idx){
    const found=[],use=activity(b);
    let ambiguous=0,queries=0;
    const seen=new Int32Array(a.n).fill(-1);
    for(let y=0;y<=b.n-span;y+=step){
      if(!use(y))continue;
      queries++;
      let best=-1,runner=-1,x=-1;
      for(let t=0;t<tables.length;t++){
        const hits=idx[t].get(hash(b,y,tables[t]));
        if(!hits || hits.length>300)continue;
        for(const pos of hits)for(let i=Math.max(0,pos-1);i<=Math.min(pos+1,a.n-span);i++){
          if(seen[i]===y)continue;seen[i]=y;
          const s=score(a,b,i,y,span);
          if(s>best){
            if(Math.abs(i-x)>3)runner=Math.max(runner,best);
            best=s;x=i;
          }else if(Math.abs(i-x)>3)runner=Math.max(runner,s);
        }
      }
      if(best<.77)continue;
      if(runner>=best-.032){ambiguous++;continue;}
      found.push({y,x,d:x-y,quality:best});
    }
    return {found,ambiguous,queries};
  }
  function assemble(a,b,hits,sourceLength,targetLength){
    // Keep runs supported by at least three independent hops, reject a
    // lone high correlation. Short gaps permit a pause inside a sentence.
    const groups=[];
    for(const h of hits){
      const prev=groups.at(-1);
      if(prev && h.y-prev.at(-1).y<=60 && Math.abs(h.d-prev[0].d)<=1)prev.push(h);
      else groups.push([h]);
    }
    const regions=[];
    for(const group of groups){
      if(group.length<3 || group.at(-1).y-group[0].y<20)continue;
      const shifts=group.map(x=>x.d).sort((x,y)=>x-y);
      const d=shifts[Math.floor(shifts.length/2)];
      const available=Math.min(b.n,a.n-d);
      let lo=Math.max(group[0].y,0,-d),hi=Math.min(available,group.at(-1).y+span);
      // Extend only with local evidence. Never extrapolate through silence
      // at an edit boundary just to make the timeline look contiguous.
      while(lo-5>=Math.max(0,-d) && score(a,b,lo-5+d,lo-5,5)>.74)lo-=5;
      while(hi+5<=available && score(a,b,hi+d,hi,5)>.74)hi+=5;
      const previous=regions.at(-1);
      if(previous && previous.d===d && (lo-previous.hi)*ft<=1.5){
        previous.hi=Math.max(previous.hi,hi);previous.group.push(...group);continue;
      }
      if(previous && lo<previous.hi){
        const cut=Math.round((lo+previous.hi)/2);
        previous.hi=cut;lo=cut;
      }
      if(hi-lo>=40)regions.push({d,lo,hi,group});
    }
    return regions.filter(r=>r.hi-r.lo>=40).map(({d,lo,hi,group},i)=>{
      const src=(lo+d)*ft,dst=lo*ft;
      const length=Math.min((hi-lo)*ft,sourceLength-src,targetLength-dst);
      return {id:i,src,dst,length,votes:group.length,
        score:group.reduce((sum,h)=>sum+h.quality,0)/group.length};
    });
  }
  // A magnitude match is phase-independent. If the waveforms also agree
  // at a stable sample lag, refine edit edges with 10 ms signed windows.
  // Re-EQ'd audio can fail this check and keeps the spectral estimate.
  function refine(a,b,regions){
    function correlation(i,j,n){
      if(i<0 || j<0 || i+n>a.length || j+n>b.length)return 0;
      let xy=0,xx=0,yy=0;
      for(let k=0;k<n;k++){
        const u=a[i+k],v=b[j+k];xy+=u*v;xx+=u*u;yy+=v*v;
      }
      return xy/Math.sqrt((xx+n*1e-7)*(yy+n*1e-7));
    }
    const result=[];
    for(const r of regions){
      let start=Math.round(r.dst*rate),end=Math.round((r.dst+r.length)*rate);
      const rough=Math.round((r.src-r.dst)*rate);
      const centers=[.25,.5,.75].map(f=>Math.round(start+(end-start)*f)-400);
      let lag=rough,quality=0;
      for(let d=rough-hop;d<=rough+hop;d++){
        let q=0;
        for(const j of centers)q+=correlation(j+d,j,800)/centers.length;
        if(q>quality){lag=d;quality=q}
      }
      if(quality>.52){
        const lower=Math.max(0,-lag),upper=Math.min(b.length,a.length-lag);
        function seek(bound,dir){
          const step=80,half=Math.min(3600,Math.floor((end-start)/3));
          let i=bound-dir*half,best=i,sum=0,peak=-Infinity;
          while(i>=lower && i<=upper && (i-bound)*dir<rate*1.8){
            const j=dir>0?i:i-step;
            if(j<lower || j+step>upper)break;
            const q=correlation(j+lag,j,step);
            sum+=q-.31;
            i+=dir*step;
            if(sum>peak){peak=sum;best=i}
          }
          return peak>0?best:Math.max(lower,Math.min(upper,bound));
        }
        const lo=seek(start,-1),hi=seek(end,1);
        start=lo;end=hi;
      }else lag=rough;
      const previous=result.at(-1);
      if(previous)start=Math.max(start,Math.round((previous.dst+previous.length)*rate));
      // Equal-duration replacements can hide between anchors at the same
      // offset. In phase-coherent matches, carve out sustained disagreement.
      // Quiet frames only count as evidence if either track is audible.
      const holes=[];
      if(quality>.72){
        const step=160;
        let left=start,conflict=0;
        for(let j=start;j+step<=end;j+=step){
          const q=correlation(j+lag,j,step);
          if(q>.44){
            if(conflict>=10)holes.push([left,j]);
            left=j+step;conflict=0;
          }else if(q<.25){
            let energy=0;
            for(let k=j;k<j+step;k++)energy+=a[k+lag]**2+b[k]**2;
            if(energy>step*.000016)conflict++;
          }
        }
        if(conflict>=10)holes.push([left,end]);
      }
      const append=(lo,hi)=>{
        if(hi-lo<rate*.45)return;
        result.push({...r,id:result.length,src:(lo+lag)/rate,dst:lo/rate,
          length:(hi-lo)/rate,refined:quality>.52,
          votes:holes.length?null:r.votes});
      };
      let lo=start;
      for(const [l,h] of holes){append(lo,l);lo=h}
      append(lo,end);
    }
    return result;
  }
  function match(a,b){
    const sourceLength=a.length/rate,targetLength=b.length/rate;
    const source=features(a),target=features(b);
    const stats=anchors(source,target,index(source));
    const regions=refine(a,b,assemble(source,target,stats.found,sourceLength,targetLength));
    return {sourceLength,targetLength,regions,anchors:stats.found.length,
            ambiguous:stats.ambiguous,windows:stats.queries};
  }
  function parseSrt(s){
    const entries=[];
    for(const block of s.replace(/^\uFEFF/,"").replace(/\r/g,"").trim().split(/\n[ \t]*\n+/)){
      const rows=block.split("\n");
      if(/^\d+$/.test(rows[0].trim()))rows.shift();
      const times=rows.shift()?.match(/^(\d+):([0-5]\d):([0-5]\d)[,.](\d{3})\s*-->\s*(\d+):([0-5]\d):([0-5]\d)[,.](\d{3})\s*$/);
      if(!times || !rows.join("").trim())throw Error("无法读取第 "+(entries.length+1)+" 条字幕，请检查 UTF-8 SRT 格式。");
      const toTime=i=>+times[i]*3600+(+times[i+1])*60+(+times[i+2])+(+times[i+3])/1000;
      const start=toTime(1),end=toTime(5);
      if(!Number.isFinite(end)||end<=start)throw Error("字幕结束时间必须晚于开始时间。");
      entries.push({start,end,text:rows.join("\n")});
    }
    return entries;
  }
  function remap(cues,regions){
    const output=[],review=[],dropped=[];
    cues.forEach((cue,id)=>{
      let n=0;
      for(const r of regions){
        const l=Math.max(cue.start,r.src),u=Math.min(cue.end,r.src+r.length);
        if(u-l<.04)continue;
        n++;
        const data={id,region:r.id,start:r.dst+l-r.src,end:r.dst+u-r.src,text:cue.text};
        if(l>cue.start+.04 || u<cue.end-.04)review.push(data);
        else output.push(data);
      }
      if(!n)dropped.push({id,...cue});
    });
    for(const rows of [output,review])rows.sort((a,b)=>a.start-b.start);
    return {output,review,dropped};
  }
  function stamp(t){
    const n=Math.round(1000*t),p=v=>String(Math.floor(v)).padStart(2,"0");
    return p(n/3600000)+":"+p(n/60000%60)+":"+p(n/1000%60)+","+String(n%1000).padStart(3,"0");
  }
  function srt(cues){
    return cues.map((v,i)=>(i+1)+"\r\n"+stamp(v.start)+" --> "+stamp(v.end)+"\r\n"+
      v.text.replace(/\r?\n/g,"\r\n")).join("\r\n\r\n")+"\r\n";
  }
  return {rate,match,parseSrt,remap,srt,stamp};
})();
if(typeof module!=="undefined") module.exports=CutRecall;
