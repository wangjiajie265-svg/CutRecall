const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const A=require("../web/align.js");

const read=file=>fs.readFileSync(path.join(__dirname,"../demo",file));
function signal(name){
  const b=read(name+".pcm");
  return Float32Array.from({length:b.length/2},(_,i)=>b.readInt16LE(2*i)/32768);
}
const a=signal("source"),b=signal("recut");
const cues=A.parseSrt(read("cues.srt").toString("utf8"));
const demo=A.match(a,b);

test("independent mappings survive reordering, reuse and insertion",()=>{
  const expected=[[28,0,14.24],[.8,14.24,15.9],[49.42,36.64,11.46],[39.8,48.1,8.8],[63.9,56.9,14.8]];
  assert.equal(demo.regions.length,expected.length);
  let end=0;
  for(const [i,r] of demo.regions.entries()){
    for(const [j,key] of ["src","dst","length"].entries())assert.ok(Math.abs(r[key]-expected[i][j])<.05);
    assert.ok(r.dst>=end-1e-6 && r.dst+r.length<=demo.targetLength+1e-6);
    assert.ok(r.src>=0 && r.src+r.length<=demo.sourceLength+1e-6);
    end=r.dst+r.length;
  }
});
test("replicate a reused cue, withhold a partial sentence and retain unused IDs",()=>{
  const {output,review,dropped}=A.remap(cues,demo.regions);
  assert.equal(output.length,16);
  assert.deepEqual(output.filter(x=>x.id===10).map(x=>x.region),[0,3]);
  assert.deepEqual(review.map(x=>x.id),[14]);
  assert.deepEqual(dropped.map(x=>x.id),[5,6]);
  assert.ok(output.every((x,i)=>x.end>x.start&&(!i||output[i-1].start<=x.start)));
});
test("silence, very short clips and a different reader return no regions",()=>{
  for(const data of [new Float32Array(40000),a.slice(0,2300),b.slice(30140*8,36640*8)]){
    assert.deepEqual(A.match(a,data).regions,[]);
  }
});
test("a repeated source with two identical answers is ambiguous",()=>{
  const clip=a.slice(0,12*A.rate);
  const repeated=new Float32Array(clip.length*2);
  repeated.set(clip);repeated.set(clip,clip.length);
  const result=A.match(repeated,clip);
  assert.deepEqual(result.regions,[]);
  assert.ok(result.ambiguous>10);
});
test("gain and non-frame cuts preserve sample lag",()=>{
  const offset=17533;
  const cut=a.slice(offset,offset+7*A.rate).map(v=>v*.35);
  const hit=A.match(a,cut).regions[0];
  assert.ok(hit.refined);
  assert.ok(Math.abs((hit.src-hit.dst)*A.rate-offset)<1);
});
test("SRT roundtrip supports Unicode, multiline, hours, CRLF, BOM and fractional carry",()=>{
  const data=[{start:1.05,end:2.008,text:"甲\n乙 👋"},{start:3600,end:3601,text:"<i>one</i>"}];
  assert.deepEqual(A.parseSrt("\uFEFF"+A.srt(data).replace(",050",".050")),data);
  assert.equal(A.stamp(59.9999),"00:01:00,000");
});
test("malformed, empty or inverted cues fail before export",()=>{
  for(const s of ["","00:00:03,000 --> 00:00:02,000\nbad","00:65:00,000 --> 01:00:00,000\nbad","1\n00:00:00,000 --> 00:00:01,000\n "])assert.throws(()=>A.parseSrt(s));
});
test("never silently transfer split sentences",()=>{
  const split=A.remap([{start:1,end:3,text:"split"}],[{id:0,src:0,dst:0,length:2},{id:1,src:2,dst:5,length:1}]);
  assert.equal(split.output.length,0);
  assert.deepEqual(split.review.map(c=>[c.start,c.end]),[[1,2],[5,6]]);
});

test("same-length overdub is not bridged just because the later offset agrees",()=>{
  const altered=a.slice();
  altered.set(b.slice(30140*8,30940*8),3*A.rate);
  const result=A.match(a,altered);
  assert.ok(result.regions.length>=2);
  assert.ok(result.regions.every(r=>r.dst>3.5||r.dst+r.length<3.3));
  assert.equal(A.remap([{start:3.25,end:3.55,text:"replaced"}],result.regions).dropped.length,1);
});
