"""
Taurus PC Suite - Soulseek Lossless Downloader Helper (Pure Python stdlib)
- Native Soulseek wire protocol client (server.slsknet.org:2242, compatible with Taurus SLSoulseek.m)
- Windows DPAPI credential encryption (%APPDATA%\\TaurusReverb\\soulseek.json)
- Loopback-only HTTP API on 127.0.0.1:49733 for taurus-suite.js
- Auto-exits immediately when parent Spotify.exe terminates (--parent-pid)
"""

import argparse
import base64
import ctypes
from ctypes import wintypes
import hashlib
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import random
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.parse
import urllib.request
import zlib

SLSK_HOST = "server.slsknet.org"
SLSK_PORT = 2242
CONTROL_PORT = 49731
DEFAULT_PORT = 49733

MAX_CANDIDATES = 6
SEARCH_SECONDS = 14.0
SEARCH_EXTRA_SECONDS = 10.0
WAIT_SLOT_FREE = 60.0
WAIT_QUEUED = 90.0
STALL_SECONDS = 30.0
MAX_FILE_BYTES = 500 * 1000 * 1000


def get_config_dir() -> str:
    appdata = os.environ.get("APPDATA") or os.path.expanduser("~")
    path = os.path.join(appdata, "TaurusReverb")
    os.makedirs(path, exist_ok=True)
    return path


def get_lossless_dir() -> str:
    path = os.path.join(get_config_dir(), "lossless")
    os.makedirs(path, exist_ok=True)
    return path


def get_creds_path() -> str:
    return os.path.join(get_config_dir(), "soulseek.json")


# ---- Windows DPAPI credential protection ----

class DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", wintypes.DWORD),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


_crypt32 = ctypes.windll.crypt32
_kernel32 = ctypes.windll.kernel32
_crypt32.CryptProtectData.argtypes = [
    ctypes.POINTER(DATA_BLOB), wintypes.LPCWSTR, ctypes.POINTER(DATA_BLOB),
    ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(DATA_BLOB),
]
_crypt32.CryptProtectData.restype = wintypes.BOOL
_crypt32.CryptUnprotectData.argtypes = [
    ctypes.POINTER(DATA_BLOB), ctypes.POINTER(wintypes.LPWSTR), ctypes.POINTER(DATA_BLOB),
    ctypes.c_void_p, ctypes.c_void_p, wintypes.DWORD, ctypes.POINTER(DATA_BLOB),
]
_crypt32.CryptUnprotectData.restype = wintypes.BOOL
_kernel32.LocalFree.argtypes = [ctypes.c_void_p]
_kernel32.LocalFree.restype = ctypes.c_void_p

CRYPTPROTECT_UI_FORBIDDEN = 0x1


