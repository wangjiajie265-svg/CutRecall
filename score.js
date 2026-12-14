const fs=require('node:fs'), path=require('node:path'), A=require('./web/align.js');
const file=name=>path.join(process.argv[2],name);
function pcm(name) {
  const b=fs.readFileSync(file(name+'.f32'));
  return new Float32Array(b.buffer,b.byteOffset,b.byteLength/4);
}
const truth=JSON.parse(fs.readFileSync(file('truth.json'),'utf8'));
const input=pcm("source");
function score(name,margin) {
  const target=pcm(name);
  const m=A.match(input,target);
  fs.writeFileSync(file(name+'.result.json'),JSON.stringify(m,null,2));
  let known=0,unknown=0,proposed=0,correct=0,falseInsert=0;
  const offsets=[];
  for(const edit of truth) {
    for(let ms=edit.dst+125;ms<edit.dst+edit.length;ms+=250) {
      if(Math.min(ms-edit.dst,edit.dst+edit.length-ms)<margin)continue;
      const t=ms/1000,r=m.regions.find(x=>t>=x.dst&&t<x.dst+x.length);
      if(r)proposed++;
      if(edit.src===null) {
        unknown++;
        if(r)falseInsert++;
      } else {
        known++;
        const d=edit.src-edit.dst;
        offsets.push(d);
        if(r && Math.abs((r.src-r.dst)*1000-d)<=80)correct++;
      }
    }
  }
  // A single offset is correct within 80 ms on a 160 ms interval.
  const oracle=Math.max(...[...new Set(offsets)].map(lo=>offsets.filter(x=>x>=lo&&x<=lo+160).length));
  return {name,marginMs:margin,known,unknown,proposed,correct,falseInsert,regions:m.regions.length,
    precision:proposed?correct/proposed:0,recall:correct/known,oracleOffsetRecall:oracle/known};
}
const rows=["clean","noisy"].flatMap(n=>[0,500].map(m=>score(n,m)));
fs.writeFileSync(file("metrics.json"),JSON.stringify(rows,null,2)+"\n");
console.table(rows);
