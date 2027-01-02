#pragma once
#include <string>

namespace taurus {

inline std::string BuildWebAudioConsoleHtml() {
    static const char* kHtml = R"TAURUS_CONSOLE(<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>Taurus Audio Studio — Live WASAPI DSP Console</title>
<style>
:root{--bg:#0b0d13;--card:rgba(20,23,32,.92);--bd:rgba(255,255,255,.10);--acc:#1ed760;--txt:#f3f4f8;--sub:#9ca3af;--err:#f87171}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(circle at 18% 0%,#15202e,#0b0d13 55%);color:var(--txt);font:13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;min-height:100vh}
.wrap{max-width:1120px;margin:0 auto;padding:18px 18px 42px}
.top{display:flex;flex-wrap:wrap;gap:12px;align-items:center;justify-content:space-between;background:var(--card);border:1px solid var(--bd);border-radius:16px;padding:14px 18px;margin-bottom:14px}
.brand{display:flex;align-items:center;gap:12px}
.dot{width:10px;height:10px;border-radius:50%;background:var(--acc);box-shadow:0 0 12px var(--acc)}
.dot.off{background:var(--err);box-shadow:none}
h1{margin:0;font-size:17px;font-weight:750;letter-spacing:-.2px}
.meta{font-size:11.5px;color:var(--sub)}
.tabs{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px}
.tab{background:rgba(255,255,255,.06);border:1px solid var(--bd);color:var(--txt);padding:8px 14px;border-radius:10px;cursor:pointer;font-weight:600;font-size:12.5px}
.tab.on{background:var(--acc);color:#06120a;border-color:transparent}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px}
.card{background:var(--card);border:1px solid var(--bd);border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:10px}
.card h2{margin:0;font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:#93c5fd}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px}
.sl-row{display:flex;flex-direction:column;gap:3px}
.sl-hdr{display:flex;justify-content:space-between;font-size:12px;color:#d1d5db}
input[type=range]{width:100%;accent-color:var(--acc);cursor:pointer}
input[type=text],select,textarea{background:rgba(0,0,0,.35);border:1px solid var(--bd);border-radius:8px;color:var(--txt);padding:7px 9px;font:inherit;width:100%}
textarea{min-height:92px;font-family:Consolas,monospace;font-size:11.5px;resize:vertical}
.btn{background:rgba(255,255,255,.08);border:1px solid var(--bd);color:var(--txt);padding:7px 12px;border-radius:9px;cursor:pointer;font-weight:600;font-size:12px}
.btn:hover{background:rgba(255,255,255,.15)}
.btn.pri{background:var(--acc);color:#051409;border-color:transparent}
.btn.dan{background:rgba(248,113,113,.16);color:#fecaca;border-color:rgba(248,113,113,.35)}
.pills{display:flex;flex-wrap:wrap;gap:6px}
.pill{background:rgba(255,255,255,.06);border:1px solid var(--bd);color:var(--txt);padding:5px 10px;border-radius:8px;cursor:pointer;font-size:11.5px}
.pill.sel{background:rgba(30,215,96,.22);border-color:var(--acc);color:#bbf7d0}
.meters{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin-bottom:12px}
.m-box{background:var(--card);border:1px solid var(--bd);border-radius:12px;padding:9px 10px;text-align:center}
.m-box small{display:block;font-size:10.5px;color:var(--sub);text-transform:uppercase}
.m-box b{font-size:15px;font-variant-numeric:tabular-nums}
canvas{width:100%;height:78px;background:rgba(0,0,0,.35);border:1px solid var(--bd);border-radius:12px;margin-bottom:12px;display:block}
.eq-grid{display:grid;grid-template-columns:repeat(15,minmax(18px,1fr));gap:4px;align-items:end;padding-top:6px}
.eq-col{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:10px;color:var(--sub)}
.eq-col input[type=range]{writing-mode:vertical-lr;direction:rtl;height:110px;width:18px}
.sw{position:relative;display:inline-block;width:38px;height:21px;flex-shrink:0}
.sw input{opacity:0;width:0;height:0}
.sw span{position:absolute;inset:0;background:rgba(255,255,255,.16);border-radius:99px;cursor:pointer;transition:.16s}
.sw span:before{content:"";position:absolute;width:15px;height:15px;left:3px;top:3px;background:#fff;border-radius:50%;transition:.16s}
.sw input:checked+span{background:var(--acc)}
.sw input:checked+span:before{transform:translateX(17px)}
.list{display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto}
.item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 9px;background:rgba(255,255,255,.04);border:1px solid var(--bd);border-radius:9px;font-size:12px}
.toast{position:fixed;bottom:18px;right:18px;background:#111827;border:1px solid var(--acc);color:#ecfdf5;padding:9px 14px;border-radius:10px;font-size:12.5px;opacity:0;pointer-events:none;transition:opacity .2s;z-index:99}
.toast.show{opacity:1}
@media(max-width:740px){.meters{grid-template-columns:repeat(3,1fr)}.eq-grid{grid-template-columns:repeat(5,1fr)}}
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div class="brand">
      <div class="dot" id="dot"></div>
      <div>
        <h1>Taurus Audio Studio <span id="ver" style="font-weight:500;color:var(--sub)"></span></h1>
        <div class="meta" id="tel">Connecting to local WASAPI engine...</div>
      </div>
    </div>
    <div class="pills">
      <label class="row" style="gap:8px;cursor:pointer"><b>Master DSP</b><span class="sw"><input type="checkbox" id="m-en"><span></span></span></label>
      <button class="btn" id="b-reset">Reset DSP</button>
      <button class="btn" id="b-refresh">Refresh</button>
    </div>
  </div>

  <canvas id="viz" width="1040" height="78"></canvas>
  <div class="meters">
    <div class="m-box"><small>LUFS</small><b id="m-lufs">-inf</b></div>
    <div class="m-box"><small>Int LUFS</small><b id="m-intlufs">-inf</b></div>
    <div class="m-box"><small>True Peak</small><b id="m-peak">-inf</b></div>
    <div class="m-box"><small>Dynamic DR</small><b id="m-dr">--</b></div>
    <div class="m-box"><small>Phase / BPM</small><b id="m-pb">--</b></div>
    <div class="m-box"><small>Lossless</small><b id="m-ll">Idle</b></div>
  </div>

  <div class="tabs" id="tabs">
    <button class="tab on" data-t="fx">Reverb &amp; FX</button>
    <button class="tab" data-t="eq">15-Band EQ &amp; AutoEQ</button>
    <button class="tab" data-t="ll">Lossless, Soulseek &amp; Rec</button>
    <button class="tab" data-t="sys">Ambient, Devices &amp; Web Jam</button>
  </div>
  <div id="view"></div>
</div>
<div class="toast" id="toast"></div>
<script>
const API = location.origin;
const SLSK = "http://127.0.0.1:49733";
const EQ_F = [25,40,63,100,160,250,400,630,1000,1600,2500,4000,6300,10000,16000];
const EQ_L = ["25","40","63","100","160","250","400","630","1k","1.6k","2.5k","4k","6.3k","10k","16k"];
const EQ_P = {Flat:[0,0,0,0,0,0,0,0,0,0,0,0,0,0,0],Bass:[6,5.5,4.5,3,1.5,0,0,0,0,0,0.5,1,1,0.5,0],Vocal:[-2,-1.5,-1,-0.5,0,1,2.5,3.5,4,3.5,2.5,1.5,0.5,0,-0.5],"V-Shape":[5,4.5,3.5,2,0,-1.5,-2.5,-2,-1,0.5,2,3.5,4.5,4,3],Warm:[3.5,3,2.5,2,1.5,1,0.5,0,-0.5,-1,-1.5,-2,-2.5,-3,-3.5]};
const BASE_RESET = {masterEnabled:true,reverbEnabled:false,spatialEnabled:false,wideEnabled:false,crossfeedEnabled:false,bassEnabled:false,eqEnabled:false,peqEnabled:false,tubeEnabled:false,pan8DEnabled:false,convolverEnabled:false,vocalEnabled:false,stemsEnabled:false,pitchEnabled:false,pitchSemitones:0,losslessSpeed:1.0,timeStretchPreservePitch:false,nightModeEnabled:false,multibandEnabled:false,exciterEnabled:false,lofiEnabled:false,deesserEnabled:false,subBassEnabled:false,djFilter:0,monoMode:false,sideOnlyMode:false,swapLR:false};
const PRESETS = {
  "Clean Bypass": {...BASE_RESET},
  "Concert Hall": {...BASE_RESET,reverbEnabled:true,reverbPreset:7,reverbAmount:105,reverbDecayScale:1.15,spatialEnabled:true,spatialLevel:55},
  "Apple Spatial + Hall": {...BASE_RESET,convolverEnabled:true,convolverFile:"Spatial-Stage-Binaural.wav",convolverMix:65,reverbEnabled:true,reverbPreset:6,reverbAmount:50,wideEnabled:true,wideLevel:70},
  "Club Bass + Exciter": {...BASE_RESET,bassEnabled:true,bassGainDb:6.5,subBassEnabled:true,subBassLevel:55,exciterEnabled:true,exciterDrive:45,multibandEnabled:true,multibandDrive:55},
  "Audiophile BS2B + Tube": {...BASE_RESET,crossfeedEnabled:true,crossfeedPreset:0,tubeEnabled:true,tubeDriveDb:2.2},
  "Late Night (DRC)": {...BASE_RESET,nightModeEnabled:true,nightModeAmount:75,crossfeedEnabled:true,crossfeedPreset:0},
  "Slowed + Reverb": {...BASE_RESET,reverbEnabled:true,reverbPreset:7,reverbAmount:130,reverbDecayScale:1.4,pitchEnabled:true,pitchSemitones:-2.0,losslessSpeed:0.85},
  "Nightcore": {...BASE_RESET,reverbEnabled:true,reverbPreset:2,reverbAmount:55,pitchEnabled:true,pitchSemitones:3.0,losslessSpeed:1.22,exciterEnabled:true,exciterDrive:40},
  "Karaoke (0% Vocals)": {...BASE_RESET,vocalEnabled:true,vocalLevel:0,reverbEnabled:true,reverbPreset:2,reverbAmount:65},
  "Acapella (Vocals Only)": {...BASE_RESET,vocalEnabled:true,vocalLevel:200}
};
let S = null, LL = {files:[]}, DEVS = [], SLSK_ST = null, tab = "fx", patchT = null, pending = {};
const $ = (s) => document.querySelector(s);
function toast(msg){const el=$("#toast");el.textContent=msg;el.classList.add("show");clearTimeout(el._t);el._t=setTimeout(()=>el.classList.remove("show"),2400);}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}

async function loadAll(renderNow=true){
  try{
    const [r1,r2,r3] = await Promise.all([
      fetch(API+"/api/state",{cache:"no-store"}),
      fetch(API+"/api/lossless/files",{cache:"no-store"}).catch(()=>null),
      fetch(API+"/api/audio/devices",{cache:"no-store"}).catch(()=>null)
    ]);
    if(r1.ok) S = await r1.json();
    if(r2&&r2.ok) LL = await r2.json();
    if(r3&&r3.ok) DEVS = (await r3.json()).devices||[];
    fetch(SLSK+"/slsk/status",{cache:"no-store"}).then(r=>r.ok?r.json():null).then(d=>{SLSK_ST=d;if(tab==="ll")render();}).catch(()=>{});
    updateHeader();
    if(renderNow) render();
  }catch{
    $("#dot").classList.add("off");
    $("#tel").textContent = "Disconnected from 127.0.0.1:49731";
  }
}

function push(patch, immediate=true){
  if(S&&S.config) Object.assign(S.config, patch);
  Object.assign(pending, patch);
  clearTimeout(patchT);
  patchT = setTimeout(async ()=>{
    const body = JSON.stringify(pending); pending = {};
    try{
      const r = await fetch(API+"/api/config",{method:"POST",headers:{"Content-Type":"application/json"},body});
      if(r.ok){ S = await r.json(); updateHeader(); if(immediate) render(); }
    }catch{ toast("Failed to update DLL config"); }
  }, immediate ? 0 : 45);
}

function updateHeader(){
  if(!S) return;
  $("#dot").classList.toggle("off", !S.config?.masterEnabled);
  $("#ver").textContent = "v"+(S.version||"4.1");
  $("#m-en").checked = !!S.config?.masterEnabled;
  const t = S.telemetry||{};
  $("#tel").textContent = `${t.hookInstalled?"WASAPI Hooked":"Waiting for Audio"} · ${t.sampleRate?t.sampleRate+" Hz":"--"} · ${t.bitsPerSample||0}-bit${t.isFloat?" float":""} · ${t.exclusiveActive?"Exclusive":"Shared"} · ${t.lastProcessUs||0} us · ${S.system?.audioDeviceName||""}`;
  const ll = S.lossless||{};
  $("#m-ll").textContent = ll.active ? `FLAC ${ll.fileBitDepth}b/${Math.round((ll.fileSampleRate||0)/1000)}k` : (ll.state||"Idle");
}

function mkToggle(label, val, onChange){
  const d = document.createElement("div"); d.className="row";
  d.innerHTML = `<span>${esc(label)}</span><label class="sw"><input type="checkbox"${val?" checked":""}><span></span></label>`;
  d.querySelector("input").onchange = e => onChange(e.target.checked);
  return d;
}
function mkSlider(label, val, min, max, step, fmt, onInput){
  const d = document.createElement("div"); d.className="sl-row";
  const hdr = document.createElement("div"); hdr.className="sl-hdr";
  hdr.innerHTML = `<span>${esc(label)}</span><b>${esc(fmt(val))}</b>`;
  const inp = document.createElement("input"); inp.type="range"; inp.min=min; inp.max=max; inp.step=step; inp.value=val;
  inp.oninput = ()=>{ const v = Number(inp.value); hdr.querySelector("b").textContent = fmt(v); onInput(v); };
  d.append(hdr, inp); return d;
}

function parseAutoEq(txt){
  const clean = String(txt||"").replace(/^\uFEFF/,"").replace(/\u2212/g,"-").trim();
  if(!clean) return null;
  if(/^GraphicEQ:/i.test(clean)){
    const pts = clean.replace(/^GraphicEQ:/i,"").split(";").map(p=>p.trim().split(/\s+/).map(Number)).filter(p=>p.length>=2&&p[0]>0&&Number.isFinite(p[1])).sort((a,b)=>a[0]-b[0]);
    if(!pts.length) return null;
    const eqGains = EQ_F.map(f=>{
      if(f<=pts[0][0]) return pts[0][1];
      if(f>=pts[pts.length-1][0]) return pts[pts.length-1][1];
      for(let i=0;i<pts.length-1;i++){
        if(f>=pts[i][0]&&f<=pts[i+1][0]){
          const t=(Math.log(f)-Math.log(pts[i][0]))/(Math.log(pts[i+1][0])-Math.log(pts[i][0]));
          return Number((pts[i][1]+t*(pts[i+1][1]-pts[i][1])).toFixed(2));
        }
      }
      return 0;
    });
    return {mode:"graphic", eqGains};
  }
  let preamp = 0;
  const pm = clean.match(/Preamp:\s*([+-]?\d+(?:\.\d+)?)\s*dB/i);
  if(pm) preamp = Math.max(-18, Math.min(12, parseFloat(pm[1])));
  const re = /Filter\s+\d+:\s*(ON|OFF)\s+(PK|LSC?|HSC?)(?:\s+\d+(?:\.\d+)?\s*dB)?\s+Fc\s+(\d+(?:\.\d+)?)\s*Hz\s+Gain\s+([+-]?\d+(?:\.\d+)?)\s*dB(?:\s+Q\s+(\d+(?:\.\d+)?))?/gi;
  const found = [];
  for(const m of clean.matchAll(re)){
    const t = m[2].toUpperCase();
    found.push({enabled:m[1].toUpperCase()==="ON", type:t.startsWith("LS")?1:(t.startsWith("HS")?2:0), freqHz:parseFloat(m[3]), gainDb:parseFloat(m[4]), q:m[5]?parseFloat(m[5]):0.71});
  }
  if(!found.length) return null;
  const sorted = found.length>10 ? [...found].sort((a,b)=>Math.abs(b.gainDb)-Math.abs(a.gainDb)).slice(0,10).sort((a,b)=>a.freqHz-b.freqHz) : found;
  while(sorted.length<10) sorted.push({enabled:false,type:0,freqHz:1000,gainDb:0,q:1.414});
  return {mode:"peq", peqPreampDb:preamp, peqBands:sorted};
}

function render(){
  if(!S) return;
  const c = S.config, v = $("#view"); v.innerHTML="";
  const g = document.createElement("div"); g.className="grid";

  if(tab==="fx"){
    const cPre = document.createElement("div"); cPre.className="card"; cPre.innerHTML="<h2>Studio Presets</h2>";
    const pl = document.createElement("div"); pl.className="pills";
    Object.entries(PRESETS).forEach(([name, patch])=>{
      const b = document.createElement("button"); b.className="pill"; b.textContent=name;
      b.onclick=()=>{ push(patch, true); toast("Applied preset: "+name); };
      pl.appendChild(b);
    });
    cPre.appendChild(pl); g.appendChild(cPre);

    const cRev = document.createElement("div"); cRev.className="card"; cRev.innerHTML="<h2>Algorithmic Reverb</h2>";
    cRev.appendChild(mkToggle("Enable Reverb", c.reverbEnabled, val=>push({reverbEnabled:val})));
    const sel = document.createElement("select");
    (S.presets||[]).forEach(p=>{ const o=document.createElement("option"); o.value=p.index; o.textContent=p.name; if(p.index===c.reverbPreset) o.selected=true; sel.appendChild(o); });
    sel.onchange=()=>push({reverbPreset:Number(sel.value),reverbEnabled:true});
    cRev.append(sel,
      mkSlider("Wet Mix", c.reverbAmount??100, 0, 200, 1, x=>Math.round(x)+"%", x=>push({reverbAmount:x},false)),
      mkSlider("Decay Scale", c.reverbDecayScale??1, 0.3, 2.5, 0.05, x=>x.toFixed(2)+"x", x=>push({reverbDecayScale:x},false)),
      mkSlider("HF Damping", c.reverbDamping??45, 0, 100, 1, x=>Math.round(x)+"%", x=>push({reverbDamping:x},false)),
      mkSlider("Pre-Delay", c.reverbPredelayMs??12, 0, 120, 1, x=>Math.round(x)+" ms", x=>push({reverbPredelayMs:x},false))
    );
    g.appendChild(cRev);

    const cSp = document.createElement("div"); cSp.className="card"; cSp.innerHTML="<h2>HRIR Spatial &amp; Headphone Stage</h2>";
    cSp.appendChild(mkToggle("HRIR Room Convolver", c.convolverEnabled, val=>push({convolverEnabled:val})));
    const irSel = document.createElement("select");
    (S.irFiles||[]).forEach(f=>{ const o=document.createElement("option"); o.value=f; o.textContent=f; if(f===c.convolverFile) o.selected=true; irSel.appendChild(o); });
    irSel.onchange=()=>push({convolverFile:irSel.value,convolverEnabled:true});
    cSp.append(irSel,
      mkSlider("HRIR Mix", c.convolverMix??70, 0, 100, 1, x=>Math.round(x)+"%", x=>push({convolverMix:x},false)),
      mkToggle("Stereo 3D Wide", c.wideEnabled, val=>push({wideEnabled:val})),
      mkSlider("Width", c.wideLevel??75, 0, 100, 1, x=>Math.round(x)+"%", x=>push({wideLevel:x},false)),
      mkToggle("BS2B Headphone Crossfeed", c.crossfeedEnabled, val=>push({crossfeedEnabled:val})),
      mkToggle("8D Auto-Pan", c.pan8DEnabled, val=>push({pan8DEnabled:val}))
    );
    g.appendChild(cSp);

    const cVoc = document.createElement("div"); cVoc.className="card"; cVoc.innerHTML="<h2>Karaoke, 4-Stem &amp; Pitch / Time-Stretch</h2>";
    cVoc.append(
      mkToggle("STFT Vocal Control", c.vocalEnabled, val=>push({vocalEnabled:val})),
      mkSlider("Vocal Level (0%=Karaoke · 200%=Acapella)", c.vocalLevel??100, 0, 200, 2, x=>Math.round(x)+"%", x=>push({vocalLevel:x,vocalEnabled:true},false)),
      mkToggle("WSOLA Pitch & Time-Stretch", c.pitchEnabled, val=>push(val?{pitchEnabled:true}:{pitchEnabled:false,losslessSpeed:1.0,timeStretchPreservePitch:false})),
      mkSlider("Pitch Shift", c.pitchSemitones??0, -12, 12, 0.05, x=>(x>=0?"+":"")+x.toFixed(2)+" st", x=>push({pitchSemitones:x,pitchEnabled:Math.abs(x)>0.01||Math.abs((c.losslessSpeed??1)-1)>0.005},false)),
      mkSlider("FLAC Varispeed", c.losslessSpeed??1, 0.5, 2.0, 0.02, x=>x.toFixed(2)+"x", x=>push({losslessSpeed:x,pitchEnabled:Math.abs(x-1)>0.005||Math.abs(c.pitchSemitones??0)>0.01},false)),
      mkToggle("Preserve Pitch during FLAC Speed Change", c.timeStretchPreservePitch, val=>push({timeStretchPreservePitch:val}))
    );
    g.appendChild(cVoc);

    const cDyn = document.createElement("div"); cDyn.className="card"; cDyn.innerHTML="<h2>Dynamics, Saturation &amp; Vintage FX</h2>";
    cDyn.append(
      mkToggle("Tube Saturation", c.tubeEnabled, val=>push({tubeEnabled:val})),
      mkSlider("Tube Drive", c.tubeDriveDb??3, 0, 12, 0.2, x=>x.toFixed(1)+" dB", x=>push({tubeDriveDb:x,tubeEnabled:true},false)),
      mkToggle("Harmonic Exciter", c.exciterEnabled, val=>push({exciterEnabled:val})),
      mkToggle("Night Mode (DRC)", c.nightModeEnabled, val=>push({nightModeEnabled:val})),
      mkToggle("Multiband Compressor", c.multibandEnabled, val=>push({multibandEnabled:val})),
      mkToggle("De-Esser", c.deesserEnabled, val=>push({deesserEnabled:val})),
      mkToggle("Analog Vintage / Lo-Fi", c.lofiEnabled, val=>push({lofiEnabled:val})),
      mkSlider("DJ Filter (LPF <-> HPF)", c.djFilter??0, -1, 1, 0.02, x=>Math.abs(x)<0.03?"Off":(x<0?"LPF "+Math.round(-x*100)+"%":"HPF "+Math.round(x*100)+"%"), x=>push({djFilter:x},false))
    );
    g.appendChild(cDyn);
  } else if(tab==="eq"){
    const cEq = document.createElement("div"); cEq.className="card"; cEq.style.gridColumn="1/-1";
    cEq.innerHTML="<h2>15-Band Graphic EQ &amp; Bass</h2>";
    cEq.appendChild(mkToggle("Enable 15-Band Graphic EQ", c.eqEnabled, val=>push({eqEnabled:val})));
    const ep = document.createElement("div"); ep.className="pills";
    Object.entries(EQ_P).forEach(([n, arr])=>{
      const b=document.createElement("button"); b.className="pill"; b.textContent=n;
      b.onclick=()=>{ push({eqEnabled:n!=="Flat",eqGains:[...arr]},true); toast("EQ: "+n); };
      ep.appendChild(b);
    });
    cEq.appendChild(ep);
    const eqg = document.createElement("div"); eqg.className="eq-grid";
    const gains = Array.isArray(c.eqGains)&&c.eqGains.length===15 ? [...c.eqGains] : new Array(15).fill(0);
    gains.forEach((gv, idx)=>{
      const col=document.createElement("div"); col.className="eq-col";
      const valEl=document.createElement("span"); valEl.textContent=(gv>=0?"+":"")+Number(gv).toFixed(1);
      const sl=document.createElement("input"); sl.type="range"; sl.min=-12; sl.max=12; sl.step=0.5; sl.value=gv;
      sl.oninput=()=>{ gains[idx]=Number(sl.value); valEl.textContent=(gains[idx]>=0?"+":"")+gains[idx].toFixed(1); push({eqEnabled:true,eqGains:[...gains]},false); };
      const lb=document.createElement("span"); lb.textContent=EQ_L[idx];
      col.append(valEl, sl, lb); eqg.appendChild(col);
    });
    cEq.append(eqg,
      mkToggle("Bass Boost", c.bassEnabled, val=>push({bassEnabled:val})),
      mkSlider("Bass Gain", c.bassGainDb??4.5, 0, 12, 0.5, x=>"+"+x.toFixed(1)+" dB", x=>push({bassGainDb:x,bassEnabled:true},false)),
      mkToggle("Sub-Bass Exciter", c.subBassEnabled, val=>push({subBassEnabled:val})),
      mkToggle("Smart Gain (LUFS Target)", c.smartGainEnabled, val=>push({smartGainEnabled:val})),
      mkSlider("Output Gain", c.outputGainDb??0, -12, 12, 0.2, x=>(x>=0?"+":"")+x.toFixed(1)+" dB", x=>push({outputGainDb:x},false)),
      mkSlider("L/R Balance", c.balance??0, -1, 1, 0.02, x=>Math.abs(x)<0.02?"Center":(x<0?"L "+Math.round(-x*100)+"%":"R "+Math.round(x*100)+"%"), x=>push({balance:x},false))
    );
    g.appendChild(cEq);

    const cPeq = document.createElement("div"); cPeq.className="card"; cPeq.style.gridColumn="1/-1";
    cPeq.innerHTML="<h2>10-Band Parametric EQ (AutoEQ / REW Import)</h2>";
    cPeq.appendChild(mkToggle("Enable 10-Band Parametric EQ", c.peqEnabled, val=>push({peqEnabled:val})));
    const ta = document.createElement("textarea");
    ta.placeholder = "Paste AutoEQ ParametricEQ.txt, GraphicEQ.txt, or REW filter output here...";
    const bApp = document.createElement("button"); bApp.className="btn pri"; bApp.textContent="Parse & Apply AutoEQ / REW";
    bApp.onclick=()=>{
      const p = parseAutoEq(ta.value);
      if(!p){ toast("Could not parse AutoEQ / REW text"); return; }
      if(p.mode==="graphic"){ push({eqEnabled:true,eqGains:p.eqGains},true); toast("Applied 15-Band Graphic AutoEQ"); }
      else { push({peqEnabled:true,peqPreampDb:p.peqPreampDb,peqBands:p.peqBands},true); toast("Applied 10-Band Parametric EQ"); }
    };
    cPeq.append(ta, bApp); g.appendChild(cPeq);
  } else if(tab==="ll"){
    const cLl = document.createElement("div"); cLl.className="card"; cLl.innerHTML="<h2>Lossless FLAC Replacement &amp; Blind ABX</h2>";
    const ll = S.lossless||{};
    cLl.innerHTML += `<div class="meta">State: <b>${esc(ll.state||"idle")}</b> ${ll.file?"· "+esc(ll.file):""} ${ll.matchScore?"· Match "+(ll.matchScore*100).toFixed(1)+"%":""}</div>`;
    const abxRow = document.createElement("div"); abxRow.className="pills";
    [[0,"Normal (Auto)"],[1,"Force Original (Dry)"],[2,"Force Lossless FLAC"]].forEach(([m, lbl])=>{
      const b=document.createElement("button"); b.className="pill"+(ll.abxMode===m?" sel":""); b.textContent=lbl;
      b.onclick=async()=>{ await fetch(API+"/api/lossless/abx",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({mode:m})}); loadAll(); };
      abxRow.appendChild(b);
    });
    const bStop = document.createElement("button"); bStop.className="btn dan"; bStop.textContent="Detach FLAC";
    bStop.onclick=async()=>{ await fetch(API+"/api/lossless/stop",{method:"POST"}); loadAll(); };
    abxRow.appendChild(bStop); cLl.appendChild(abxRow);

    const list = document.createElement("div"); list.className="list";
    (LL.files||[]).forEach(f=>{
      const row = document.createElement("div"); row.className="item";
      row.innerHTML = `<div><b>${esc(f.name)}</b><div class="meta">${f.bitDepth}b · ${(f.sampleRate/1000).toFixed(1)} kHz · ${(f.sizeBytes/1048576).toFixed(1)} MB</div></div>`;
      const bA = document.createElement("button"); bA.className="btn pri"; bA.textContent="Anchor";
      bA.onclick=async()=>{ await fetch(API+"/api/lossless/attach",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({file:f.name,hintSec:-1})}); toast("Anchoring "+f.name); setTimeout(loadAll,900); };
      row.appendChild(bA); list.appendChild(row);
    });
    if(!(LL.files||[]).length) list.innerHTML='<div class="meta">No local FLAC/WAV files in %APPDATA%\\TaurusReverb\\lossless yet.</div>';
    cLl.appendChild(list); g.appendChild(cLl);

    const cRec = document.createElement("div"); cRec.className="card"; cRec.innerHTML="<h2>24-Bit WAV Recorder &amp; Loop Chopper</h2>";
    const rec = !!S.system?.recording;
    const rRow = document.createElement("div"); rRow.className="pills";
    const bRec = document.createElement("button"); bRec.className="btn "+(rec?"dan":"pri"); bRec.textContent=rec?`Stop Rec (${Math.round(S.system.recordSec||0)}s)`:"Record 24-bit WAV (Post-DSP)";
    bRec.onclick=async()=>{ await fetch(API+(rec?"/api/record/stop":"/api/record/start"),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({postDsp:true,name:"Mystify-Recording"})}); loadAll(); };
    rRow.appendChild(bRec);
    [4,8,16].forEach(bars=>{
      const b=document.createElement("button"); b.className="btn"; b.textContent=`Chop ${bars}-Bar Loop`;
      b.onclick=async()=>{ const r=await fetch(API+"/api/sample/capture",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({bars,bpm:120,name:"Loop"})}); const d=await r.json(); toast(d.ok?"Saved "+d.file:"Play audio first"); };
      rRow.appendChild(b);
    });
    cRec.appendChild(rRow);
    g.appendChild(cRec);

    const cSl = document.createElement("div"); cSl.className="card"; cSl.style.gridColumn="1/-1";
    cSl.innerHTML="<h2>Soulseek FLAC Downloader &amp; Credentials (Windows DPAPI)</h2>";
    if(!SLSK_ST){
      cSl.innerHTML += '<div class="meta">Soulseek helper (:49733) offline or starting...</div>';
    } else {
      const q = SLSK_ST.queue||{}, j = SLSK_ST.job||{};
      const stLine = document.createElement("div"); stLine.className="meta";
      stLine.innerHTML = `Account: <b>${SLSK_ST.configured?esc(SLSK_ST.username)+" (DPAPI encrypted)":"Not signed in"}</b> · Job: <b>${esc(j.state||"idle")}</b> ${j.track?"("+esc(j.track)+")":""} ${j.progress?Math.round(j.progress)+"%":""} ${esc(j.detail||j.error||"")}<br/>Queue: ${q.remaining||0} remaining · ${q.completed||0} done · ${q.failed||0} failed · Disk: ${Number(q.diskFreeGb||0).toFixed(1)} GB free`;
      cSl.appendChild(stLine);
      if(!SLSK_ST.configured){
        const fRow = document.createElement("div"); fRow.className="row"; fRow.style.flexWrap="wrap";
        const iU = document.createElement("input"); iU.type="text"; iU.placeholder="Soulseek Username"; iU.style.flex="1";
        const iP = document.createElement("input"); iP.type="password"; iP.placeholder="Soulseek Password"; iP.style.flex="1";
        iP.style.cssText="flex:1;background:rgba(0,0,0,.35);border:1px solid var(--bd);border-radius:8px;color:var(--txt);padding:7px 9px;font:inherit;";
        const bIn = document.createElement("button"); bIn.className="btn pri"; bIn.textContent="Sign In";
        bIn.onclick=async()=>{
          if(!iU.value.trim()||!iP.value){ toast("Enter Soulseek username and password"); return; }
          bIn.disabled=true; bIn.textContent="Signing in...";
          try{
            const r=await fetch(SLSK+"/slsk/account",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:iU.value.trim(),password:iP.value})});
            const d=await r.json();
            if(r.ok&&d.ok){ toast("Signed in to Soulseek as "+d.username); loadAll(true); }
            else { toast(d.error||"Soulseek sign-in failed"); bIn.disabled=false; bIn.textContent="Sign In"; }
          }catch{ toast("Helper unreachable"); bIn.disabled=false; bIn.textContent="Sign In"; }
        };
        fRow.append(iU, iP, bIn); cSl.appendChild(fRow);
      } else {
        const sActs = document.createElement("div"); sActs.className="pills";
        const bDlCur = document.createElement("button"); bDlCur.className="btn pri"; bDlCur.textContent="Download Current Track FLAC";
        bDlCur.onclick=async()=>{
          try{
            const ob = await (await fetch(API+"/obs/data",{cache:"no-store"})).json();
            if(!ob.title){ toast("Play a track first"); return; }
            const lead = String(ob.artist||"").split(",")[0].trim();
            const r = await fetch(SLSK+"/slsk/download",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({artist:lead,title:ob.title,durationSec:Math.round(ob.durationSec||0),hintSec:ob.positionSec||-1,autoAttach:true})});
            const d = await r.json(); toast(d.ok?"Downloading FLAC: "+ob.title:(d.error||"Download failed")); loadAll(true);
          }catch{ toast("Could not start download"); }
        };
        const bPQ = document.createElement("button"); bPQ.className="btn"; bPQ.textContent=q.paused?"Resume Queue":"Pause Queue";
        bPQ.onclick=async()=>{ await fetch(SLSK+(q.paused?"/slsk/queue/resume":"/slsk/queue/pause"),{method:"POST"}); loadAll(true); };
        const bCQ = document.createElement("button"); bCQ.className="btn"; bCQ.textContent="Clear Queue";
        bCQ.onclick=async()=>{ await fetch(SLSK+"/slsk/queue/clear",{method:"POST"}); loadAll(true); };
        const bOut = document.createElement("button"); bOut.className="btn dan"; bOut.textContent="Sign Out";
        bOut.onclick=async()=>{ await fetch(SLSK+"/slsk/logout",{method:"POST"}); toast("Signed out of Soulseek"); loadAll(true); };
        sActs.append(bDlCur, bPQ, bCQ, bOut); cSl.appendChild(sActs);
      }
      cSl.appendChild(mkToggle("Reject Fake / Transcoded FLAC (Spectral Cutoff Check)", !!SLSK_ST.rejectFakeFlac, async val=>{
        await fetch(SLSK+"/slsk/options",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({rejectFakeFlac:val})});
        loadAll(true);
      }));
      const hint = document.createElement("div"); hint.className="meta";
      hint.textContent = "Auto-Download Missing FLAC & Pre-Download Next 2 Queue Tracks can be toggled in Mystify -> Settings -> Extensions -> Taurus Audio Engine.";
      cSl.appendChild(hint);
    }
    g.appendChild(cSl);
  } else {
    const cAmb = document.createElement("div"); cAmb.className="card"; cAmb.innerHTML="<h2>Native C++ Ambient, Binaural &amp; Metronome</h2>";
    cAmb.append(
      mkToggle("Ambient Soundscapes", c.ambientEnabled, val=>push({ambientEnabled:val})),
      mkSlider("Ambient Master", c.ambientMaster??0.5, 0, 1, 0.02, x=>Math.round(x*100)+"%", x=>push({ambientMaster:x},false)),
      mkSlider("Rain", c.ambientRain??0.55, 0, 1, 0.02, x=>Math.round(x*100)+"%", x=>push({ambientRain:x},false)),
      mkSlider("Fireplace", c.ambientFire??0, 0, 1, 0.02, x=>Math.round(x*100)+"%", x=>push({ambientFire:x},false)),
      mkSlider("Ocean", c.ambientOcean??0, 0, 1, 0.02, x=>Math.round(x*100)+"%", x=>push({ambientOcean:x},false)),
      mkSlider("Brown Noise", c.ambientBrown??0, 0, 1, 0.02, x=>Math.round(x*100)+"%", x=>push({ambientBrown:x},false)),
      mkToggle("Binaural Beats", c.binauralEnabled, val=>push({binauralEnabled:val})),
      mkSlider("Beat Frequency", c.binauralBeatHz??10, 1, 40, 0.5, x=>x.toFixed(1)+" Hz", x=>push({binauralBeatHz:x},false)),
      mkToggle("Sample-Accurate Metronome", c.metronomeEnabled, val=>push({metronomeEnabled:val})),
      mkSlider("Metronome BPM", c.metronomeBpm??120, 40, 240, 1, x=>Math.round(x)+" BPM", x=>push({metronomeBpm:x},false))
    );
    g.appendChild(cAmb);

    const cSys = document.createElement("div"); cSys.className="card"; cSys.innerHTML="<h2>WASAPI Output, Web Jam &amp; System</h2>";
    const dSel = document.createElement("select");
    DEVS.forEach(dev=>{ const o=document.createElement("option"); o.value=dev.id; o.textContent=dev.name+(dev.isDefault?" (Default)":""); if(dev.isDefault) o.selected=true; dSel.appendChild(o); });
    dSel.onchange=async()=>{ await fetch(API+"/api/audio/device",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:dSel.value})}); toast("Switched audio output device"); setTimeout(loadAll,600); };
    cSys.append(dSel,
      mkToggle("WASAPI Exclusive Mode (Bit-Perfect)", c.exclusiveMode, val=>push({exclusiveMode:val})),
      mkToggle("Auto-Ducking when other apps play", c.duckEnabled, val=>push({duckEnabled:val})),
      mkToggle("Global Hotkeys (Ctrl+Alt+R/B/M)", c.hotkeysEnabled, val=>push({hotkeysEnabled:val})),
      mkToggle("Native Win32 Mini-HUD", c.miniHudEnabled, val=>push({miniHudEnabled:val})),
      mkToggle("Web Jam LAN Server (:49732)", c.webJamEnabled, val=>push({webJamEnabled:val})),
      mkToggle("Live Party Audio Stream (WAV)", c.lanStreamEnabled, val=>push({lanStreamEnabled:val}))
    );
    if(S.webJam?.running && (S.webJam.urls||[]).length){
      const u = S.webJam.urls[0];
      cSys.innerHTML += `<div class="meta">Web Jam URL: <a href="${esc(u)}" target="_blank" rel="noopener" style="color:#86efac">${esc(u)}</a> (${S.webJam.streamClients||0} streaming)</div>`;
    }
    g.appendChild(cSys);
  }
  v.appendChild(g);
}

