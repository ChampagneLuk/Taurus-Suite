#include "web_jam.h"
#include "audio_dsp.h"
#include "log_util.h"

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windows.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <sstream>
#include <string>

namespace taurus {

namespace {

SRWLOCK g_jamLock = SRWLOCK_INIT;
std::string g_trackStateJson = "{\"title\":\"Waiting for Spotify\",\"artist\":\"\",\"album\":\"\",\"cover\":\"\",\"isPlaying\":false,\"positionMs\":0,\"durationMs\":0,\"volume\":1,\"lyric\":\"\"}";
std::deque<std::string> g_cmdQueue;

std::atomic<bool> g_running{false};
std::atomic<bool> g_stop{false};
std::atomic<bool> g_lanStreamEnabled{false};
SOCKET g_jamSock = INVALID_SOCKET;
HANDLE g_jamThread = nullptr;

// Lock-free broadcast ring for #46 LAN Audio Streaming (GET /stream.wav)
constexpr uint32_t kStreamRingFrames = 1u << 17; // 131,072 stereo frames (~2.9s)
constexpr uint32_t kStreamRingMask = kStreamRingFrames - 1;
int16_t g_streamRing[kStreamRingFrames * 2]{};
std::atomic<uint64_t> g_streamWrite{0};
std::atomic<uint32_t> g_streamRate{44100};
std::atomic<int> g_streamClients{0};

DWORD WINAPI LanStreamClientProc(LPVOID param) {
    SOCKET c = reinterpret_cast<SOCKET>(param);
    DWORD sndTo = 2500;
    setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&sndTo), sizeof(sndTo));

    uint32_t sr = g_streamRate.load(std::memory_order_relaxed);
    if (sr < 8000 || sr > 192000) sr = 44100;

    std::string hdr =
        "HTTP/1.1 200 OK\r\n"
        "Content-Type: audio/wav\r\n"
        "Access-Control-Allow-Origin: *\r\n"
        "Cache-Control: no-store\r\n"
        "Connection: close\r\n\r\n";

    uint8_t wav[44]{};
    uint32_t infData = 0x7FFFFF00u;
    uint32_t infRiff = infData + 36;
    uint16_t pcmTag = 1, ch = 2, blockAlign = 4, bits = 16;
    uint32_t fmtSz = 16, byteRate = sr * 4;
    std::memcpy(wav + 0, "RIFF", 4);  std::memcpy(wav + 4, &infRiff, 4);
    std::memcpy(wav + 8, "WAVE", 4);  std::memcpy(wav + 12, "fmt ", 4);
    std::memcpy(wav + 16, &fmtSz, 4); std::memcpy(wav + 20, &pcmTag, 2);
    std::memcpy(wav + 22, &ch, 2);    std::memcpy(wav + 24, &sr, 4);
    std::memcpy(wav + 28, &byteRate, 4); std::memcpy(wav + 32, &blockAlign, 2);
    std::memcpy(wav + 34, &bits, 2);  std::memcpy(wav + 36, "data", 4);
    std::memcpy(wav + 40, &infData, 4);

    bool ok = (send(c, hdr.data(), static_cast<int>(hdr.size()), 0) > 0)
           && (send(c, reinterpret_cast<const char*>(wav), 44, 0) == 44);

    uint64_t rd = g_streamWrite.load(std::memory_order_acquire);
    int16_t chunk[2048 * 2];
    while (ok && !g_stop.load(std::memory_order_acquire) && g_lanStreamEnabled.load(std::memory_order_acquire)) {
        uint64_t wt = g_streamWrite.load(std::memory_order_acquire);
        if (wt <= rd) { Sleep(12); continue; }
        uint64_t avail = wt - rd;
        if (avail > kStreamRingFrames / 2) rd = wt - 4096;
        uint32_t take = static_cast<uint32_t>(std::min<uint64_t>(wt - rd, 2048));
        for (uint32_t i = 0; i < take; ++i) {
            uint32_t idx = static_cast<uint32_t>((rd + i) & kStreamRingMask);
            chunk[2 * i] = g_streamRing[2 * idx];
            chunk[2 * i + 1] = g_streamRing[2 * idx + 1];
        }
        rd += take;
        int bytes = static_cast<int>(take * 4);
        const char* p = reinterpret_cast<const char*>(chunk);
        while (bytes > 0) {
            int n = send(c, p, bytes, 0);
            if (n <= 0) { ok = false; break; }
            p += n; bytes -= n;
        }
    }
    closesocket(c);
    g_streamClients.fetch_sub(1, std::memory_order_release);
    return 0;
}