def dpapi_protect(plaintext: bytes) -> bytes:
    if not plaintext:
        return b""
    buf = ctypes.create_string_buffer(plaintext, len(plaintext))
    in_blob = DATA_BLOB(len(plaintext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out_blob = DATA_BLOB()
    if not _crypt32.CryptProtectData(
        ctypes.byref(in_blob), "TaurusSoulseek", None, None, None,
        CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out_blob)
    ):
        raise OSError("CryptProtectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        _kernel32.LocalFree(out_blob.pbData)


def dpapi_unprotect(ciphertext: bytes) -> bytes:
    if not ciphertext:
        return b""
    buf = ctypes.create_string_buffer(ciphertext, len(ciphertext))
    in_blob = DATA_BLOB(len(ciphertext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
    out_blob = DATA_BLOB()
    if not _crypt32.CryptUnprotectData(
        ctypes.byref(in_blob), None, None, None, None,
        CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out_blob)
    ):
        raise OSError("CryptUnprotectData failed")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        _kernel32.LocalFree(out_blob.pbData)


def load_credentials():
    path = get_creds_path()
    if not os.path.isfile(path):
        return None, None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        user = (data.get("username") or "").strip()
        b64 = data.get("dpapi_b64") or ""
        if not user or not b64:
            return None, None
        pw = dpapi_unprotect(base64.b64decode(b64)).decode("utf-8")
        return user, pw
    except Exception:
        return None, None


def save_credentials(username: str, password: str):
    enc = dpapi_protect(password.encode("utf-8"))
    payload = {
        "username": username.strip(),
        "dpapi_b64": base64.b64encode(enc).decode("ascii"),
    }
    tmp = get_creds_path() + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2)
    os.replace(tmp, get_creds_path())


def clear_credentials():
    path = get_creds_path()
    if os.path.exists(path):
        os.remove(path)


# ---- Track matching & scoring (port of Taurus SLSoulseek.m / TrackMatcher) ----

def _fold_diacritics(text: str) -> str:
    nfd = unicodedata.normalize("NFKD", text or "")
    return "".join(ch for ch in nfd if not unicodedata.combining(ch)).lower()


def _alnum(text: str) -> str:
    return "".join(ch.lower() for ch in text if ch.isalnum())


_TITLE_NOISE_PATTERNS = [
    re.compile(r"\([^)]*\)", re.IGNORECASE),
    re.compile(r"\[[^\]]*\]", re.IGNORECASE),
    re.compile(r"\b(feat|ft|featuring)\.?\s.*$", re.IGNORECASE),
    re.compile(
        r"\s-\s.*\b(remaster|remastered|version|edit|mix|mono|stereo|live|recorded|"
        r"single|radio|acoustic|demo|bonus|deluxe|explicit|instrumental|from|session|take)\b.*$",
        re.IGNORECASE,
    ),
]


def normalize_title(title: str) -> str:
    folded = _fold_diacritics(title)
    text = folded
    for pat in _TITLE_NOISE_PATTERNS:
        text = pat.sub(" ", text)
    res = _alnum(text)
    return res if res else _alnum(folded)


def normalize_name(name: str) -> str:
    text = _fold_diacritics(name).replace("&", " and ").strip()
    if text.startswith("the ") and len(text) > 4:
        text = text[4:]
    return _alnum(text)


_ARTIST_SEP = re.compile(
    r"\s*(,|;|/|&|\+|\bfeat\b\.?|\bft\b\.?|\bfeaturing\b|\bwith\b|\bvs\b\.?|\bx\b|\band\b)\s*",
    re.IGNORECASE,
)


def artist_keys(credit: str) -> set:
    keys = set()
    whole = normalize_name(credit)
    if whole:
        keys.add(whole)
    marked = _ARTIST_SEP.sub("\n", credit or "")
    for part in marked.split("\n"):
        k = normalize_name(part)
        if len(k) >= 2:
            keys.add(k)
    return keys


_VARIANT_PATTERNS = [
    ("live", re.compile(r"\blive\b")),
    ("remix", re.compile(r"\b(re-?mix(es|ed)?|rmx)\b")),
    ("karaoke", re.compile(r"\bkaraoke\b")),
    ("instrumental", re.compile(r"\binstrumentals?\b")),
    ("acapella", re.compile(r"\ba\s?cap+ell+a\b")),
    ("cover", re.compile(r"\bcovers?\b")),
    ("tribute", re.compile(r"\btribute\b")),
    ("nightcore", re.compile(r"\bnightcore\b")),
    ("sped up", re.compile(r"\bsped\s?up\b")),
    ("slowed", re.compile(r"\bslowed\b")),
    ("acoustic", re.compile(r"\bacoustic\b")),
    ("unplugged", re.compile(r"\bunplugged\b")),
    ("demo", re.compile(r"\bdemo\b")),
    ("8bit", re.compile(r"\b8[\s-]?bit\b")),
    ("extended", re.compile(r"\bextended\b")),
]


def variant_words(text: str) -> set:
    folded = " " + re.sub(r"[_.]", " ", (text or "").lower()) + " "
    return {name for name, pat in _VARIANT_PATTERNS if pat.search(folded)}


def build_search_query(artist: str, title: str, include_artist: bool = True) -> str:
    clean = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", title or "")
    clean = re.sub(r"\s-\s.*$", " ", clean)
    clean = re.sub(r"\b(feat|ft|featuring)\.?\s.*$", " ", clean, flags=re.IGNORECASE)
    text = f"{artist} {clean}" if (include_artist and artist) else clean
    words = []
    for w in text.split():
        if "'" in w or "\u2019" in w:
            continue
        trimmed = "".join(ch for ch in w if ch.isalnum())
        if trimmed:
            words.append(trimmed)
    return " ".join(words)


def safe_filename(artist: str, title: str, ext: str = "flac") -> str:
    raw = f"{artist} - {title}" if artist else title
    cleaned = re.sub(r'[\\/:*?"<>|]+', "-", raw).strip(" .")
    if not cleaned:
        cleaned = "Track"
    if len(cleaned) > 150:
        cleaned = cleaned[:150].rstrip(" .")
    return f"{cleaned}.{ext}"


class SLResult:
    __slots__ = (
        "username", "path", "raw_path", "title", "ext", "file_size",
        "bitrate", "duration", "sample_rate", "bit_depth",
        "slot_free", "speed", "queue_len", "score",
    )

    def __init__(self):
        self.username = ""
        self.path = ""
        self.raw_path = b""
        self.title = ""
        self.ext = ""
        self.file_size = 0
        self.bitrate = 0
        self.duration = 0.0
        self.sample_rate = 0
        self.bit_depth = 0
        self.slot_free = False
        self.speed = 0
        self.queue_len = 0
        self.score = -10**9


def score_candidate(res: SLResult, artists: set, wanted_title: str,
                    wanted_variants: set, wanted_duration: float):
    if res.ext not in ("flac", "wav"):
        return None
    if 0 < res.file_size <= 400_000:
        return None
    if not wanted_title:
        return None
    file_title = normalize_title(res.title)
    if wanted_title not in file_title:
        return None

    score = 0
    residual = file_title
    for artist in sorted(artists):
        if len(artist) < 2:
            continue
        if artist in residual:
            residual = residual.replace(artist, "", 1)
            break
    residual = residual.lstrip("0123456789")
    if residual == wanted_title:
        score += 20
    elif residual.startswith(wanted_title) or residual.endswith(wanted_title):
        score += 8
        if len(residual) - len(wanted_title) > 14:
            score -= 10
    elif len(wanted_title) < 8:
        return None

    haystack = f"{res.path} {res.title}"
    norm_hay = normalize_name(haystack)
    if any(len(a) >= 2 and a in norm_hay for a in artists):
        score += 10
    else:
        score -= 15

    vwords = variant_words(haystack)
    for v in vwords:
        if v not in wanted_variants:
            return None
    if wanted_variants and not (vwords & wanted_variants):
        score -= 10

    if wanted_duration > 0:
        if res.duration > 0:
            diff = abs(res.duration - wanted_duration)
            if diff <= 2:
                score += 15
            elif diff <= 5:
                score += 10
            elif diff <= 10:
                score += 3
            elif diff <= 20:
                score -= 10
            else:
                return None
        else:
            score -= 3

    if res.sample_rate > 192000:
        return None
    score += 32 if res.ext == "flac" else 24
    if res.sample_rate > 96000:
        score -= 8
    if res.slot_free:
        score += 12
    score -= min(res.queue_len, 400) // 20
    if res.speed > 1_000_000:
        score += 4
    return score


def rank_candidates(offered, title: str, artist: str, duration: float):
    wanted_title = normalize_title(title)
    artists = artist_keys(artist)
    wanted_variants = variant_words(title)
    scored = []
    for res in offered:
        s = score_candidate(res, artists, wanted_title, wanted_variants, duration)
        if s is None:
            continue
        res.score = s
        scored.append(res)
    scored.sort(key=lambda r: r.score, reverse=True)
    best = []
    seen_users = set()
    for res in scored:
        if res.username in seen_users:
            continue
        seen_users.add(res.username)
        best.append(res)
        if len(best) >= MAX_CANDIDATES:
            break
    return best


# ---- FLAC ID3v2 header stripper ----

def find_flac_offset(path: str) -> int:
    try:
        with open(path, "rb") as f:
            head = f.read(10)
            if len(head) >= 4 and head[:4] == b"fLaC":
                return 0
            if len(head) == 10 and head[:3] == b"ID3":
                tag = ((head[6] & 0x7F) << 21) | ((head[7] & 0x7F) << 14) | ((head[8] & 0x7F) << 7) | (head[9] & 0x7F)
                tag += 10 + (10 if (head[5] & 0x10) else 0)
                f.seek(tag)
                if f.read(4) == b"fLaC":
                    return tag
    except OSError:
        return -1
    return -1


def strip_file_head(path: str, offset: int) -> bool:
    if offset <= 0:
        return True
    tmp = path + ".cut"
    try:
        with open(path, "rb") as fin, open(tmp, "wb") as fout:
            fin.seek(offset)
            while True:
                chunk = fin.read(65536)
                if not chunk:
                    break
                fout.write(chunk)
        os.replace(tmp, path)
        return True
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        return False


def is_valid_wav(path: str) -> bool:
    try:
        with open(path, "rb") as f:
            h = f.read(12)
            return len(h) == 12 and h[:4] == b"RIFF" and h[8:12] == b"WAVE"
    except OSError:
        return False


# ---- Soulseek wire protocol helpers ----

def sl_put_u8(v: int) -> bytes:
    return struct.pack("<B", v & 0xFF)


def sl_put_u32(v: int) -> bytes:
    return struct.pack("<I", v & 0xFFFFFFFF)


def sl_put_u64(v: int) -> bytes:
    return struct.pack("<Q", v & 0xFFFFFFFFFFFFFFFF)


def sl_put_bytes(b: bytes) -> bytes:
    return sl_put_u32(len(b)) + b


def sl_put_str(s: str) -> bytes:
    return sl_put_bytes(s.encode("utf-8"))


def sl_frame(body: bytes) -> bytes:
    return sl_put_u32(len(body)) + body


def sl_msg(code: int, payload: bytes = b"") -> bytes:
    return sl_frame(sl_put_u32(code) + payload)


def sl_addr_str(val: int) -> str:
    return f"{(val >> 24) & 255}.{(val >> 16) & 255}.{(val >> 8) & 255}.{val & 255}"


def sl_decode_text(raw: bytes) -> str:
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError:
        return raw.decode("latin-1", errors="replace")


class SLReader:
    def __init__(self, data: bytes, offset: int = 0):
        self.data = data
        self.off = offset
        self.bad = False

    def u8(self) -> int:
        if self.bad or self.off + 1 > len(self.data):
            self.bad = True
            return 0
        v = self.data[self.off]
        self.off += 1
        return v

    def u32(self) -> int:
        if self.bad or self.off + 4 > len(self.data):
            self.bad = True
            return 0
        v = struct.unpack_from("<I", self.data, self.off)[0]
        self.off += 4
        return v

    def u64(self) -> int:
        if self.bad or self.off + 8 > len(self.data):
            self.bad = True
            return 0
        v = struct.unpack_from("<Q", self.data, self.off)[0]
        self.off += 8
        return v

    def raw_bytes(self) -> bytes:
        n = self.u32()
        if self.bad or n > len(self.data) - self.off:
            self.bad = True
            return b""
        b = self.data[self.off:self.off + n]
        self.off += n
        return b

    def text(self) -> str:
        return sl_decode_text(self.raw_bytes())


def sl_read_exact(sock: socket.socket, n: int, stop_fn) -> bytes:
    chunks = bytearray()
    while len(chunks) < n:
        if stop_fn():
            return b""
        try:
            r, _, _ = select.select([sock], [], [], 0.25)
            if not r:
                continue
            part = sock.recv(n - len(chunks))
            if not part:
                return b""
            chunks.extend(part)
        except OSError:
            return b""
    return bytes(chunks)


def sl_read_frame(sock: socket.socket, stop_fn) -> bytes:
    hdr = sl_read_exact(sock, 4, stop_fn)
    if len(hdr) != 4:
        return b""
    length = struct.unpack("<I", hdr)[0]
    if length == 0 or length > 16 * 1024 * 1024:
        return b""
    return sl_read_exact(sock, length, stop_fn)


class PendingTransfer:
    def __init__(self, user, filename, raw_name, dest, size, deadline):
        self.user = user
        self.filename = filename
        self.raw_name = raw_name
        self.dest = dest
        self.size = size
        self.token = 0
        self.state = 0  # 0 queued, 1 ready, 2 done, 3 failed
        self.transferring = False
        self.reason = ""
        self.deadline = deadline


class SoulseekSession:
    def __init__(self, progress_cb=None, cancel_ev: threading.Event = None):
        self.sock = None
        self.me = ""
        self.closed = False
        self.lost = False
        self.cancel_ev = cancel_ev or threading.Event()
        self.progress_cb = progress_cb
        self._send_lock = threading.Lock()
        self._lock = threading.Lock()
        self._results = []
        self._search_token = 0
        self._searching = False
        self._addresses = {}
        self._waiters = {}
        self._pending = {}
        self._peer_slots = threading.Semaphore(32)

    def stopped(self) -> bool:
        return self.closed or self.cancel_ev.is_set()

    def close(self):
        self.closed = True
        s = self.sock
        self.sock = None
        if s is not None:
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass
            try:
                s.close()
            except OSError:
                pass

    def _send_server(self, frame: bytes) -> bool:
        with self._send_lock:
            if not self.sock:
                return False
            try:
                self.sock.sendall(frame)
                return True
            except OSError:
                return False

    def login(self, username: str, password: str) -> str:
        self.me = username
        try:
            self.sock = socket.create_connection((SLSK_HOST, SLSK_PORT), timeout=12.0)
            self.sock.settimeout(None)
        except OSError:
            return "Could not reach server.slsknet.org:2242."

        md5_hex = hashlib.md5((username + password).encode("utf-8")).hexdigest()
        payload = (
            sl_put_str(username)
            + sl_put_str(password)
            + sl_put_u32(160)
            + sl_put_str(md5_hex)
            + sl_put_u32(1)
        )
        if not self._send_server(sl_msg(1, payload)):
            return "Could not send Soulseek login."

        deadline = time.monotonic() + 20.0
        answer = sl_read_frame(self.sock, lambda: self.stopped() or time.monotonic() > deadline)
        if not answer:
            return "Soulseek server did not answer login."
        r = SLReader(answer)
        if r.u32() != 1:
            return "Unexpected Soulseek login response."
        if r.u8() == 0:
            reason = r.text()
            if reason == "INVALIDPASS":
                return "Invalid Soulseek password."
            if reason == "INVALIDUSERNAME":
                return "Invalid Soulseek username."
            return f"Soulseek rejected login ({reason})."

        self._send_server(sl_msg(28, sl_put_u32(2)))  # SetStatus online
        self._send_server(sl_msg(35, sl_put_u32(0) + sl_put_u32(0)))  # SharedFoldersFiles
        t = threading.Thread(target=self._server_loop, daemon=True)
        t.start()
        return ""

    def _server_loop(self):
        while not self.closed and self.sock:
            body = sl_read_frame(self.sock, lambda: self.closed)
            if not body:
                break
            r = SLReader(body)
            code = r.u32()
            if code == 3:  # GetPeerAddress
                user = r.text()
                ip_val = r.u32()
                port = r.u32()
                if r.bad or not user:
                    continue
                with self._lock:
                    self._addresses[user] = (sl_addr_str(ip_val), port)
                    ev = self._waiters.get(user)
                if ev:
                    ev.set()
            elif code == 18:  # ConnectToPeer
                user = r.text()
                ptype = r.text()
                ip_val = r.u32()
                port = r.u32()
                token = r.u32()
                if r.bad or not user or not ptype:
                    continue
                self._spawn_peer_connect(user, ptype, sl_addr_str(ip_val), port, token)
            elif code == 41:  # Relogged elsewhere
                self.lost = True
                break
        if not self.closed:
            self.lost = True

    def _spawn_peer_connect(self, user: str, ptype: str, ip: str, port: int, token: int):
        is_file = (ptype == "F")
        if not is_file and ptype != "P":
            return
        if not is_file and not self._peer_slots.acquire(blocking=False):
            return

        def worker():
            try:
                if self.stopped() or not port or ip == "0.0.0.0":
                    return
                try:
                    ps = socket.create_connection((ip, port), timeout=8.0)
                    ps.settimeout(None)
                except OSError:
                    return
                try:
                    pierce = sl_frame(sl_put_u8(0) + sl_put_u32(token))
                    ps.sendall(pierce)
                    if is_file:
                        self._handle_file_conn(ps, user)
                    else:
                        self._peer_loop(ps, user, search_only=True)
                except OSError:
                    pass
                finally:
                    try:
                        ps.close()
                    except OSError:
                        pass
            finally:
                if not is_file:
                    self._peer_slots.release()

        threading.Thread(target=worker, daemon=True).start()

    def _pending_for(self, user: str):
        with self._lock:
            return self._pending.get(user)

    def _finish_pending(self, user: str, state: int, reason: str = ""):
        with self._lock:
            p = self._pending.get(user)
            if p and p.state < 2:
                p.state = state
                p.reason = reason

    def _peer_loop(self, sock: socket.socket, user: str, search_only: bool):
        limit = time.monotonic() + 12.0

        def stop_fn():
            if self.stopped():
                return True
            p = self._pending_for(user)
            if p:
                if p.state >= 2:
                    return True
                if not p.transferring and time.monotonic() > p.deadline:
                    return True
                return False
            return search_only and time.monotonic() > limit

        while not stop_fn():
            body = sl_read_frame(sock, stop_fn)
            if not body:
                return
            r = SLReader(body)
            code = r.u32()
            if code == 9:  # FileSearchResponse
                self._parse_search_response(body[4:])
                if not self._pending_for(user):
                    return
            elif code == 40:  # TransferRequest
                direction = r.u32()
                token = r.u32()
                filename = r.text()
                size = r.u64() if direction == 1 else 0
                if not r.bad:
                    self._handle_transfer_request(sock, user, direction, token, filename, size)
            elif code == 44:  # PlaceInQueueResponse
                r.text()
                place = r.u32()
                if not r.bad and self.progress_cb:
                    self.progress_cb("queued", 0.0, f"Queued at {user} (#{place})", 0, 0)
            elif code == 46:  # UploadFailed
                self._finish_pending(user, 3, "Peer failed to upload the file.")
            elif code == 50:  # UploadDenied
                r.text()
                reason = r.text()
                self._finish_pending(user, 3, f"Peer denied upload: {reason}" if reason else "Peer denied upload.")

    def _handle_transfer_request(self, sock, user, direction, token, filename, size):
        with self._lock:
            p = self._pending.get(user)
            match = bool(p and direction == 1 and p.state == 0 and p.filename == filename)
            if match:
                p.token = token
                p.size = size
                p.state = 1
                p.deadline = time.monotonic() + 60.0
        ans = sl_put_u32(token) + sl_put_u8(1 if match else 0)
        if not match:
            ans += sl_put_str("Cancelled")
        try:
            sock.sendall(sl_msg(41, ans))
        except OSError:
            pass

    def _parse_search_response(self, packed: bytes):
        try:
            decomp = zlib.decompressobj()
            data = decomp.decompress(packed, 8 * 1024 * 1024)
        except zlib.error:
            return
        r = SLReader(data)
        name = r.text()
        token = r.u32()
        count = r.u32()
        if r.bad or not name or count > 5000:
            return
        with self._lock:
            wanted = self._searching and token == self._search_token
        if not wanted:
            return

        files = []
        for _ in range(count):
            r.u8()
            raw = r.raw_bytes()
            fsize = r.u64()
            r.text()  # ext field (unreliable)
            nattr = r.u32()
            if r.bad or nattr > 32:
                return
            res = SLResult()
            for _ in range(nattr):
                atype = r.u32()
                aval = r.u32()
                if atype == 0:
                    res.bitrate = aval
                elif atype == 1:
                    res.duration = float(aval)
                elif atype == 4:
                    res.sample_rate = aval
                elif atype == 5:
                    res.bit_depth = aval
            if r.bad:
                return
            path = sl_decode_text(raw)
            slashed = path.replace("\\", "/")
            base = slashed.rsplit("/", 1)[-1]
            ext = base.rsplit(".", 1)[-1].lower() if "." in base else ""
            if ext not in ("flac", "wav"):
                continue
            res.username = name
            res.path = path
            res.raw_path = raw
            res.ext = ext
            res.file_size = fsize
            res.title = base.rsplit(".", 1)[0] if "." in base else base
            files.append(res)

        slot_free = bool(r.u8())
        speed = r.u32()
        qlen = r.u32()
        tail_ok = not r.bad
        for f in files:
            f.slot_free = tail_ok and slot_free
            f.speed = speed
            f.queue_len = qlen
        if files:
            with self._lock:
                if self._searching:
                    self._results.extend(files)

    def search(self, query: str, wait_sec: float = SEARCH_SECONDS, enough: int = 12):
        token = random.getrandbits(31)
        with self._lock:
            self._results.clear()
            self._search_token = token
            self._searching = True
        self._send_server(sl_msg(26, sl_put_u32(token) + sl_put_str(query)))
        started = time.monotonic()
        while not self.stopped():
            time.sleep(0.25)
            elapsed = time.monotonic() - started
            with self._lock:
                have = len(self._results)
            if elapsed >= wait_sec:
                break
            if elapsed >= 6.0 and have >= enough:
                break
        with self._lock:
            self._searching = False
            return list(self._results)

    def _address_of(self, user: str):
        ev = threading.Event()
        with self._lock:
            self._addresses.pop(user, None)
            self._waiters[user] = ev
        self._send_server(sl_msg(3, sl_put_str(user)))
        ev.wait(timeout=10.0)
        with self._lock:
            self._waiters.pop(user, None)
            return self._addresses.get(user)

    def _handle_file_conn(self, sock: socket.socket, user: str):
        def stop_fn():
            p = self._pending_for(user)
            return self.stopped() or not p or p.state >= 2

        raw_tok = sl_read_exact(sock, 4, stop_fn)
        if len(raw_tok) != 4:
            return
        token = struct.unpack("<I", raw_tok)[0]
        with self._lock:
            p = self._pending.get(user)
            mine = bool(p and p.state == 1 and p.token == token)
            if mine:
                p.transferring = True
        if not mine:
            return

        try:
            sock.sendall(sl_put_u64(0))
        except OSError:
            self._finish_pending(user, 3, "Transfer connection dropped.")
            return

        expected = p.size
        if expected == 0 or expected > MAX_FILE_BYTES:
            self._finish_pending(user, 3, "Invalid file size.")
            return

        part_path = p.dest + ".part"
        received = 0
        last_byte = time.monotonic()
        last_report = 0.0
        failure = ""
        try:
            with open(part_path, "wb") as fh:
                while received < expected:
                    if self.stopped():
                        failure = "Cancelled."
                        break
                    r, _, _ = select.select([sock], [], [], 0.5)
                    if not r:
                        if time.monotonic() - last_byte > STALL_SECONDS:
                            failure = "Transfer stalled (timeout)."
                            break
                        continue
                    want = min(65536, expected - received)
                    chunk = sock.recv(want)
                    if not chunk:
                        failure = "Peer closed the transfer early."
                        break
                    fh.write(chunk)
                    received += len(chunk)
                    last_byte = time.monotonic()
                    now = time.monotonic()
                    if self.progress_cb and (received >= expected or now - last_report >= 0.25):
                        last_report = now
                        self.progress_cb(
                            "downloading",
                            received / float(expected),
                            f"Downloading from {user} ({received / 1048576:.1f}/{expected / 1048576:.1f} MB)",
                            received,
                            expected,
                        )
        except OSError:
            failure = "Disk write error."

        if not failure:
            if p.dest.lower().endswith(".flac"):
                off = find_flac_offset(part_path)
                if off < 0:
                    failure = "Downloaded file is not a valid FLAC."
                elif off > 0 and not strip_file_head(part_path, off):
                    failure = "Failed to strip ID3 header from FLAC."
            elif p.dest.lower().endswith(".wav"):
                if not is_valid_wav(part_path):
                    failure = "Downloaded file is not a valid WAV."

        if not failure:
            try:
                os.replace(part_path, p.dest)
            except OSError:
                failure = "Could not save final file."

        if failure:
            try:
                os.remove(part_path)
            except OSError:
                pass
            self._finish_pending(user, 3, failure)
        else:
            self._finish_pending(user, 2, "")

    def download(self, cand: SLResult, dest_path: str) -> str:
        if self.lost:
            return "Your Soulseek account logged in on another device/app."
        p = PendingTransfer(
            cand.username, cand.path, cand.raw_path, dest_path, cand.file_size,
            time.monotonic() + (WAIT_SLOT_FREE if cand.slot_free else WAIT_QUEUED),
        )
        with self._lock:
            self._pending[cand.username] = p

        failure = ""
        addr = self._address_of(cand.username)
        if not addr or addr[0] == "0.0.0.0" or not addr[1]:
            failure = f"{cand.username} is offline."
        else:
            ip, port = addr
            try:
                ps = socket.create_connection((ip, port), timeout=10.0)
                ps.settimeout(None)
                try:
                    init = sl_frame(sl_put_u8(1) + sl_put_str(self.me) + sl_put_str("P") + sl_put_u32(0))
                    qmsg = sl_msg(43, sl_put_bytes(cand.raw_path))
                    ps.sendall(init + qmsg)
                    if self.progress_cb:
                        self.progress_cb("queued", 0.0, f"Requesting from {cand.username}...", 0, cand.file_size)
                    self._peer_loop(ps, cand.username, search_only=False)
                finally:
                    try:
                        ps.close()
                    except OSError:
                        pass
            except OSError:
                failure = f"Could not reach {cand.username} (firewalled)."

        with self._lock:
            state = p.state
            reason = p.reason
            self._pending.pop(cand.username, None)

        if state == 2:
            return ""
        try:
            os.remove(dest_path + ".part")
        except OSError:
            pass
        if failure:
            return failure
        if reason:
            return reason
        if self.stopped():
            return "Cancelled."
        return "Peer did not open the transfer in time."


def disk_space_stats() -> dict:
    d = get_lossless_dir()
    used_bytes = 0
    try:
        for fn in os.listdir(d):
            p = os.path.join(d, fn)
            if os.path.isfile(p):
                used_bytes += os.path.getsize(p)
    except OSError:
        pass
    try:
        du = shutil.disk_usage(d)
        free_gb = round(du.free / (1024.0 ** 3), 1)
        total_gb = round(du.total / (1024.0 ** 3), 1)
    except OSError:
        free_gb, total_gb = 0.0, 0.0
    return {
        "diskUsedMb": round(used_bytes / 1048576.0, 1),
        "diskFreeGb": free_gb,
        "diskTotalGb": total_gb,
    }


def lossless_disk_mb() -> float:
    return disk_space_stats()["diskUsedMb"]


# ---- Animated Artwork Resolver (Apple Music editorialVideo + iTunes + Deezer HD fallback) ----

SAFARI_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Safari/605.1.15"
)


class AppleMotionResolver:
    def __init__(self):
        self._lock = threading.Lock()
        self._token = ""
        self._token_exp = 0.0
        self._cache = {}
        self._load_disk_cache()

    def _cache_path(self):
        return os.path.join(get_config_dir(), "motion_cache.json")

    def _token_path(self):
        return os.path.join(get_config_dir(), "apple_token.json")

    def _load_disk_cache(self):
        try:
            if os.path.isfile(self._token_path()):
                with open(self._token_path(), "r", encoding="utf-8") as f:
                    td = json.load(f)
                self._token = td.get("token") or ""
                self._token_exp = float(td.get("exp") or 0.0)
        except Exception:
            pass
        try:
            if os.path.isfile(self._cache_path()):
                with open(self._cache_path(), "r", encoding="utf-8") as f:
                    raw = json.load(f)
                now = time.time()
                for k, v in raw.items():
                    if isinstance(v, dict) and now - float(v.get("at") or 0) < 7 * 86400:
                        self._cache[k] = v
        except Exception:
            pass

    def _save_cache(self):
        try:
            with open(self._cache_path(), "w", encoding="utf-8") as f:
                json.dump(self._cache, f)
        except Exception:
            pass

    def _get_token(self, force_refresh: bool = False) -> str:
        with self._lock:
            if not force_refresh and self._token and (self._token_exp - time.time()) > 3600:
                return self._token
        try:
            req = urllib.request.Request("https://music.apple.com/us/browse", headers={"User-Agent": SAFARI_UA})
            html = urllib.request.urlopen(req, timeout=8).read().decode("utf-8", "ignore")
            m = re.search(r'/assets/index[^"\'<>\s]+\.js', html)
            if not m:
                return ""
            js_url = urllib.parse.urljoin("https://music.apple.com", m.group(0))
            js = urllib.request.urlopen(
                urllib.request.Request(js_url, headers={"User-Agent": SAFARI_UA}), timeout=10
            ).read().decode("utf-8", "ignore")
            for t in re.findall(r"eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", js):
                p = t.split(".")[1]
                p += "=" * (-len(p) % 4)
                try:
                    claims = json.loads(base64.urlsafe_b64decode(p))
                    if claims.get("iss") == "AMPWebPlay":
                        exp = float(claims.get("exp") or (time.time() + 86400 * 30))
                        with self._lock:
                            self._token = t
                            self._token_exp = exp
                        with open(self._token_path(), "w", encoding="utf-8") as f:
                            json.dump({"token": t, "exp": exp}, f)
                        return t
                except Exception:
                    continue
        except Exception:
            return ""
        return ""

    @staticmethod
    def _pick_mp4_from_m3u8(m3u8_url: str, max_width: int = 2160) -> str:
        if not m3u8_url:
            return ""
        try:
            master = urllib.request.urlopen(
                urllib.request.Request(m3u8_url, headers={"User-Agent": SAFARI_UA}), timeout=7
            ).read().decode("utf-8", "ignore")
            lines = [ln.strip() for ln in master.splitlines() if ln.strip()]

            def pick(limit_w: int):
                best_rel, best_area, best_avc = "", 0, False
                for i in range(len(lines) - 1):
                    if not lines[i].startswith("#EXT-X-STREAM-INF:") or lines[i + 1].startswith("#"):
                        continue
                    res_m = re.search(r"RESOLUTION=(\d+)x(\d+)", lines[i])
                    if not res_m:
                        continue
                    w, h = int(res_m.group(1)), int(res_m.group(2))
                    if w > limit_w:
                        continue
                    is_avc = ("avc1" in lines[i].lower())
                    area = w * h
                    if (not best_rel) or (is_avc and not best_avc) or (is_avc == best_avc and area > best_area):
                        best_rel, best_area, best_avc = lines[i + 1], area, is_avc
                return best_rel

            best_rel = pick(max_width) or pick(4096)
            if not best_rel:
                return ""
            sub_url = urllib.parse.urljoin(m3u8_url, best_rel)
            media = urllib.request.urlopen(
                urllib.request.Request(sub_url, headers={"User-Agent": SAFARI_UA}), timeout=7
            ).read().decode("utf-8", "ignore")
            uris = re.findall(r'URI="([^"]+)"', media) + [
                ln.strip() for ln in media.splitlines() if ln.strip() and not ln.startswith("#")
            ]
            uniq = list(dict.fromkeys(uris))
            if uniq:
                return urllib.parse.urljoin(sub_url, uniq[0])
        except Exception:
            return ""
        return ""

    @staticmethod
    def _plain(s: str) -> str:
        s = _fold_diacritics(s or "")
        s = re.sub(r"\([^)]*\)|\[[^\]]*\]|\s+-\s+.*$", " ", s)
        s = re.sub(r"['’`]", "", s)
        return " ".join(re.findall(r"[a-z0-9]+", s))

    @staticmethod
    def _decorate_webm(res: dict, prewarm_hud: bool = False) -> dict:
        out = dict(res)
        sq = out.get("squareMp4") or ""
        tl = out.get("tallMp4") or sq
        if WEBM_CACHE.available():
            if sq:
                out["squareWebm"] = f"http://127.0.0.1:{DEFAULT_PORT}/artwork/video?url={urllib.parse.quote(sq, safe='')}&size=1080"
                out["hudStripUrl"] = f"http://127.0.0.1:{DEFAULT_PORT}/artwork/hud-frames?url={urllib.parse.quote(sq, safe='')}"
                if prewarm_hud:
                    WEBM_CACHE.prewarm_async(sq, 1080)
                    WEBM_CACHE.prewarm_hud_async(sq)
            else:
                out["squareWebm"] = ""
                out["hudStripUrl"] = ""
            if tl:
                # Blurred backdrop only needs 360px (encodes in ~0.4s and looks identical after blur(58px)!)
                out["tallWebm"] = f"http://127.0.0.1:{DEFAULT_PORT}/artwork/video?url={urllib.parse.quote(tl, safe='')}&size=360"
                if prewarm_hud:
                    WEBM_CACHE.prewarm_async(tl, 360)
            else:
                out["tallWebm"] = ""
        else:
            out["squareWebm"] = ""
            out["tallWebm"] = ""
            out["hudStripUrl"] = ""
        return out

    def resolve(self, artist: str, album: str, title: str, prefetch: bool = False) -> dict:
        key = f"{self._plain(artist)}||{self._plain(album or title)}"
        with self._lock:
            hit = self._cache.get(key)
        if hit:
            return self._decorate_webm(hit, prewarm_hud=prefetch)

        res = {"squareMp4": "", "tallMp4": "", "hdCover": "", "source": "", "at": time.time()}
        tok = self._get_token()
        if tok and (artist or album or title):
            lead_artist = (artist or "").split(",")[0].strip()
            wanted_a = self._plain(lead_artist)
            wanted_alb = self._plain(album or title)
            wanted_title = self._plain(title)
            queries = [f"{lead_artist} {re.sub(r'[(\\[][^)\\]]*[)\\]]', '', album or '').strip()}".strip()]
            if title and wanted_title != wanted_alb:
                queries.append(f"{lead_artist} {title}".strip())

            def alb_matches(en: str) -> bool:
                if not en:
                    return False
                for target in (wanted_alb, wanted_title):
                    if not target:
                        continue
                    if en == target:
                        return True
                    if len(target) >= 3 and len(en) >= 3 and (target in en or en in target):
                        return True
                return False

            for storefront in ("us", "mx"):
                for q in queries:
                    if not q:
                        continue
                    try:
                        qs = urllib.parse.urlencode({"term": q, "types": "albums", "limit": "10", "extend": "editorialVideo"})
                        u = f"https://amp-api.music.apple.com/v1/catalog/{storefront}/search?{qs}"
                        req = urllib.request.Request(
                            u, headers={"Authorization": "Bearer " + tok, "Origin": "https://music.apple.com", "User-Agent": SAFARI_UA}
                        )
                        data = json.loads(urllib.request.urlopen(req, timeout=7).read().decode("utf-8"))
                        albs = data.get("results", {}).get("albums", {}).get("data", [])
                        chosen = None
                        for entry in albs:
                            attr = entry.get("attributes") or {}
                            ea = self._plain(attr.get("artistName") or "")
                            en = self._plain(attr.get("name") or "")
                            if wanted_a and ea and (wanted_a not in ea and ea not in wanted_a):
                                continue
                            if not res["hdCover"] and attr.get("artwork", {}).get("url") and alb_matches(en):
                                res["hdCover"] = attr["artwork"]["url"].replace("{w}", "1400").replace("{h}", "1400")
                            ev = attr.get("editorialVideo") or {}
                            if ev and alb_matches(en):
                                chosen = attr
                                if en == wanted_alb:
                                    break
                        if chosen:
                            ev = chosen.get("editorialVideo") or {}
                            sq_m3u8 = (
                                ev.get("motionSquareVideo1x1")
                                or ev.get("motionDetailSquare")
                                or ev.get("motionSquareVideo")
                                or {}
                            ).get("video") or ""
                            tl_m3u8 = (
                                ev.get("motionTallVideo3x4")
                                or ev.get("motionDetailTall")
                                or ev.get("motionDetailTall1x1")
                                or {}
                            ).get("video") or ""
                            if sq_m3u8:
                                res["squareMp4"] = self._pick_mp4_from_m3u8(sq_m3u8, 2160)
                            if tl_m3u8:
                                res["tallMp4"] = self._pick_mp4_from_m3u8(tl_m3u8, 2160)
                            if not res["tallMp4"]:
                                res["tallMp4"] = res["squareMp4"]
                            if not res["squareMp4"]:
                                res["squareMp4"] = res["tallMp4"]
                            if chosen.get("artwork", {}).get("url"):
                                res["hdCover"] = chosen["artwork"]["url"].replace("{w}", "1400").replace("{h}", "1400")
                            if res["squareMp4"] or res["tallMp4"]:
                                res["source"] = "Apple Music"
                                break
                    except Exception:
                        continue
                if res["squareMp4"] or res["tallMp4"]:
                    break

        # Fallback HD Cover via Deezer public API if Apple Music missed
        if not res["hdCover"] and (artist or title):
            try:
                qs = urllib.parse.urlencode({"q": f"{artist} {title}".strip(), "limit": "3"})
                d = json.loads(urllib.request.urlopen(
                    urllib.request.Request(f"https://api.deezer.com/search?{qs}", headers={"User-Agent": SAFARI_UA}), timeout=5
                ).read().decode("utf-8"))
                cov = (d.get("data") or [{}])[0].get("album", {}).get("cover_xl") or ""
                if cov:
                    res["hdCover"] = cov
            except Exception:
                pass

        with self._lock:
            self._cache[key] = res
            if len(self._cache) > 500:
                oldest = sorted(self._cache.items(), key=lambda kv: kv[1].get("at", 0))[:100]
                for ok_k, _ in oldest:
                    self._cache.pop(ok_k, None)
        self._save_cache()
        return self._decorate_webm(res, prewarm_hud=prefetch)


class MotionWebmCache:
    """Transcodes H.264 Apple Music / Spotify Canvas MP4 loops to VP8 WebM so Spotify's open-source CEF decodes them natively."""

    ALLOWED_HOSTS = (".apple.com", ".mzstatic.com", ".scdn.co", ".spotifycdn.com", ".deezer.com")

    def __init__(self):
        self._ffmpeg = self._find_ffmpeg()
        self._dir = os.path.join(get_config_dir(), "motion_webm")
        self._hud_dir = os.path.join(get_config_dir(), "motion_hud")
        os.makedirs(self._dir, exist_ok=True)
        os.makedirs(self._hud_dir, exist_ok=True)
        self._locks = {}
        self._meta_lock = threading.Lock()

    @staticmethod
    def _find_ffmpeg() -> str:
        p = shutil.which("ffmpeg")
        if p:
            return p
        candidates = [
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
            r"C:\ffmpeg\bin\ffmpeg.exe",
            r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
        ]
        for c in candidates:
            if c and os.path.isfile(c):
                return c
        return ""

    def available(self) -> bool:
        if not self._ffmpeg:
            self._ffmpeg = self._find_ffmpeg()
        return bool(self._ffmpeg)

    def _is_allowed_url(self, url: str) -> bool:
        try:
            u = urllib.parse.urlparse(url)
            if u.scheme != "https":
                return False
            host = (u.hostname or "").lower()
            return any(host.endswith(suf) for suf in self.ALLOWED_HOSTS)
        except Exception:
            return False

    def _key_lock(self, key: str) -> threading.Lock:
        with self._meta_lock:
            lk = self._locks.get(key)
            if lk is None:
                lk = threading.Lock()
                self._locks[key] = lk
            return lk

    def _prune_cache(self, max_bytes: int = 800 * 1024 * 1024):
        try:
            entries = []
            total = 0
            for fn in os.listdir(self._dir):
                if not fn.endswith(".webm"):
                    continue
                fp = os.path.join(self._dir, fn)
                st = os.stat(fp)
                entries.append((st.st_mtime, st.st_size, fp))
                total += st.st_size
            if total <= max_bytes:
                return
            entries.sort()
            for _, sz, fp in entries:
                if total <= max_bytes * 0.8:
                    break
                try:
                    os.remove(fp)
                    total -= sz
                except OSError:
                    pass
        except Exception:
            pass

    def _webm_key_and_path(self, url: str, size: int):
        size = max(240, min(1440, int(size or 1080)))
        key = hashlib.sha1(f"hq2|{size}|{url}".encode("utf-8")).hexdigest()[:24]
        return size, key, os.path.join(self._dir, f"{key}.webm")

    def get_cached_webm(self, url: str, size: int = 1080) -> str:
        if not self.available() or not self._is_allowed_url(url):
            return ""
        _, _, out_path = self._webm_key_and_path(url, size)
        if os.path.isfile(out_path) and os.path.getsize(out_path) > 4096:
            try:
                os.utime(out_path, None)
            except OSError:
                pass
            return out_path
        return ""

    def _build_vp8_cmd(self, url: str, size: int, dest: str) -> list:
        # -cpu-used 16 -slices 4 encodes 1080x1080 VP8 in ~3.1s total and emits first frames in ~0.15s!
        br = "1200k" if size <= 480 else "3000k"
        mr = "1600k" if size <= 480 else "3800k"
        return [
            self._ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-user_agent", SAFARI_UA,
            "-i", url,
            "-an", "-sn",
            "-vf", f"scale='min({size},iw)':-2:flags=fast_bilinear",
            "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "16", "-slices", "4",
            "-b:v", br, "-maxrate", mr, "-bufsize", "2400k",
            "-g", "30", "-threads", "8",
            "-f", "webm", "-cluster_size_limit", "131072", "-cluster_time_limit", "500",
            dest,
        ]

    def ensure_webm(self, url: str, size: int = 1080) -> str:
        if not self.available() or not self._is_allowed_url(url):
            return ""
        size, key, out_path = self._webm_key_and_path(url, size)
        cached = self.get_cached_webm(url, size)
        if cached:
            return cached

        lk = self._key_lock(key)
        with lk:
            cached = self.get_cached_webm(url, size)
            if cached:
                return cached
            tmp_path = os.path.join(self._dir, f"{key}.{os.getpid()}.tmp.webm")
            cmd = self._build_vp8_cmd(url, size, tmp_path)
            try:
                creationflags = 0x08000000 if os.name == "nt" else 0
                res = subprocess.run(cmd, capture_output=True, timeout=60, creationflags=creationflags)
                if res.returncode == 0 and os.path.isfile(tmp_path) and os.path.getsize(tmp_path) > 4096:
                    os.replace(tmp_path, out_path)
                    self._prune_cache()
                    return out_path
            except Exception:
                pass
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except OSError:
                pass
            return ""

    def stream_and_cache_webm(self, url: str, size: int, chunk_cb) -> bool:
        """Streams live FFmpeg VP8 WebM chunks directly to Chromium <video> (~0.5s first frame!) while caching to disk."""
        if not self.available() or not self._is_allowed_url(url):
            return False
        size, key, out_path = self._webm_key_and_path(url, size)
        lk = self._key_lock(key)
        if not lk.acquire(blocking=False):
            # Another request is already transcoding this exact URL; let caller wait and serve disk file
            return False
        tmp_path = os.path.join(self._dir, f"{key}.{os.getpid()}.stream.webm")
        proc = None
        total = 0
        ok_disk = False
        try:
            if os.path.isfile(out_path) and os.path.getsize(out_path) > 4096:
                return False
            cmd = self._build_vp8_cmd(url, size, "pipe:1")
            creationflags = 0x08000000 if os.name == "nt" else 0
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=creationflags)
            client_alive = True
            with open(tmp_path, "wb") as f:
                while True:
                    chunk = proc.stdout.read(32768)
                    if not chunk:
                        break
                    f.write(chunk)
                    total += len(chunk)
                    if client_alive:
                        try:
                            chunk_cb(chunk)
                        except OSError:
                            client_alive = False
            proc.wait(timeout=15)
            if proc.returncode == 0 and total > 4096:
                os.replace(tmp_path, out_path)
                self._prune_cache()
                ok_disk = True
            return True
        except Exception:
            if proc and proc.poll() is None:
                try:
                    proc.kill()
                except Exception:
                    pass
            return total > 0
        finally:
            if not ok_disk:
                try:
                    if os.path.exists(tmp_path):
                        os.remove(tmp_path)
                except OSError:
                    pass
            lk.release()

    def prewarm_hud_async(self, url: str):
        if not self.available() or not self._is_allowed_url(url):
            return
        threading.Thread(target=self.ensure_hud_strip, args=(url,), daemon=True).start()

    def ensure_hud_strip(self, url: str) -> str:
        """Extracts a 64x64 12fps 120-frame vertical PNG filmstrip for native Win32 GDI+ Mini-HUD."""
        if not self.available() or not self._is_allowed_url(url):
            return ""
        key = hashlib.sha1(f"hud64|{url}".encode("utf-8")).hexdigest()[:24]
        out_path = os.path.join(self._hud_dir, f"{key}.png")
        if os.path.isfile(out_path) and os.path.getsize(out_path) > 4096:
            return out_path

        lk = self._key_lock("hud_" + key)
        with lk:
            if os.path.isfile(out_path) and os.path.getsize(out_path) > 4096:
                return out_path
            tmp_path = os.path.join(self._hud_dir, f"{key}.{os.getpid()}.tmp.png")
            cmd = [
                self._ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                "-user_agent", SAFARI_UA,
                "-stream_loop", "-1", "-t", "10",
                "-i", url,
                "-an", "-sn",
                "-vf", "fps=12,scale=64:64:force_original_aspect_ratio=increase:flags=lanczos,crop=64:64,tile=1x120",
                "-frames:v", "1",
                tmp_path,
            ]
            try:
                creationflags = 0x08000000 if os.name == "nt" else 0
                res = subprocess.run(cmd, capture_output=True, timeout=35, creationflags=creationflags)
                if res.returncode == 0 and os.path.isfile(tmp_path) and os.path.getsize(tmp_path) > 4096:
                    os.replace(tmp_path, out_path)
                    return out_path
            except Exception:
                pass
            try:
                if os.path.exists(tmp_path):
                    os.remove(tmp_path)
            except OSError:
                pass
            return ""

    def prewarm_async(self, url: str, size: int = 1080):
        if not self.available() or not self._is_allowed_url(url):
            return
        threading.Thread(target=self.ensure_webm, args=(url, size), daemon=True).start()