$("#m-en").onchange = e => push({masterEnabled:e.target.checked}, true);
$("#b-reset").onclick = ()=>{ push({...BASE_RESET}, true); toast("DSP reset to clean bypass"); };
$("#b-refresh").onclick = ()=>loadAll(true);
$("#tabs").onclick = e => { const b = e.target.closest(".tab"); if(!b) return; tab = b.dataset.t; document.querySelectorAll(".tab").forEach(x=>x.classList.toggle("on", x===b)); render(); };

const cv = $("#viz"), cx = cv.getContext("2d");
async function pollSpectrum(){
  if(!document.hidden){
    try{
      const r = await fetch(API+"/api/spectrum?chroma=0",{cache:"no-store"});
      if(r.ok){
        const d = await r.json();
        $("#m-lufs").textContent = d.lufs>-65 ? d.lufs.toFixed(1) : "-inf";
        $("#m-intlufs").textContent = d.lufsIntegrated>-65 ? d.lufsIntegrated.toFixed(1) : "-inf";
        $("#m-peak").textContent = d.truePeakDb>-80 ? d.truePeakDb.toFixed(1)+" dBTP" : "-inf";
        $("#m-dr").textContent = d.dynamicRangeDb>0.1 ? "DR "+d.dynamicRangeDb.toFixed(1) : "--";
        $("#m-pb").textContent = `${(d.phaseCorr>=0?"+":"")+(d.phaseCorr||0).toFixed(2)} / ${d.bpm>45?Math.round(d.bpm):"--"}`;
        const bands = d.bands||[];
        cx.clearRect(0,0,cv.width,cv.height);
        const bw = bands.length ? cv.width/bands.length : 16;
        for(let i=0;i<bands.length;i++){
          const h = Math.max(2, Math.min(1, bands[i]) * (cv.height-8));
          cx.fillStyle = `hsl(${140 + i*2}, 78%, 55%)`;
          cx.fillRect(i*bw+2, cv.height-h-2, Math.max(2, bw-4), h);
        }
      }
    }catch{}
  }
  setTimeout(pollSpectrum, 55);
}
loadAll(true);
pollSpectrum();
setInterval(()=>loadAll(false), 3500);
</script>
</body>
</html>
)TAURUS_CONSOLE";
    return std::string(kHtml);
}

} // namespace taurus