// Sleek embedded dark Liquid Glass mobile Web Jam page
const char* kWebJamHtml = R"HTML(<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<title>Taurus Web Jam</title>
<style>
  :root{--accent:#1ed760;--bg:#0b0c10;}
  *{box-sizing:border-box;-webkit-tap-highlight-color:transparent;}
  body{margin:0;min-height:100vh;color:#f5f5f7;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;
    background:var(--bg);display:flex;align-items:center;justify-content:center;padding:18px;overflow-x:hidden;}
  .bg{position:fixed;inset:-40px;background-size:cover;background-position:center;filter:blur(48px) saturate(180%) brightness(0.42);z-index:-1;transition:background-image .5s ease;}
  .card{width:100%;max-width:410px;padding:22px;border-radius:26px;background:rgba(24,26,32,0.62);
    backdrop-filter:blur(28px) saturate(160%);-webkit-backdrop-filter:blur(28px) saturate(160%);
    border:1px solid rgba(255,255,255,0.14);box-shadow:0 24px 64px rgba(0,0,0,0.65);}
  .badge{display:inline-flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:rgba(255,255,255,.72);margin-bottom:14px;}
  .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);box-shadow:0 0 10px var(--accent);}
  .cover{width:100%;aspect-ratio:1/1;border-radius:18px;object-fit:cover;background:rgba(255,255,255,0.06);box-shadow:0 16px 38px rgba(0,0,0,0.48);margin-bottom:16px;}
  .title{font-size:20px;font-weight:800;letter-spacing:-0.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .artist{font-size:14px;color:rgba(255,255,255,0.68);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .lyric{margin:14px 0 10px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.07);font-size:13.5px;line-height:1.35;color:#fff;min-height:40px;display:flex;align-items:center;justify-content:center;text-align:center;}
  .prog-wrap{margin:12px 0;}
  .range{width:100%;accent-color:var(--accent);cursor:pointer;}
  .times{display:flex;justify-content:space-between;font-size:11px;color:rgba(255,255,255,0.55);font-variant-numeric:tabular-nums;}
  .ctrls{display:flex;align-items:center;justify-content:center;gap:18px;margin:14px 0;}
  .btn{border:none;border-radius:50%;background:rgba(255,255,255,0.12);color:#fff;width:48px;height:48px;font-size:18px;cursor:pointer;display:grid;place-items:center;}
  .btn.play{width:62px;height:62px;background:#fff;color:#000;font-size:22px;}
  .btn:active{transform:scale(0.94);}
  .vol-row{display:flex;align-items:center;gap:10px;margin:10px 0 16px;font-size:12px;color:rgba(255,255,255,0.68);}
  .queue-row{display:flex;gap:8px;margin-top:8px;}
  .queue-in{flex:1;padding:10px 12px;border-radius:12px;border:1px solid rgba(255,255,255,0.14);background:rgba(0,0,0,0.35);color:#fff;font-size:13px;outline:none;}
  .queue-btn{padding:10px 14px;border-radius:12px;border:none;background:var(--accent);color:#000;font-weight:700;font-size:13px;cursor:pointer;}
  .msg{font-size:11.5px;color:var(--accent);margin-top:8px;min-height:16px;text-align:center;}
  canvas{width:100%;height:32px;display:block;margin-top:6px;}
</style>
</head>
<body>
<div class="bg" id="bg"></div>
<div class="card">
  <div class="badge"><span class="dot"></span> Taurus Web Jam · LAN</div>
  <img class="cover" id="cover" alt=""/>
  <div class="title" id="title">Conectando...</div>
  <div class="artist" id="artist"></div>
  <canvas id="spec" width="320" height="32"></canvas>
  <div class="lyric" id="lyric">Sin letra sincronizada</div>
  <div class="prog-wrap">
    <input type="range" class="range" id="seek" min="0" max="1000" value="0"/>
    <div class="times"><span id="pos">0:00</span><span id="dur">0:00</span></div>
  </div>
  <div class="ctrls">
    <button class="btn" onclick="sendCmd({action:'prev'})">&#9198;</button>
    <button class="btn play" id="playBtn" onclick="sendCmd({action:'toggle'})">&#9654;</button>
    <button class="btn" onclick="sendCmd({action:'next'})">&#9197;</button>
  </div>
  <div class="vol-row">
    <span>Vol</span>
    <input type="range" class="range" id="vol" min="0" max="100" value="100"/>
    <span id="volTxt">100%</span>
  </div>
  <div class="queue-row">
    <input class="queue-in" id="qInput" placeholder="Pega enlace o spotify:track:..."/>
    <button class="queue-btn" onclick="addQueue()">+ Cola</button>
  </div>
  <div style="margin-top:12px">
    <div style="font-size:11px;color:rgba(255,255,255,0.62);margin-bottom:4px">Audio en vivo por LAN (Party Sync)</div>
    <audio id="lanAudio" controls preload="none" src="/stream.wav" style="width:100%;height:34px"></audio>
  </div>
  <div class="msg" id="msg"></div>
</div>
<script>
let seeking=false, volDrag=false, curDur=0;
const fmt=ms=>{const s=Math.max(0,Math.floor(ms/1000));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0');};
async function sendCmd(obj){
  try{await fetch('/jam/command',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(obj)});}catch{}
}
async function addQueue(){
  const inp=document.getElementById('qInput');
  const v=inp.value.trim(); if(!v) return;
  await sendCmd({action:'queue',uri:v});
  inp.value='';
  const m=document.getElementById('msg'); m.textContent='Enviado a la cola de Spotify';
  setTimeout(()=>m.textContent='',2500);
}
const seekEl=document.getElementById('seek');
seekEl.addEventListener('pointerdown',()=>seeking=true);
seekEl.addEventListener('change',()=>{seeking=false; if(curDur>0) sendCmd({action:'seek',positionMs:Math.round((seekEl.value/1000)*curDur)});});
const volEl=document.getElementById('vol');
volEl.addEventListener('pointerdown',()=>volDrag=true);
volEl.addEventListener('input',()=>document.getElementById('volTxt').textContent=volEl.value+'%');
volEl.addEventListener('change',()=>{volDrag=false; sendCmd({action:'volume',volume:Number(volEl.value)/100});});

async function pollState(){
  try{
    const r=await fetch('/jam/state',{cache:'no-store'});
    if(!r.ok) return;
    const d=await r.json();
    document.getElementById('title').textContent=d.title||'Spotify en pausa';
    document.getElementById('artist').textContent=d.artist||'';
    if(d.cover){
      document.getElementById('cover').src=d.cover;
      document.getElementById('bg').style.backgroundImage='url("'+d.cover+'")';
    }
    document.getElementById('playBtn').innerHTML=d.isPlaying?'&#10074;&#10074;':'&#9654;';
    document.getElementById('lyric').textContent=d.lyric||'En reproducción en PC';
    curDur=d.durationMs||0;
    document.getElementById('pos').textContent=fmt(d.positionMs||0);
    document.getElementById('dur').textContent=fmt(curDur);
    if(!seeking && curDur>0) seekEl.value=String(Math.round((d.positionMs/curDur)*1000));
    if(!volDrag && typeof d.volume==='number'){
      const vp=Math.round(d.volume*100);
      volEl.value=String(vp);
      document.getElementById('volTxt').textContent=vp+'%';
    }
  }catch{}
}
async function pollSpec(){
  try{
    const r=await fetch('/jam/spectrum',{cache:'no-store'});
    if(!r.ok) return;
    const d=await r.json();
    const cv=document.getElementById('spec'), ctx=cv.getContext('2d');
    ctx.clearRect(0,0,cv.width,cv.height);
    const b=d.bands||[], w=cv.width/Math.max(1,b.length);
    ctx.fillStyle='rgba(30,215,96,0.78)';
    for(let i=0;i<b.length;i++){
      const h=Math.max(2,b[i]*cv.height);
      ctx.fillRect(i*w+2,cv.height-h,Math.max(2,w-4),h);
    }
  }catch{}
}
setInterval(pollState,800); pollState();
setInterval(pollSpec,110);
</script>
</body></html>)HTML";

void SendResp(SOCKET c, int code, const char* status, const char* ctype, const std::string& body) {
    std::ostringstream os;
    os << "HTTP/1.1 " << code << " " << status << "\r\n"
       << "Access-Control-Allow-Origin: *\r\n"
       << "Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n"
       << "Access-Control-Allow-Headers: Content-Type\r\n"
       << "Cache-Control: no-store\r\n"
       << "Connection: close\r\n";
    if (ctype) {
        os << "Content-Type: " << ctype << "\r\n"
           << "Content-Length: " << body.size() << "\r\n\r\n"
           << body;
    } else {
        os << "Content-Length: 0\r\n\r\n";
    }
    std::string raw = os.str();
    size_t sent = 0;
    while (sent < raw.size()) {
        int n = send(c, raw.data() + sent, static_cast<int>(raw.size() - sent), 0);
        if (n <= 0) break;
        sent += static_cast<size_t>(n);
    }
}

std::string SerializeSpectrumJson() {
    SpectrumSnapshot sp = ComputeLiveSpectrum();
    std::ostringstream os;
    os << "{\"rms\":" << sp.rms << ",\"peak\":" << sp.peak << ",\"bands\":[";
    for (uint32_t i = 0; i < kSpectrumBins; ++i) {
        if (i > 0) os << ",";
        os << sp.bands[i];
    }
    os << "]}";
    return os.str();
}

bool HandleJamClient(SOCKET c) {
    DWORD timeoutMs = 2000;
    setsockopt(c, SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<const char*>(&timeoutMs), sizeof(timeoutMs));
    setsockopt(c, SOL_SOCKET, SO_SNDTIMEO, reinterpret_cast<const char*>(&timeoutMs), sizeof(timeoutMs));

    std::string req;
    char buf[1024];
    size_t headerEnd = std::string::npos;
    size_t clen = 0;

    while (req.size() < 8192) {
        int n = recv(c, buf, sizeof(buf), 0);
        if (n <= 0) break;
        req.append(buf, static_cast<size_t>(n));
        if (headerEnd == std::string::npos) {
            headerEnd = req.find("\r\n\r\n");
            if (headerEnd != std::string::npos) {
                std::string lo = req.substr(0, headerEnd);
                for (char& ch : lo) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
                size_t p = lo.find("content-length:");
                if (p != std::string::npos) {
                    clen = static_cast<size_t>(std::strtoul(lo.c_str() + p + 15, nullptr, 10));
                    if (clen > 2048) { SendResp(c, 413, "Payload Too Large", "application/json", "{}"); return true; }
                }
            }
        }
        if (headerEnd != std::string::npos && req.size() >= headerEnd + 4 + clen) break;
    }
    if (headerEnd == std::string::npos) return true;

    size_t le = req.find("\r\n");
    std::string fl = req.substr(0, le);
    size_t sp1 = fl.find(' ');
    size_t sp2 = (sp1 != std::string::npos) ? fl.find(' ', sp1 + 1) : std::string::npos;
    if (sp1 == std::string::npos || sp2 == std::string::npos) return true;

    std::string method = fl.substr(0, sp1);
    std::string path = fl.substr(sp1 + 1, sp2 - sp1 - 1);
    std::string body = req.substr(headerEnd + 4, clen);

    if (method == "OPTIONS") {
        SendResp(c, 204, "No Content", nullptr, "");
    } else if (method == "GET" && (path == "/" || path == "/index.html")) {
        SendResp(c, 200, "OK", "text/html; charset=utf-8", kWebJamHtml);
    } else if (method == "GET" && path == "/jam/state") {
        SendResp(c, 200, "OK", "application/json", GetWebJamTrackState());
    } else if (method == "GET" && path == "/jam/spectrum") {
        SendResp(c, 200, "OK", "application/json", SerializeSpectrumJson());
    } else if (method == "GET" && path == "/stream.wav") {
        if (!g_lanStreamEnabled.load(std::memory_order_acquire) || g_streamClients.load(std::memory_order_acquire) >= 6) {
            SendResp(c, 503, "Service Unavailable", "text/plain", "LAN Audio Stream disabled or full");
            return true;
        }
        g_streamClients.fetch_add(1, std::memory_order_release);
        HANDLE th = CreateThread(nullptr, 0, LanStreamClientProc, reinterpret_cast<LPVOID>(c), 0, nullptr);
        if (th) { CloseHandle(th); return false; } // socket owned by streaming thread
        g_streamClients.fetch_sub(1, std::memory_order_release);
        SendResp(c, 500, "Internal Server Error", "text/plain", "Thread error");
    } else if (method == "POST" && path == "/jam/command") {
        if (!body.empty() && body.front() == '{' && body.back() == '}') {
            PushWebJamCommand(body);
        }
        SendResp(c, 200, "OK", "application/json", "{\"ok\":true}");
    } else {
        SendResp(c, 404, "Not Found", "application/json", "{\"error\":\"not_found\"}");
    }
    return true;
}

DWORD WINAPI JamServerProc(LPVOID) {
    WSADATA wsa{};
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) return 1;

    SOCKET s = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (s == INVALID_SOCKET) { WSACleanup(); return 1; }

    BOOL reuse = TRUE;
    setsockopt(s, SOL_SOCKET, SO_REUSEADDR, reinterpret_cast<const char*>(&reuse), sizeof(reuse));

    sockaddr_in addr{};
    addr.sin_family = AF_INET;
    addr.sin_port = htons(kWebJamPort);
    addr.sin_addr.s_addr = htonl(INADDR_ANY); // LAN accessible when explicitly enabled

    if (bind(s, reinterpret_cast<sockaddr*>(&addr), sizeof(addr)) == SOCKET_ERROR ||
        listen(s, 8) == SOCKET_ERROR) {
        LogPrintf("WebJam bind/listen :%u failed err=%d", kWebJamPort, WSAGetLastError());
        closesocket(s);
        WSACleanup();
        g_running.store(false, std::memory_order_release);
        return 1;
    }

    g_jamSock = s;
    g_running.store(true, std::memory_order_release);
    LogPrintf("WebJam LAN server listening on 0.0.0.0:%u", kWebJamPort);

    while (!g_stop.load(std::memory_order_acquire)) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(s, &rfds);
        timeval tv{0, 250000};
        int sel = select(0, &rfds, nullptr, nullptr, &tv);
        if (sel > 0 && FD_ISSET(s, &rfds)) {
            SOCKET client = accept(s, nullptr, nullptr);
            if (client != INVALID_SOCKET) {
                if (HandleJamClient(client)) {
                    closesocket(client);
                }
            }
        }
    }

    closesocket(s);
    g_jamSock = INVALID_SOCKET;
    g_running.store(false, std::memory_order_release);
    WSACleanup();
    LogPrintf("WebJam LAN server stopped");
    return 0;
}

} // namespace

bool SetWebJamRunning(bool enabled) {
    if (enabled) {
        if (g_jamThread && g_running.load(std::memory_order_acquire)) return true;
        if (g_jamThread) {
            WaitForSingleObject(g_jamThread, 500);
            CloseHandle(g_jamThread);
            g_jamThread = nullptr;
        }
        g_stop.store(false, std::memory_order_release);
        g_jamThread = CreateThread(nullptr, 0, JamServerProc, nullptr, 0, nullptr);
        return g_jamThread != nullptr;
    } else {
        g_stop.store(true, std::memory_order_release);
        if (g_jamSock != INVALID_SOCKET) {
            closesocket(g_jamSock);
            g_jamSock = INVALID_SOCKET;
        }
        if (g_jamThread) {
            WaitForSingleObject(g_jamThread, 1000);
            CloseHandle(g_jamThread);
            g_jamThread = nullptr;
        }
        g_running.store(false, std::memory_order_release);
        return true;
    }
}

bool IsWebJamRunning() {
    return g_running.load(std::memory_order_acquire);
}

std::vector<std::string> GetWebJamUrls() {
    std::vector<std::string> urls;
    ULONG sz = 16384;
    std::vector<uint8_t> buf(sz);
    auto* addrs = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buf.data());
    if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                             nullptr, addrs, &sz) == ERROR_BUFFER_OVERFLOW) {
        buf.resize(sz);
        addrs = reinterpret_cast<IP_ADAPTER_ADDRESSES*>(buf.data());
    }
    if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                             nullptr, addrs, &sz) == NO_ERROR) {
        for (auto* a = addrs; a; a = a->Next) {
            if (a->OperStatus != IfOperStatusUp) continue;
            if (a->IfType == IF_TYPE_SOFTWARE_LOOPBACK) continue;
            for (auto* u = a->FirstUnicastAddress; u; u = u->Next) {
                if (u->Address.lpSockaddr && u->Address.lpSockaddr->sa_family == AF_INET) {
                    auto* sin = reinterpret_cast<sockaddr_in*>(u->Address.lpSockaddr);
                    char ip[64]{};
                    if (inet_ntop(AF_INET, &sin->sin_addr, ip, sizeof(ip))) {
                        if (std::strncmp(ip, "169.254.", 8) == 0 || std::strncmp(ip, "127.", 4) == 0) continue;
                        urls.push_back(std::string("http://") + ip + ":" + std::to_string(kWebJamPort));
                    }
                }
            }
        }
    }
    if (urls.empty()) {
        urls.push_back(std::string("http://127.0.0.1:") + std::to_string(kWebJamPort));
    }
    return urls;
}