WEBM_CACHE = MotionWebmCache()
MOTION_RESOLVER = AppleMotionResolver()


# ---- Reliable Lyrics Romanization & Translation (Offline Hangul/Kana/Cyrillic/Greek + Google Safari UA) ----

_HANGUL_LEAD = ["g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p", "h"]
_HANGUL_VOWEL = ["a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we", "wi", "yu", "eu", "ui", "i"]
_HANGUL_TAIL = ["", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "p", "l", "l", "p", "l", "m", "p", "p", "t", "t", "ng", "t", "t", "k", "t", "p", "t"]

_CYR_MAP = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo", "ж": "zh", "з": "z", "и": "i", "й": "y",
    "к": "k", "л": "l", "м": "m", "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u", "ф": "f",
    "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch", "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}
_GRK_MAP = {
    "α": "a", "β": "v", "γ": "g", "δ": "d", "ε": "e", "ζ": "z", "η": "i", "θ": "th", "ι": "i", "κ": "k", "λ": "l",
    "μ": "m", "ν": "n", "ξ": "x", "ο": "o", "π": "p", "ρ": "r", "σ": "s", "ς": "s", "τ": "t", "υ": "y", "φ": "f",
    "χ": "ch", "ψ": "ps", "ω": "o", "ά": "a", "έ": "e", "ή": "i", "ί": "i", "ό": "o", "ύ": "y", "ώ": "o",
}
_KANA_MAP = {
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o", "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so", "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no", "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo", "や": "ya", "ゆ": "yu", "よ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro", "わ": "wa", "を": "o", "ん": "n",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go", "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do", "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po", "っ": "",
    "ア": "a", "イ": "i", "ウ": "u", "エ": "e", "オ": "o", "カ": "ka", "キ": "ki", "ク": "ku", "ケ": "ke", "コ": "ko",
    "サ": "sa", "シ": "shi", "ス": "su", "セ": "se", "ソ": "so", "タ": "ta", "チ": "chi", "ツ": "tsu", "テ": "te", "ト": "to",
    "ナ": "na", "ニ": "ni", "ヌ": "nu", "ネ": "ne", "ノ": "no", "ハ": "ha", "ヒ": "hi", "フ": "fu", "ヘ": "he", "ホ": "ho",
    "マ": "ma", "ミ": "mi", "ム": "mu", "メ": "me", "モ": "mo", "ヤ": "ya", "ユ": "yu", "ヨ": "yo",
    "ラ": "ra", "リ": "ri", "ル": "ru", "レ": "re", "ロ": "ro", "ワ": "wa", "ヲ": "o", "ン": "n",
    "ガ": "ga", "ギ": "gi", "グ": "gu", "ゲ": "ge", "ゴ": "go", "ザ": "za", "ジ": "ji", "ズ": "zu", "ゼ": "ze", "ゾ": "zo",
    "ダ": "da", "デ": "de", "ド": "do", "バ": "ba", "ビ": "bi", "ブ": "bu", "ベ": "be", "ボ": "bo",
    "パ": "pa", "ピ": "pi", "プ": "pu", "ペ": "pe", "ポ": "po", "ー": "-",
}


