// Open both forms from a disposable copy of the packaged extension in Ladybird.
// Route new tabs to loopback so the test cannot create an issue or send page data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const http = require("node:http");
const { spawn, execFileSync } = require("node:child_process");

const dir = fs.mkdtempSync(path.join(os.tmpdir(),"ladybird-feedback-"));
const root = path.resolve(__dirname,"..");
const inspec = require(root + "/manifest.json").name === "inspec";
const archive = inspec ? "inspec-ladybird.zip" : "roost.zip";
const repo = inspec ? "ladybird-inspec" : "ladybird-roost";
execFileSync("unzip", ["-q",path.join(root,archive),"-d",dir]);
const manifest = require(dir+"/manifest.json");
const links = new Set();

function clickButtons(root) {
  const buttons = root.querySelectorAll(".feedback button");
  for (const button of buttons) {
    if (button.getBoundingClientRect().height < 20 || button.scrollWidth > button.clientWidth + 1)
      throw Error("Feedback button is hidden or clipped");
    button.click();
  }
}

const server = http.createServer((req,res) => {
  const url = new URL(req.url,"http://127.0.0.1");
  if (url.pathname === "/opened") links.add(url.searchParams.get("target"));
  res.setHeader("Content-Type","text/html");
  res.end("<!doctype html><title>Feedback test</title><h1>Test</h1>");
});
server.listen(0,"127.0.0.1",() => {
  const base = "http://127.0.0.1:" + server.address().port;
  const bg = dir+"/background.js";
  const code = fs.readFileSync(bg,"utf8");
  assert(code.includes("browser.tabs.create({ url: url.href })"));
  fs.writeFileSync(bg,code.replace("browser.tabs.create({ url: url.href })",
    'browser.tabs.create({ url: "'+base+'/opened?target="+encodeURIComponent(url.href), active:false })')+
    '\nconst originalFetch=globalThis.fetch; globalThis.fetch=(url,opts)=>String(url).startsWith("https://") ? Promise.resolve({ok:false,status:404}) : originalFetch(url,opts);\n');
  if (inspec) {
    const file = dir+"/inspector.js";
    const source = fs.readFileSync(file,"utf8");
    const pos = source.lastIndexOf("    select(selected);");
    assert(pos>0);
    fs.writeFileSync(file,source.slice(0,pos)+
      '    root.querySelector(".appearance-trigger").click(); ('+clickButtons+')(root);\n'+source.slice(pos));
    fs.appendFileSync(bg,'setTimeout(async()=>{ const [tab]=await browser.tabs.query({active:true,currentWindow:true}); await browser.tabs.sendMessage(tab.id,"toggle-inspec"); },800);');
  } else {
    manifest.permissions.push("http://127.0.0.1/*");
    fs.writeFileSync(dir+"/manifest.json",JSON.stringify(manifest));
    fs.appendFileSync(bg,`setTimeout(()=>{
      const frame=document.createElement("iframe");
      frame.width=348;frame.height=600;frame.src=browser.runtime.getURL("popup.html");
      frame.onload=()=>setTimeout(()=>{(${clickButtons})(frame.contentDocument)},400);
      document.body.append(frame);
    },800);`);
  }
  const child=spawn(process.env.LADYBIRD_BIN||"/Applications/Ladybird.app/Contents/MacOS/ladybird",
    ["--temporary-profile","--headless=screenshot","--screenshot-path="+dir+"/screen.png",
     "--screenshot-delay=4","--window-width=1120","--window-height=740","--load-extension",dir,
     base+"/private?secret=must-not-forward"],{cwd:dir,stdio:"inherit"});
  const timeout=setTimeout(()=>child.kill(),18000);
  child.on("close",code=>{
    clearTimeout(timeout);
    server.close();
    fs.rmSync(dir,{recursive:true,force:true});
    assert.equal(code,0);
    const expected=["bug-report","feature-request"].map(form=>
      "https://github.com/johnajackson/"+repo+"/issues/new?template="+form+".yml&extension_version="+manifest.version);
    assert.deepEqual([...links].sort(),expected);
    console.log("PASS",repo,expected);
  });
});