void UpdateWebJamTrackState(const std::string& jsonState) {
    if (jsonState.size() > 8192) return;
    AcquireSRWLockExclusive(&g_jamLock);
    g_trackStateJson = jsonState;
    ReleaseSRWLockExclusive(&g_jamLock);
}

std::string GetWebJamTrackState() {
    AcquireSRWLockShared(&g_jamLock);
    std::string copy = g_trackStateJson;
    ReleaseSRWLockShared(&g_jamLock);
    return copy;
}

void PushWebJamCommand(const std::string& jsonCmd) {
    AcquireSRWLockExclusive(&g_jamLock);
    if (g_cmdQueue.size() < 32) {
        g_cmdQueue.push_back(jsonCmd);
    }
    ReleaseSRWLockExclusive(&g_jamLock);
}

std::string DrainWebJamCommandsJson() {
    std::ostringstream os;
    os << "{\"commands\":[";
    AcquireSRWLockExclusive(&g_jamLock);
    bool first = true;
    while (!g_cmdQueue.empty()) {
        if (!first) os << ",";
        first = false;
        os << g_cmdQueue.front();
        g_cmdQueue.pop_front();
    }
    ReleaseSRWLockExclusive(&g_jamLock);
    os << "]}";
    return os.str();
}

void SetLanStreamEnabled(bool enabled) {
    g_lanStreamEnabled.store(enabled, std::memory_order_release);
}