def has_non_latin(text: str) -> bool:
    for ch in text or "":
        if ord(ch) > 0x024F and ch.isalpha():
            return True
    return False


def offline_romanize(text: str) -> str:
    if not text or not has_non_latin(text):
        return ""
    out = []
    for ch in text:
        code = ord(ch)
        if 0xAC00 <= code <= 0xD7A3:
            s = code - 0xAC00
            l = s // 588
            v = (s % 588) // 28
            t = s % 28
            out.append(_HANGUL_LEAD[l] + _HANGUL_VOWEL[v] + _HANGUL_TAIL[t])
        elif ch.lower() in _CYR_MAP:
            out.append(_CYR_MAP[ch.lower()])
        elif ch.lower() in _GRK_MAP:
            out.append(_GRK_MAP[ch.lower()])
        elif ch in _KANA_MAP:
            out.append(_KANA_MAP[ch])
        else:
            out.append(ch)
    res = "".join(out)
    return res if res != text else ""


def google_batch_lyrics(lines: list, want_rom: bool, want_tr: bool, target_lang: str = "en"):
    n = len(lines)
    rom_out = [""] * n
    tr_out = [""] * n
    # Fill fast offline romanization first (for Korean/Cyrillic/Greek/pure-Kana)
    has_cjk_or_other = False
    for i, ln in enumerate(lines):
        if want_rom and has_non_latin(ln):
            rom_out[i] = offline_romanize(ln)
            if any((0x4E00 <= ord(c) <= 0x9FFF) or (0x0600 <= ord(c) <= 0x0E7F) for c in ln):
                has_cjk_or_other = True

    if not want_tr and not has_cjk_or_other:
        return rom_out, tr_out

    # Process in clean batches of 16 lines with Safari User-Agent and a preserved delimiter ('§')
    for start in range(0, n, 16):
        chunk = lines[start:start + 16]
        joined = "\n§\n".join(ln.replace("\n", " ").replace("§", " ") for ln in chunk)
        if not joined.strip():
            continue
        try:
            params = [
                ("client", "gtx"),
                ("sl", "auto"),
                ("tl", target_lang or "en"),
                ("dt", "t"),
                ("dt", "rm"),
                ("q", joined),
            ]
            u = "https://translate.googleapis.com/translate_a/single?" + urllib.parse.urlencode(params)
            raw = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": SAFARI_UA}), timeout=8).read().decode("utf-8", "ignore")
            data = json.loads(raw)
            blocks = data[0] if isinstance(data, list) and data else []
            tr_full = "".join(b[0] for b in blocks if isinstance(b, list) and len(b) > 0 and isinstance(b[0], str))
            rm_full = ""
            for b in blocks:
                if isinstance(b, list) and len(b) >= 4 and isinstance(b[3], str) and b[3].strip():
                    rm_full += b[3]
            if want_tr and tr_full:
                tr_lines = [p.strip() for p in tr_full.split("§")]
                for j, val in enumerate(tr_lines[:len(chunk)]):
                    if val and val.lower() != chunk[j].strip().lower():
                        tr_out[start + j] = val
            if want_rom and rm_full:
                rm_lines = [p.strip() for p in rm_full.split("§")]
                for j, val in enumerate(rm_lines[:len(chunk)]):
                    if val and has_non_latin(chunk[j]):
                        rom_out[start + j] = val
        except Exception:
            continue
    return rom_out, tr_out


