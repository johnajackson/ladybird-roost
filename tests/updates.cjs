// Offline tests against the actual background script, with fake browser events and GitHub responses.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { createHash, webcrypto } = require("node:crypto");
const root = __dirname + "/../";
const manifest = { ...require(root + "manifest.json"), version: "0.9.0" };
const { releaseSource } = vm.runInNewContext(fs.readFileSync(root + "background.js", "utf8")
  .split("\n")[0] + "\n;({releaseSource})");
const { repo, asset } = releaseSource;
const data = Buffer.from("fixture");
const digest = "sha256:" + createHash("sha256").update(data).digest("hex");
const file = { name: asset, id: 42, state: "uploaded", size: data.length, digest };
let info = { tag_name:"v0.10.0", assets:[file] };
const storage = {};
let alarm, hits = 0, downloads = 0, interrupted = false;
const event = () => ({ addListener(fn) { this.fire = fn; } });
const browser = {
  runtime: { getManifest:()=>manifest, getURL:path=>"moz-extension://local/"+path, onMessage:event() },
  storage: { local: { get:async()=>structuredClone(storage),
    set:async values=>Object.assign(storage,structuredClone(values)) } },
  alarms: { onAlarm:event(), clear:async()=>{alarm=null;}, create:async(name,options)=>{alarm={name,...options};} },
  downloads: {
    download:async ({url,filename,conflictAction})=>{
      assert(url.startsWith("blob:"));
      assert(filename.startsWith(asset.slice(0,-4)+"-"));
      assert.equal(conflictAction,"uniquify");
      return ++downloads;
    },
    search:async()=>[{state:interrupted?"interrupted":"complete",filename:"/test/download.zip"}]
  }
};
async function fetch(url,opts) {
  assert.equal(opts.credentials,"omit");
  const api = "https://api.github.com/repos/"+repo+"/releases";
  if(url===api+"/latest") {
    hits++;
    if(info==="offline") throw Error("offline");
    return {ok:!!info,status:info?200:404,json:async()=>info};
  }
  assert.equal(url,api+"/assets/42");
  return {ok:true,arrayBuffer:async()=>data};
}
function boot() {
  vm.runInNewContext(fs.readFileSync(root+"updates.js","utf8"),{
    browser,releaseSource,crypto:webcrypto,fetch,AbortController,URL,Blob,setTimeout,clearTimeout,console
  });
}
function send(action="read",rest={},url=browser.runtime.getURL("updates.html")) {
  return browser.runtime.onMessage.fire({type:"updater",action,...rest},{url});
}
const set=(key,value)=>send("set",{key,value});
(async()=>{
  boot();
  let state=await send();
  assert.equal(state.latest.version,"0.10.0");
  assert.equal(storage.updateNotice,"0.10.0");
  assert.equal(alarm.periodInMinutes,1440);
  assert.equal(downloads,0);
  assert.equal(send("set",{key:"download",value:true},"https://example.com/"),undefined);
  assert.equal((await send()).download,false);
  await set("notify",false);
  assert.equal(storage.updateNotice,"");
  await set("automatic",false);
  assert.equal(alarm,null);
  boot();
  await send();
  assert.equal(hits,1);
  await set("automatic",true);
  assert.equal(hits,1);
  await set("download",true);
  assert.equal(downloads,1);
  assert.equal(storage.updater.saved.filename,"download.zip");
  boot();
  await send();
  assert.equal(hits,1);
  browser.alarms.onAlarm.fire(alarm);
  await send("check");
  assert.equal(downloads,1);
  info.tag_name="v1.0.0";
  browser.alarms.onAlarm.fire(alarm);
  assert.equal((await send()).saved.version,"1.0.0");
  assert.equal(downloads,2);
  info.tag_name="v1.0.1";
  info.assets=[{...file,digest:"sha256:"+"0".repeat(64)}];
  assert.match((await send("check")).error,/integrity/);
  assert.equal(downloads,2);
  info.assets=[file];
  interrupted=true;
  assert.match((await send("check")).error,/download/);
  assert.equal(storage.updater.saved.version,"1.0.0");
  interrupted=false;
  await set("download",false);
  await send("download",{version:"1.0.1"});
  assert.equal(storage.updater.saved.version,"1.0.1");
  for (const bad of [{tag_name:"v2.0.0-rc1"}, {prerelease:true}, {draft:true}, {assets:[]}]) {
    info={tag_name:"v2.0.0",assets:[file],...bad};
    assert.match((await send("check")).error,/verify/);
  }
  info="offline";
  assert.match((await send("check")).error,/verify/);
  info=null;
  assert((await send("check")).unpublished);
  for(const version of ["0.0.1",manifest.version]) {
    info={tag_name:"v"+version,assets:[file]};
    assert.equal((await send("check")).latest,null);
  }
  assert.equal(downloads,4);
  console.log("PASS",repo,"schedule, preferences, opt-in, downloads, integrity, errors, versions and duplicate suppression");
})().catch(error=>{console.error(error);process.exitCode=1;});