void PublishLanStreamSamples(const float* interleaved, uint32_t frames, uint32_t stride, uint32_t sampleRate) {
    if (!g_lanStreamEnabled.load(std::memory_order_relaxed) || g_streamClients.load(std::memory_order_relaxed) <= 0) return;
    if (!interleaved || frames == 0 || stride < 1) return;
    g_streamRate.store(sampleRate, std::memory_order_relaxed);
    uint64_t w = g_streamWrite.load(std::memory_order_relaxed);
    const bool stereo = (stride >= 2);
    for (uint32_t i = 0; i < frames; ++i) {
        const float* fp = interleaved + static_cast<size_t>(i) * stride;
        float fl = std::max(-1.0f, std::min(1.0f, std::isfinite(fp[0]) ? fp[0] : 0.0f));
        float fr = stereo ? std::max(-1.0f, std::min(1.0f, std::isfinite(fp[1]) ? fp[1] : fl)) : fl;
        uint32_t idx = static_cast<uint32_t>((w + i) & kStreamRingMask);
        g_streamRing[2 * idx]     = static_cast<int16_t>(fl * 32767.0f);
        g_streamRing[2 * idx + 1] = static_cast<int16_t>(fr * 32767.0f);
    }
    g_streamWrite.store(w + frames, std::memory_order_release);
}

} // namespace taurus