# ---- #43 RGB / Ambilight Bridge (WLED, OpenRGB, Philips Hue) ----

def rgb_to_hue_xy(r: int, g: int, b: int):
    rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
    rf = ((rf + 0.055) / 1.055) ** 2.4 if rf > 0.04045 else rf / 12.92
    gf = ((gf + 0.055) / 1.055) ** 2.4 if gf > 0.04045 else gf / 12.92
    bf = ((bf + 0.055) / 1.055) ** 2.4 if bf > 0.04045 else bf / 12.92
    X = rf * 0.664511 + gf * 0.154324 + bf * 0.162028
    Y = rf * 0.283881 + gf * 0.668433 + bf * 0.047685
    Z = rf * 0.000088 + gf * 0.072310 + bf * 0.986039
    s = X + Y + Z
    if s < 1e-6:
        return [0.3127, 0.3290]
    return [round(X / s, 4), round(Y / s, 4)]


class RgbBridge:
    def __init__(self):
        self._lock = threading.Lock()
        self.cfg = {
            "enabled": False,
            "mode": "cover",  # cover | beat
            "wledIp": "",
            "openRgbHost": "",
            "openRgbPort": 6742,
            "hueIp": "",
            "hueKey": "",
        }
        self._last_sent = 0.0

    def configure(self, patch: dict):
        with self._lock:
            for k in ("enabled", "mode", "wledIp", "openRgbHost", "openRgbPort", "hueIp", "hueKey"):
                if k in patch:
                    self.cfg[k] = patch[k]
            return dict(self.cfg)

    def snapshot(self):
        with self._lock:
            return dict(self.cfg)

    def push_color(self, r: int, g: int, b: int, bass: float = 1.0):
        with self._lock:
            c = dict(self.cfg)
        if not c.get("enabled"):
            return
        now = time.monotonic()
        if now - self._last_sent < 0.12:
            return
        self._last_sent = now
        scale = max(0.25, min(1.0, 0.35 + 0.65 * float(bass))) if c.get("mode") == "beat" else 1.0
        rr = max(0, min(255, int(r * scale)))
        gg = max(0, min(255, int(g * scale)))
        bb = max(0, min(255, int(b * scale)))
        threading.Thread(target=self._dispatch, args=(c, rr, gg, bb), daemon=True).start()

    def _dispatch(self, c: dict, r: int, g: int, b: int):
        wled = str(c.get("wledIp") or "").strip()
        if wled:
            try:
                conn = http.client.HTTPConnection(wled, 80, timeout=1.2)
                body = json.dumps({"on": True, "bri": 210, "seg": [{"col": [[r, g, b]]}]}).encode("utf-8")
                conn.request("POST", "/json/state", body, {"Content-Type": "application/json"})
                conn.getresponse().read()
                conn.close()
            except Exception:
                pass
        hue_ip = str(c.get("hueIp") or "").strip()
        hue_key = str(c.get("hueKey") or "").strip()
        if hue_ip and hue_key:
            try:
                conn = http.client.HTTPConnection(hue_ip, 80, timeout=1.2)
                xy = rgb_to_hue_xy(r, g, b)
                body = json.dumps({"on": True, "xy": xy, "bri": 200, "transitiontime": 2}).encode("utf-8")
                conn.request("PUT", f"/api/{hue_key}/groups/0/action", body, {"Content-Type": "application/json"})
                conn.getresponse().read()
                conn.close()
            except Exception:
                pass
        orgb = str(c.get("openRgbHost") or "").strip()
        if orgb:
            try:
                port = int(c.get("openRgbPort") or 6742)
                with socket.create_connection((orgb, port), timeout=1.0) as s:
                    # OpenRGB SDK: SetClientName (id=50) + UpdateSingleLED/UpdateLEDs broadcast on device 0
                    name = b"TaurusSuite\x00"
                    s.sendall(b"ORGB" + struct.pack("<III", 0, 50, len(name)) + name)
                    # Packet 1050 (UpdateLEDs) for device 0 with 64 LEDs packed as RGBX
                    led_count = 64
                    data = struct.pack("<IH", 4 + 2 + led_count * 4, led_count) + bytes([r, g, b, 0]) * led_count
                    s.sendall(b"ORGB" + struct.pack("<III", 0, 1050, len(data)) + data)
            except Exception:
                pass


RGB_BRIDGE = RgbBridge()


# ---- Download Manager (+ #16 Batch Playlist Queue) & Loopback HTTP API ----

class DownloadManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread = None
        self._queue_thread = None
        self._queue_paused = False
        self._queue_items = []
        self._queue_total = 0
        self._queue_done = 0
        self._queue_failed = 0
        self._queue_max_gb = 0.0  # 0 = use actual free disk space (leaving 1 GB headroom)
        self.job = {
            "state": "idle",  # idle | searching | queued | downloading | done | error | cancelled
            "track": "",
            "file": "",
            "progress": 0.0,
            "detail": "",
            "error": "",
            "bytesDone": 0,
            "bytesTotal": 0,
        }

    def snapshot(self):
        user, _ = load_credentials()
        ds = disk_space_stats()
        with self._lock:
            return {
                "configured": bool(user),
                "username": user or "",
                "job": dict(self.job),
                "queue": {
                    "paused": self._queue_paused,
                    "remaining": len(self._queue_items),
                    "total": self._queue_total,
                    "completed": self._queue_done,
                    "failed": self._queue_failed,
                    "maxGb": self._queue_max_gb,
                    "diskUsedMb": ds["diskUsedMb"],
                    "diskFreeGb": ds["diskFreeGb"],
                    "diskTotalGb": ds["diskTotalGb"],
                    "next": [f"{x.get('artist','')} - {x.get('title','')}" for x in self._queue_items[:5]],
                },
                "rgb": RGB_BRIDGE.snapshot(),
            }

    def _set_job(self, **kw):
        with self._lock:
            self.job.update(kw)

    def cancel(self):
        self._cancel.set()
        with self._lock:
            if self.job["state"] in ("searching", "queued", "downloading"):
                self.job["state"] = "cancelled"
                self.job["detail"] = "Cancelled by user"

    def pause_queue(self):
        with self._lock:
            self._queue_paused = True

    def resume_queue(self):
        with self._lock:
            self._queue_paused = False

    def clear_queue(self):
        with self._lock:
            self._queue_items.clear()
            self._queue_total = 0
            self._queue_done = 0
            self._queue_failed = 0
            self._queue_paused = False
        self.cancel()

    def enqueue_tracks(self, tracks: list, max_gb: float = 0.0):
        user, pw = load_credentials()
        if not user or not pw:
            return False, "Configure your Soulseek account first."
        added = 0
        with self._lock:
            self._queue_max_gb = max(0.0, float(max_gb))
            self._queue_paused = False
            for tr in tracks[:250]:
                t = str(tr.get("title") or "").strip()
                a = str(tr.get("artist") or "").strip()
                d = float(tr.get("durationSec") or 0.0)
                if not t:
                    continue
                fn = safe_filename(a, t, "flac")
                if os.path.isfile(os.path.join(get_lossless_dir(), fn)):
                    continue
                self._queue_items.append({"title": t, "artist": a, "durationSec": d})
                added += 1
            self._queue_total += added
            need_start = (self._queue_thread is None or not self._queue_thread.is_alive())
        if need_start and added > 0:
            self._queue_thread = threading.Thread(target=self._run_queue_worker, daemon=True)
            self._queue_thread.start()
        return True, f"{added} tracks added to Soulseek queue"

    def _download_one_with_session(self, sess: SoulseekSession, title: str, artist: str,
                                   duration_sec: float, hint_sec: float, auto_attach: bool) -> bool:
        track_label = f"{artist} - {title}" if artist else title
        self._set_job(
            state="searching", track=track_label, file="", progress=0.0,
            detail="Searching on Soulseek...", error="", bytesDone=0, bytesTotal=0,
        )
        q1 = build_search_query(artist, title, include_artist=True)
        self._set_job(state="searching", detail=f"Searching FLAC: {q1}")
        offered = sess.search(q1, SEARCH_SECONDS, 12)
        cands = rank_candidates(offered, title, artist, duration_sec)
        if not cands and artist and not self._cancel.is_set():
            q2 = build_search_query(artist, title, include_artist=False)
            if q2 and q2 != q1:
                self._set_job(state="searching", detail=f"Broadening search: {q2}")
                offered2 = sess.search(q2, SEARCH_EXTRA_SECONDS, 8)
                cands = rank_candidates(offered2, title, artist, duration_sec)

        if self._cancel.is_set():
            self._set_job(state="cancelled", detail="Cancelled")
            return False
        if not cands:
            self._set_job(state="error", error="No matching FLAC found on Soulseek.", detail="")
            return False

        last_err = ""
        for idx, cand in enumerate(cands):
            if self._cancel.is_set():
                self._set_job(state="cancelled", detail="Cancelled")
                return False
            fname = safe_filename(artist, title, cand.ext)
            dest = os.path.join(get_lossless_dir(), fname)
            rate_lbl = f"{cand.bit_depth}b/{cand.sample_rate // 1000}kHz" if cand.sample_rate else cand.ext.upper()
            self._set_job(
                state="queued", progress=0.0,
                detail=f"Peer {idx + 1}/{len(cands)}: {cand.username} ({rate_lbl})",
                bytesDone=0, bytesTotal=cand.file_size,
            )
            err = sess.download(cand, dest)
            if not err:
                self._set_job(
                    state="done", file=fname, progress=1.0,
                    detail=f"FLAC ready ({rate_lbl})", error="",
                    bytesDone=cand.file_size, bytesTotal=cand.file_size,
                )
                if auto_attach:
                    notify_engine_attach(fname, hint_sec)
                return True
            last_err = err
            if sess.lost:
                break

        if not self._cancel.is_set():
            self._set_job(state="error", error=last_err or "No peer completed the transfer.", detail="")
        return False

    def _run_queue_worker(self):
        user, pw = load_credentials()
        if not user or not pw:
            return
        self._cancel = threading.Event()
        sess = SoulseekSession(
            progress_cb=lambda st, frac, det, done, tot: self._set_job(
                state=st, progress=round(frac, 4), detail=det, bytesDone=done, bytesTotal=tot
            ),
            cancel_ev=self._cancel,
        )
        try:
            err = sess.login(user, pw)
            if err:
                self._set_job(state="error", error=err, detail="")
                return
            while True:
                with self._lock:
                    if not self._queue_items:
                        break
                    paused = self._queue_paused
                    max_gb = self._queue_max_gb
                if paused:
                    time.sleep(0.5)
                    continue
                ds = disk_space_stats()
                if ds["diskFreeGb"] < 1.0 or (max_gb > 0 and ds["diskUsedMb"] >= max_gb * 1024.0):
                    self._set_job(state="error", error=f"Low disk space ({ds['diskFreeGb']} GB free). Queue paused.")
                    with self._lock:
                        self._queue_paused = True
                    continue
                with self._lock:
                    if not self._queue_items:
                        break
                    item = self._queue_items.pop(0)
                self._cancel.clear()
                ok = self._download_one_with_session(
                    sess, item["title"], item["artist"], item["durationSec"], -1.0, False
                )
                with self._lock:
                    if ok:
                        self._queue_done += 1
                    else:
                        self._queue_failed += 1
                if sess.lost:
                    break
        finally:
            sess.close()

    def start_download(self, title: str, artist: str, duration_sec: float, hint_sec: float, auto_attach: bool):
        user, pw = load_credentials()
        if not user or not pw:
            self._set_job(state="error", error="Configure your free Soulseek account first.", detail="")
            return False, "No Soulseek account configured."

        self.cancel()
        prev = self._thread
        if prev and prev.is_alive():
            prev.join(timeout=1.0)

        self._cancel = threading.Event()
        track_label = f"{artist} - {title}" if artist else title
        self._set_job(
            state="searching", track=track_label, file="", progress=0.0,
            detail="Connecting to Soulseek...", error="", bytesDone=0, bytesTotal=0,
        )

        def run():
            sess = SoulseekSession(
                progress_cb=lambda st, frac, det, done, tot: self._set_job(
                    state=st, progress=round(frac, 4), detail=det, bytesDone=done, bytesTotal=tot
                ),
                cancel_ev=self._cancel,
            )
            try:
                err = sess.login(user, pw)
                if err:
                    self._set_job(state="error", error=err, detail="")
                    return
                self._download_one_with_session(sess, title, artist, duration_sec, hint_sec, auto_attach)
            finally:
                sess.close()

        self._thread = threading.Thread(target=run, daemon=True)
        self._thread.start()
        return True, ""


def notify_engine_attach(filename: str, hint_sec: float):
    try:
        conn = http.client.HTTPConnection("127.0.0.1", CONTROL_PORT, timeout=3.0)
        body = json.dumps({"file": filename, "hintSec": hint_sec}).encode("utf-8")
        conn.request("POST", "/api/lossless/attach", body, {"Content-Type": "application/json"})
        conn.getresponse().read()
        conn.close()
    except Exception:
        pass


MANAGER = DownloadManager()


class SlskHttpHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format, *args):
        return  # Keep helper silent

    def _send_json(self, status: int, obj: dict):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self) -> dict:
        cl = int(self.headers.get("Content-Length") or "0")
        if cl <= 0 or cl > 131072:
            return {}
        raw = self.rfile.read(cl)
        try:
            return json.loads(raw.decode("utf-8"))
        except Exception:
            return {}

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def _serve_video_file(self, path: str, head_only: bool = False):
        if not path or not os.path.isfile(path):
            self._send_json(404, {"error": "video_unavailable"})
            return
        total = os.path.getsize(path)
        start, end = 0, total - 1
        status = 200
        rng = self.headers.get("Range") or ""
        m = re.match(r"bytes=(\d*)-(\d*)", rng.strip())
        if m:
            if m.group(1):
                start = int(m.group(1))
            if m.group(2):
                end = min(total - 1, int(m.group(2)))
            elif not m.group(1):
                start = 0
            if start >= total or start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            status = 206
        length = (end - start) + 1
        self.send_response(status)
        self.send_header("Content-Type", "video/webm")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        if head_only:
            return
        try:
            with open(path, "rb") as f:
                f.seek(start)
                rem = length
                while rem > 0:
                    chunk = f.read(min(65536, rem))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    rem -= len(chunk)
        except OSError:
            pass

    def do_HEAD(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/artwork/video":
            qs = urllib.parse.parse_qs(parsed.query)
            url = (qs.get("url") or [""])[0]
            size = int((qs.get("size") or ["1080"])[0] or "1080")
            self._serve_video_file(WEBM_CACHE.ensure_webm(url, size), head_only=True)
        else:
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path in ("/slsk/status", "/"):
            self._send_json(200, MANAGER.snapshot())
        elif parsed.path == "/artwork/motion":
            qs = urllib.parse.parse_qs(parsed.query)
            artist = (qs.get("artist") or [""])[0]
            album = (qs.get("album") or [""])[0]
            title = (qs.get("title") or [""])[0]
            prefetch = (qs.get("prefetch") or ["0"])[0] in ("1", "true", "yes")
            self._send_json(200, MOTION_RESOLVER.resolve(artist, album, title, prefetch=prefetch))
        elif parsed.path == "/artwork/video":
            qs = urllib.parse.parse_qs(parsed.query)
            url = (qs.get("url") or [""])[0]
            size = int((qs.get("size") or ["1080"])[0] or "1080")
            cached = WEBM_CACHE.get_cached_webm(url, size)
            if cached:
                self._serve_video_file(cached, head_only=False)
                return
            # Live progressive chunked streaming on first uncached load (~0.5s first frame!)
            sent_headers = [False]

            def send_chunk(chunk: bytes):
                if not sent_headers[0]:
                    sent_headers[0] = True
                    self.send_response(200)
                    self.send_header("Content-Type", "video/webm")
                    self.send_header("Transfer-Encoding", "chunked")
                    self.send_header("Access-Control-Allow-Origin", "*")
                    self.send_header("Access-Control-Allow-Private-Network", "true")
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                self.wfile.write(f"{len(chunk):x}\r\n".encode("ascii") + chunk + b"\r\n")
                self.wfile.flush()

            streamed = WEBM_CACHE.stream_and_cache_webm(url, size, send_chunk)
            if sent_headers[0]:
                try:
                    self.wfile.write(b"0\r\n\r\n")
                    self.wfile.flush()
                except OSError:
                    self.close_connection = True
                return
            # Fallback if another thread was already transcoding -> wait & serve cached file
            self._serve_video_file(WEBM_CACHE.ensure_webm(url, size), head_only=False)
        elif parsed.path == "/artwork/hud-frames":
            qs = urllib.parse.parse_qs(parsed.query)
            url = (qs.get("url") or [""])[0]
            p = WEBM_CACHE.ensure_hud_strip(url)
            if not p or not os.path.isfile(p):
                self._send_json(404, {"error": "hud_strip_unavailable"})
                return
            try:
                with open(p, "rb") as f:
                    raw = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "image/png")
                self.send_header("Content-Length", str(len(raw)))
                self.send_header("Access-Control-Allow-Origin", "*")
                self.send_header("Cache-Control", "public, max-age=604800")
                self.end_headers()
                self.wfile.write(raw)
            except OSError:
                self._send_json(500, {"error": "read_failed"})
        else:
            self._send_json(404, {"error": "not_found"})

    def do_POST(self):
        data = self._read_json()
        if self.path == "/slsk/account":
            user = str(data.get("username") or "").strip()
            pw = str(data.get("password") or "")
            if not user or not pw:
                self._send_json(400, {"ok": False, "error": "Username and password required."})
                return
            if not data.get("skipVerify"):
                sess = SoulseekSession()
                try:
                    err = sess.login(user, pw)
                finally:
                    sess.close()
                if err:
                    self._send_json(401, {"ok": False, "error": err})
                    return
            try:
                save_credentials(user, pw)
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"DPAPI error: {e}"})
                return
            snap = MANAGER.snapshot()
            snap["ok"] = True
            self._send_json(200, snap)
        elif self.path == "/slsk/logout":
            MANAGER.cancel()
            clear_credentials()
            snap = MANAGER.snapshot()
            snap["ok"] = True
            self._send_json(200, snap)
        elif self.path == "/slsk/download":
            title = str(data.get("title") or "").strip()
            artist = str(data.get("artist") or "").strip()
            dur = float(data.get("durationSec") or 0.0)
            hint = float(data.get("hintSec") if data.get("hintSec") is not None else -1.0)
            auto_attach = bool(data.get("autoAttach", True))
            if not title:
                self._send_json(400, {"ok": False, "error": "Track title is required."})
                return
            ok, err = MANAGER.start_download(title, artist, dur, hint, auto_attach)
            snap = MANAGER.snapshot()
            snap["ok"] = ok
            if err:
                snap["error"] = err
            self._send_json(200 if ok else 400, snap)
        elif self.path == "/slsk/cancel":
            MANAGER.cancel()
            snap = MANAGER.snapshot()
            snap["ok"] = True
            self._send_json(200, snap)
        elif self.path == "/slsk/queue":
            tracks = data.get("tracks") or []
            max_gb = float(data.get("maxGb") or 0.0)
            ok, msg = MANAGER.enqueue_tracks(tracks, max_gb)
            snap = MANAGER.snapshot()
            snap["ok"] = ok
            snap["message"] = msg
            self._send_json(200 if ok else 400, snap)
        elif self.path == "/slsk/queue/pause":
            MANAGER.pause_queue()
            self._send_json(200, MANAGER.snapshot())
        elif self.path == "/slsk/queue/resume":
            MANAGER.resume_queue()
            self._send_json(200, MANAGER.snapshot())
        elif self.path == "/slsk/queue/clear":
            MANAGER.clear_queue()
            self._send_json(200, MANAGER.snapshot())
        elif self.path == "/lyrics/process":
            lines = [str(x) for x in (data.get("lines") or [])][:300]
            want_rom = bool(data.get("romanize", True))
            want_tr = bool(data.get("translate", False))
            lang = str(data.get("targetLang") or "en")
            rom, tr = google_batch_lyrics(lines, want_rom, want_tr, lang)
            self._send_json(200, {"ok": True, "romanized": rom, "translated": tr})
        elif self.path == "/rgb/config":
            cfg = RGB_BRIDGE.configure(data)
            self._send_json(200, {"ok": True, "rgb": cfg})
        elif self.path == "/rgb/color":
            RGB_BRIDGE.push_color(
                int(data.get("r") or 0),
                int(data.get("g") or 0),
                int(data.get("b") or 0),
                float(data.get("bass") or 1.0),
            )
            self._send_json(200, {"ok": True})
        else:
            self._send_json(404, {"error": "not_found"})


def watch_parent_pid(parent_pid: int, server: ThreadingHTTPServer):
    if parent_pid <= 0:
        return
    SYNCHRONIZE = 0x00100000
    h = _kernel32.OpenProcess(SYNCHRONIZE, False, parent_pid)
    if not h:
        os._exit(0)
    try:
        while True:
            res = _kernel32.WaitForSingleObject(h, 1000)
            if res == 0:  # WAIT_OBJECT_0 -> parent exited
                MANAGER.cancel()
                try:
                    server.shutdown()
                except Exception:
                    pass
                os._exit(0)
    finally:
        _kernel32.CloseHandle(h)


def run_self_test():
    # 1. DPAPI roundtrip
    secret = b"taurus-dpapi-test-!@#123"
    ct = dpapi_protect(secret)
    assert ct != secret and dpapi_unprotect(ct) == secret, "DPAPI roundtrip failed"

    # 2. TrackMatcher scoring & variant filtering
    r_good = SLResult()
    r_good.username, r_good.ext, r_good.file_size = "peerA", "flac", 32_000_000
    r_good.path = r"Music\Daft Punk\Discovery\01 One More Time.flac"
    r_good.title = "01 One More Time"
    r_good.duration, r_good.sample_rate, r_good.bit_depth = 320.0, 44100, 16
    r_good.slot_free, r_good.speed, r_good.queue_len = True, 2_000_000, 0

    r_live = SLResult()
    r_live.username, r_live.ext, r_live.file_size = "peerB", "flac", 35_000_000
    r_live.path = r"Music\Daft Punk\Alive 2007\01 One More Time (Live).flac"
    r_live.title = "01 One More Time (Live)"
    r_live.duration, r_live.sample_rate, r_live.bit_depth = 321.0, 44100, 16
    r_live.slot_free = True

    cands = rank_candidates([r_live, r_good], "One More Time - 2001 Remaster", "Daft Punk", 320.0)
    assert len(cands) == 1 and cands[0].username == "peerA", f"Unexpected ranking: {cands}"

    # 3. IP decoding + ID3v2 strip check
    assert sl_addr_str(0x7F000001) == "127.0.0.1"
    tmp_flac = os.path.join(get_lossless_dir(), "_test_id3.flac")
    try:
        # 10-byte ID3v2 header with syncsafe size = 4 + 4 dummy bytes + "fLaC" + payload
        with open(tmp_flac, "wb") as f:
            f.write(b"ID3\x03\x00\x00\x00\x00\x00\x04ABCDfLaC123456")
        assert find_flac_offset(tmp_flac) == 14
        assert strip_file_head(tmp_flac, 14)
        assert find_flac_offset(tmp_flac) == 0
        with open(tmp_flac, "rb") as f:
            assert f.read() == b"fLaC123456"
    finally:
        if os.path.exists(tmp_flac):
            os.remove(tmp_flac)

    # 4. RGB XY conversion + real disk space + Hangul/Kana/Cyrillic offline romanization
    xy = rgb_to_hue_xy(30, 215, 96)
    assert 0.1 < xy[0] < 0.4 and 0.4 < xy[1] < 0.8, f"Invalid Hue XY: {xy}"
    ds = disk_space_stats()
    assert ds["diskTotalGb"] > 0 and ds["diskFreeGb"] >= 0, f"Invalid disk stats: {ds}"
    assert offline_romanize("안녕하세요") == "annyeonghaseyo", f"Hangul fail: {offline_romanize('안녕하세요')}"
    assert offline_romanize("ありがとう") == "arigatou", f"Kana fail: {offline_romanize('ありがとう')}"
    assert offline_romanize("Привет") == "privet", f"Cyrillic fail: {offline_romanize('Привет')}"

    print("ALL SOULSEEK + MOTION + ROMANIZE + RGB HELPER UNIT TESTS PASSED")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--parent-pid", type=int, default=0)
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        run_self_test()
        return

    server = None
    for _ in range(25):
        try:
            ThreadingHTTPServer.allow_reuse_address = True
            server = ThreadingHTTPServer(("127.0.0.1", args.port), SlskHttpHandler)
            break
        except OSError:
            time.sleep(0.2)
    if server is None:
        sys.exit(1)

    if args.parent_pid > 0:
        threading.Thread(target=watch_parent_pid, args=(args.parent_pid, server), daemon=True).start()

    try:
        server.serve_forever(poll_interval=0.5)
    except KeyboardInterrupt:
        pass
    finally:
        MANAGER.cancel()
        server.server_close()


if __name__ == "__main__":
    main()
