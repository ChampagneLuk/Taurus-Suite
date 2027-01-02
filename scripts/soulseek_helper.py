"""
Taurus Suite v4.1 - Local Helper Daemon (Pure Python stdlib + optional local FFmpeg / cloudflared / demucs)
- Native Soulseek wire protocol client + Anti-Fake-FLAC spectral cutoff rejection
- Cross-platform secret encryption (Windows DPAPI / macOS Keychain / Linux 0600)
- Apple Music Motion Artwork + VP8 WebM progressive transcoder + Win32 HUD filmstrip
- FLAC/ID3 Tagger & ALAC/Opus/MP3 Converter, Offline FX Renderer, Demucs Stems
- DJ BPM/Key/Camelot Analyzer, PC Sleep, Word Define, Track Dossier
- Multi-Platform Scrobbler (Last.fm / ListenBrainz / Libre.fm + offline retry queue)
- GitHub Auto-Updater, Cloudflare Quick Tunnel, Universal Playlist Importer
- Custom Local Artwork Overrides, HRIR .wav/.sofa Importer, 1-Click Auto-Repair
- Loopback-only HTTP API on 127.0.0.1:49733 with strict Origin allowlist & TCP_NODELAY
"""

import array
import base64
import ctypes
import gc
import hashlib
import heapq
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import math
import os
import platform
import random
import re
import shutil
import socket
import struct
import subprocess
import sys
import threading
import time
import unicodedata
import urllib.parse
import weakref

# Under pythonw.exe on Windows, sys.stdout/sys.stderr can be None; redirect to devnull to prevent crashes.
if sys.stdout is None:
    sys.stdout = open(os.devnull, "w", encoding="utf-8")
if sys.stderr is None:
    sys.stderr = open(os.devnull, "w", encoding="utf-8")

if os.name == "nt":
    from ctypes import wintypes

TAURUS_VERSION = "4.2.0"
SLSK_HOST = "server.slsknet.org"
SLSK_PORT = 2242
CONTROL_PORT = 49731
DEFAULT_PORT = 49733
ACTIVE_PORT = DEFAULT_PORT

MAX_CANDIDATES = 6
SEARCH_SECONDS = 14.0
SEARCH_EXTRA_SECONDS = 10.0
WAIT_SLOT_FREE = 60.0
WAIT_QUEUED = 90.0
STALL_SECONDS = 30.0
MAX_FILE_BYTES = 500 * 1000 * 1000

# Run helper subprocesses without console windows and below normal priority so WASAPI audio is never starved.
_SUBPROC_FLAGS = (0x08000000 | 0x00004000) if os.name == "nt" else 0

_ACTIVE_PROCS_LOCK = threading.Lock()
_ACTIVE_PROCS = set()
_WHICH_LOCK = threading.Lock()
_WHICH_CACHE = {}  # name -> (path, expires_monotonic)


def _which_cached(name: str, ttl: float = 60.0) -> str:
    now = time.monotonic()
    with _WHICH_LOCK:
        hit = _WHICH_CACHE.get(name)
        if hit and now < hit[1]:
            return hit[0]
    found = shutil.which(name) or ""
    with _WHICH_LOCK:
        _WHICH_CACHE[name] = (found, now + ttl)
    return found


def _track_proc(p):
    with _ACTIVE_PROCS_LOCK:
        _ACTIVE_PROCS.add(p)


def _untrack_proc(p):
    with _ACTIVE_PROCS_LOCK:
        _ACTIVE_PROCS.discard(p)


def _run_tracked_proc(cmd: list, timeout: float = 45.0, capture_output: bool = True):
    """Runs a subprocess tracked in _ACTIVE_PROCS with guaranteed kill+reap on timeout or shutdown."""
    stdout_dst = subprocess.PIPE if capture_output else subprocess.DEVNULL
    stderr_dst = subprocess.PIPE if capture_output else subprocess.DEVNULL
    proc = subprocess.Popen(cmd, stdout=stdout_dst, stderr=stderr_dst, creationflags=_SUBPROC_FLAGS)
    _track_proc(proc)
    try:
        out, err = proc.communicate(timeout=timeout)
        return subprocess.CompletedProcess(cmd, proc.returncode, out or b"", err or b"")
    except Exception:
        try:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=3)
        except Exception:
            pass
        raise
    finally:
        _untrack_proc(proc)


def _safe_urlopen(url_or_req, allowed_suffixes=None, exact_hosts=None, timeout: float = 8.0, headers: dict = None):
    """Opens an HTTPS URL while validating both the initial host and every HTTP redirect target against an allowlist."""
    import urllib.request

    def _host_ok(raw_url: str) -> bool:
        try:
            u = urllib.parse.urlparse(raw_url)
            if u.scheme != "https":
                return False
            h = (u.hostname or "").lower()
            if not h:
                return False
            if exact_hosts and h in exact_hosts:
                return True
            if allowed_suffixes and any(h == suf.lstrip(".") or h.endswith(suf) for suf in allowed_suffixes):
                return True
            return (allowed_suffixes is None and exact_hosts is None)
        except Exception:
            return False

    init_url = url_or_req.full_url if isinstance(url_or_req, urllib.request.Request) else str(url_or_req)
    if not _host_ok(init_url):
        raise ValueError(f"Blocked disallowed URL host: {init_url}")

    class _StrictRedirectHandler(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, hdrs, newurl):
            abs_url = urllib.parse.urljoin(req.full_url, newurl)
            if not _host_ok(abs_url):
                raise ValueError(f"Blocked redirect to disallowed host: {abs_url}")
            return super().redirect_request(req, fp, code, msg, hdrs, abs_url)

    req_obj = url_or_req if isinstance(url_or_req, urllib.request.Request) else urllib.request.Request(
        init_url, headers=headers or {"User-Agent": SAFARI_UA}
    )
    opener = urllib.request.build_opener(_StrictRedirectHandler())
    return opener.open(req_obj, timeout=timeout)


def _trim_working_set():
    """Returns idle heap pages to the OS after large transient work (Windows)."""
    gc.collect()
    if os.name == "nt":
        try:
            _kernel32.SetProcessWorkingSetSize(
                ctypes.c_void_p(-1), ctypes.c_size_t(-1), ctypes.c_size_t(-1)
            )
        except Exception:
            pass


def kill_all_subprocesses():
    with _ACTIVE_PROCS_LOCK:
        procs = list(_ACTIVE_PROCS)
        _ACTIVE_PROCS.clear()
    for p in procs:
        try:
            if p.poll() is None:
                p.kill()
                p.wait(timeout=2)
        except Exception:
            pass


def get_config_dir() -> str:
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    else:
        base = os.environ.get("XDG_CONFIG_HOME") or os.path.expanduser("~/.config")
    path = os.path.join(base, "TaurusReverb")
    os.makedirs(path, exist_ok=True)
    return path


def get_lossless_dir() -> str:
    path = os.path.join(get_config_dir(), "lossless")
    os.makedirs(path, exist_ok=True)
    return path


def get_exports_dir() -> str:
    path = os.path.join(get_config_dir(), "exports")
    os.makedirs(path, exist_ok=True)
    return path


def get_ir_dir() -> str:
    path = os.path.join(get_config_dir(), "ir")
    os.makedirs(path, exist_ok=True)
    return path


def get_creds_path() -> str:
    return os.path.join(get_config_dir(), "soulseek.json")


# ---- Cross-Platform Secret Storage (Windows DPAPI / macOS Keychain / Linux 0600) ----

if os.name == "nt":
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
    _kernel32.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    _kernel32.OpenProcess.restype = wintypes.HANDLE
    _kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    _kernel32.WaitForSingleObject.restype = wintypes.DWORD
    _kernel32.CloseHandle.argtypes = [wintypes.HANDLE]
    _kernel32.CloseHandle.restype = wintypes.BOOL
    _kernel32.SetProcessWorkingSetSize.argtypes = [ctypes.c_void_p, ctypes.c_size_t, ctypes.c_size_t]
    _kernel32.SetProcessWorkingSetSize.restype = wintypes.BOOL
    CRYPTPROTECT_UI_FORBIDDEN = 0x1


def dpapi_protect(plaintext: bytes) -> bytes:
    if not plaintext:
        return b""
    if os.name == "nt":
        buf = ctypes.create_string_buffer(plaintext, len(plaintext))
        in_blob = DATA_BLOB(len(plaintext), ctypes.cast(buf, ctypes.POINTER(ctypes.c_char)))
        out_blob = DATA_BLOB()
        if not _crypt32.CryptProtectData(
            ctypes.byref(in_blob), "TaurusSecret", None, None, None,
            CRYPTPROTECT_UI_FORBIDDEN, ctypes.byref(out_blob)
        ):
            raise OSError("CryptProtectData failed")
        try:
            return ctypes.string_at(out_blob.pbData, out_blob.cbData)
        finally:
            _kernel32.LocalFree(out_blob.pbData)
    # Non-Windows fallback: obfuscated envelope stored inside 0600 user-only file
    return b"PLX1" + base64.b64encode(plaintext)


def dpapi_unprotect(ciphertext: bytes) -> bytes:
    if not ciphertext:
        return b""
    if os.name == "nt":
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
    if ciphertext.startswith(b"PLX1"):
        return base64.b64decode(ciphertext[4:])
    return ciphertext


def protect_secret_str(text: str) -> str:
    if not text:
        return ""
    return base64.b64encode(dpapi_protect(text.encode("utf-8"))).decode("ascii")


def unprotect_secret_str(b64: str) -> str:
    if not b64:
        return ""
    try:
        return dpapi_unprotect(base64.b64decode(b64)).decode("utf-8")
    except Exception:
        return ""


def _write_json_atomic(path: str, payload: dict, private: bool = False):
    tmp = f"{path}.{os.getpid()}.tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(payload, f, indent=2, ensure_ascii=False)
    if private and os.name != "nt":
        try:
            os.chmod(tmp, 0o600)
        except OSError:
            pass
    os.replace(tmp, path)


_CREDS_LOCK = threading.Lock()
_CREDS_CACHE = None  # None | (username, configured)


def load_credentials():
    global _CREDS_CACHE
    path = get_creds_path()
    if not os.path.isfile(path):
        with _CREDS_LOCK:
            _CREDS_CACHE = ("", False)
        return None, None
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
        user = (data.get("username") or "").strip()
        if not user:
            with _CREDS_LOCK:
                _CREDS_CACHE = ("", False)
            return None, None
        pw = ""
        if sys.platform == "darwin" and data.get("keychain"):
            res = subprocess.run(
                ["security", "find-generic-password", "-a", user, "-s", "TaurusSuiteSoulseek", "-w"],
                capture_output=True, text=True, timeout=5,
            )
            if res.returncode == 0:
                pw = res.stdout.strip()
        else:
            pw = unprotect_secret_str(data.get("dpapi_b64") or "")
        if not pw:
            with _CREDS_LOCK:
                _CREDS_CACHE = ("", False)
            return None, None
        with _CREDS_LOCK:
            _CREDS_CACHE = (user, True)
        return user, pw
    except Exception:
        with _CREDS_LOCK:
            _CREDS_CACHE = ("", False)
        return None, None


def cached_credential_summary():
    with _CREDS_LOCK:
        if _CREDS_CACHE is not None:
            return _CREDS_CACHE
    u, p = load_credentials()
    return (u or "", bool(u and p))


def save_credentials(username: str, password: str):
    global _CREDS_CACHE
    user = username.strip()
    if sys.platform == "darwin":
        res = subprocess.run(
            ["security", "add-generic-password", "-U", "-a", user, "-s", "TaurusSuiteSoulseek", "-w", password],
            capture_output=True, text=True, timeout=5,
        )
        if res.returncode == 0:
            _write_json_atomic(get_creds_path(), {"username": user, "keychain": True}, private=True)
            with _CREDS_LOCK:
                _CREDS_CACHE = (user, True)
            return
    payload = {
        "username": user,
        "dpapi_b64": protect_secret_str(password),
    }
    _write_json_atomic(get_creds_path(), payload, private=True)
    with _CREDS_LOCK:
        _CREDS_CACHE = (user, True)


def clear_credentials():
    global _CREDS_CACHE
    path = get_creds_path()
    if os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass
    with _CREDS_LOCK:
        _CREDS_CACHE = ("", False)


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
        # Strip apostrophes instead of dropping contractions like "Don't" or "I'm"
        w = w.replace("'", "").replace("\u2019", "")
        trimmed = "".join(ch for ch in w if ch.isalnum())
        if trimmed:
            words.append(trimmed)
    return " ".join(words)


_WIN_RESERVED_NAMES = {
    "CON", "PRN", "AUX", "NUL",
    "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9",
    "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
}


def safe_filename(artist: str, title: str, ext: str = "flac") -> str:
    raw = f"{artist} - {title}" if artist else title
    cleaned = "".join(ch for ch in raw if ord(ch) >= 32)
    cleaned = re.sub(r'[\\/:*?"<>|]+', "-", cleaned).strip(" .")
    if not cleaned:
        cleaned = "Track"
    # Windows reserves base names even with dotted suffixes (e.g. CON.foo.flac)
    if cleaned.split(".", 1)[0].upper() in _WIN_RESERVED_NAMES:
        cleaned = "_" + cleaned
    if len(cleaned) > 150:
        cleaned = cleaned[:150].rstrip(" .")
    clean_ext = re.sub(r"[^a-zA-Z0-9]", "", ext or "flac").lower() or "flac"
    return f"{cleaned}.{clean_ext}"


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
    prev_to = sock.gettimeout()
    try:
        sock.settimeout(0.25)
    except OSError:
        return b""
    try:
        while len(chunks) < n:
            if stop_fn():
                return b""
            try:
                part = sock.recv(n - len(chunks))
                if not part:
                    return b""
                chunks.extend(part)
            except socket.timeout:
                continue
            except (OSError, ValueError):
                return b""
        return bytes(chunks)
    finally:
        try:
            sock.settimeout(prev_to)
        except OSError:
            pass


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
        self.done_ev = threading.Event()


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
            self.sock.settimeout(15.0)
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
        # Reserve semaphore slots for bursty search peers only; never throttle active pending downloads.
        take_slot = (not is_file) and (self._pending_for(user) is None)
        if take_slot and not self._peer_slots.acquire(blocking=False):
            return

        def worker():
            try:
                if self.stopped() or not port or ip == "0.0.0.0":
                    return
                try:
                    ps = socket.create_connection((ip, port), timeout=8.0)
                    ps.settimeout(15.0)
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
                if take_slot:
                    self._peer_slots.release()

        threading.Thread(target=worker, daemon=True).start()

    def _pending_for(self, user: str):
        with self._lock:
            return self._pending.get(user)

    def _finish_pending(self, user: str, state: int, reason: str = ""):
        ev = None
        with self._lock:
            p = self._pending.get(user)
            if p and p.state < 2:
                p.state = state
                p.reason = reason
                ev = p.done_ev
        if ev is not None:
            ev.set()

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
            valid_size = (0 < size <= MAX_FILE_BYTES)
            match = bool(p and direction == 1 and p.state == 0 and p.filename == filename and valid_size)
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
        import zlib
        try:
            decomp = zlib.decompressobj()
            data = decomp.decompress(packed, 8 * 1024 * 1024)
            if not decomp.eof:
                return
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
                if self._searching and len(self._results) < 5000:
                    rem = 5000 - len(self._results)
                    self._results.extend(files[:rem])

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
            mine = bool(p and p.state == 1 and not p.transferring and p.token == token)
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
            sock.settimeout(0.5)
            with open(part_path, "wb") as fh:
                while received < expected:
                    if self.stopped():
                        failure = "Cancelled."
                        break
                    want = min(65536, expected - received)
                    try:
                        chunk = sock.recv(want)
                    except socket.timeout:
                        if time.monotonic() - last_byte > STALL_SECONDS:
                            failure = "Transfer stalled (timeout)."
                            break
                        continue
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
                ps.settimeout(15.0)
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

        # If the peer closed its P control socket while the separate F file socket is still streaming, wait for F to finish.
        while not self.stopped():
            with self._lock:
                still_xfer = (p.transferring and p.state < 2)
            if not still_xfer:
                break
            p.done_ev.wait(timeout=0.5)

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


_DISK_CACHE_LOCK = threading.Lock()
_DISK_CACHE_AT = 0.0
_DISK_CACHE_VAL = None


def disk_space_stats(force: bool = False) -> dict:
    global _DISK_CACHE_AT, _DISK_CACHE_VAL
    now = time.monotonic()
    with _DISK_CACHE_LOCK:
        if not force and _DISK_CACHE_VAL is not None and (now - _DISK_CACHE_AT) < 2.0:
            return dict(_DISK_CACHE_VAL)
    d = get_lossless_dir()
    used_bytes = 0
    try:
        with os.scandir(d) as it:
            for entry in it:
                try:
                    if entry.is_file(follow_symlinks=False):
                        used_bytes += entry.stat(follow_symlinks=False).st_size
                except OSError:
                    pass
    except OSError:
        pass
    try:
        du = shutil.disk_usage(d)
        free_gb = round(du.free / (1024.0 ** 3), 1)
        total_gb = round(du.total / (1024.0 ** 3), 1)
    except OSError:
        free_gb, total_gb = 0.0, 0.0
    res = {
        "diskUsedMb": round(used_bytes / 1048576.0, 1),
        "diskFreeGb": free_gb,
        "diskTotalGb": total_gb,
    }
    with _DISK_CACHE_LOCK:
        _DISK_CACHE_AT = now
        _DISK_CACHE_VAL = res
    return dict(res)


def lossless_disk_mb() -> float:
    return disk_space_stats()["diskUsedMb"]


# ---- Animated Artwork Resolver (Apple Music editorialVideo + iTunes + Deezer HD fallback) ----

SAFARI_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
    "(KHTML, like Gecko) Version/18.0 Safari/605.1.15"
)


class _AppleRateLimited(Exception):
    pass


class AppleMotionResolver:
    APPLE_HOSTS = (".apple.com", ".mzstatic.com")
    CACHE_SCHEMA = 2
    HIT_TTL = 7 * 86400
    MISS_TTL = 3 * 86400
    MIN_CALL_GAP = 0.45
    COOLDOWN_BASE = 60.0
    COOLDOWN_MAX = 900.0

    def __init__(self):
        self._lock = threading.Lock()
        self._token_fetch_lock = threading.Lock()
        self._rate_lock = threading.Lock()
        self._token = ""
        self._token_exp = 0.0
        self._cache = {}
        self._disk_loaded = False
        self._last_call = 0.0
        self._cooldown_until = 0.0
        self._cooldown_streak = 0

    @classmethod
    def _entry_ttl(cls, v: dict) -> float:
        # Only definitive Apple answers are cacheable; transient failures must never pin a "no motion" verdict.
        if v.get("squareMp4") or v.get("tallMp4"):
            return cls.HIT_TTL
        if v.get("v") == cls.CACHE_SCHEMA and v.get("apple") == "miss":
            return cls.MISS_TTL
        return 0.0

    def cooldown_remaining(self) -> float:
        with self._rate_lock:
            return max(0.0, self._cooldown_until - time.time())

    def _note_rate_limited(self, retry_after: float = 0.0):
        with self._rate_lock:
            self._cooldown_streak = min(self._cooldown_streak + 1, 6)
            backoff = min(self.COOLDOWN_MAX, self.COOLDOWN_BASE * (2 ** (self._cooldown_streak - 1)))
            wait = max(backoff, min(self.COOLDOWN_MAX, retry_after or 0.0))
            self._cooldown_until = max(self._cooldown_until, time.time() + wait)

    def _note_success(self):
        with self._rate_lock:
            self._cooldown_streak = 0
            self._cooldown_until = 0.0

    def _throttle(self):
        with self._rate_lock:
            now = time.time()
            if now < self._cooldown_until:
                raise _AppleRateLimited()
            wait = self._last_call + self.MIN_CALL_GAP - now
            self._last_call = max(now, self._last_call + self.MIN_CALL_GAP)
        if wait > 0:
            time.sleep(wait)

    def _cache_path(self):
        return os.path.join(get_config_dir(), "motion_cache.json")

    def _token_path(self):
        return os.path.join(get_config_dir(), "apple_token.json")

    def _ensure_disk_loaded(self):
        with self._lock:
            if self._disk_loaded:
                return
            self._disk_loaded = True
        self._load_disk_cache()

    def _load_disk_cache(self):
        tok, tok_exp = "", 0.0
        loaded_cache = {}
        try:
            if os.path.isfile(self._token_path()):
                with open(self._token_path(), "r", encoding="utf-8") as f:
                    td = json.load(f)
                tok = td.get("token") or ""
                tok_exp = float(td.get("exp") or 0.0)
        except Exception:
            pass
        try:
            if os.path.isfile(self._cache_path()):
                with open(self._cache_path(), "r", encoding="utf-8") as f:
                    raw = json.load(f)
                now = time.time()
                for k, v in raw.items():
                    if not isinstance(v, dict):
                        continue
                    age = now - float(v.get("at") or 0)
                    if age < self._entry_ttl(v):
                        loaded_cache[k] = v
        except Exception:
            pass
        with self._lock:
            if not self._token and tok:
                self._token = tok
                self._token_exp = tok_exp
            if loaded_cache:
                loaded_cache.update(self._cache)
                self._cache = loaded_cache

    def _save_cache(self):
        try:
            with self._lock:
                snap = {k: v for k, v in self._cache.items() if self._entry_ttl(v) > 0}
            _write_json_atomic(self._cache_path(), snap)
        except Exception:
            pass

    def _get_token(self, force_refresh: bool = False) -> str:
        self._ensure_disk_loaded()
        with self._lock:
            if not force_refresh and self._token and (self._token_exp - time.time()) > 3600:
                return self._token
        # Serialize cold-start fetches so concurrent requests do not stampede music.apple.com.
        with self._token_fetch_lock:
            with self._lock:
                if not force_refresh and self._token and (self._token_exp - time.time()) > 3600:
                    return self._token
            try:
                with _safe_urlopen("https://music.apple.com/us/browse", allowed_suffixes=self.APPLE_HOSTS, timeout=8) as r:
                    html = r.read(2 * 1024 * 1024).decode("utf-8", "ignore")
                m = re.search(r'/assets/index[^"\'<>\s]+\.js', html)
                if not m:
                    return ""
                js_url = urllib.parse.urljoin("https://music.apple.com", m.group(0))
                with _safe_urlopen(js_url, allowed_suffixes=self.APPLE_HOSTS, timeout=10) as r:
                    js = r.read(16 * 1024 * 1024).decode("utf-8", "ignore")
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
                            _write_json_atomic(self._token_path(), {"token": t, "exp": exp})
                            return t
                    except Exception:
                        continue
            except Exception:
                return ""
            return ""

    @staticmethod
    def _is_safe_https_apple(u: str) -> bool:
        try:
            p = urllib.parse.urlparse(u)
            h = (p.hostname or "").lower()
            return p.scheme == "https" and (h.endswith(".apple.com") or h.endswith(".mzstatic.com"))
        except Exception:
            return False

    @classmethod
    def _pick_mp4_from_m3u8(cls, m3u8_url: str, max_width: int = 2160) -> str:
        if not cls._is_safe_https_apple(m3u8_url):
            return ""
        try:
            with _safe_urlopen(m3u8_url, allowed_suffixes=cls.APPLE_HOSTS, timeout=7) as r:
                master = r.read(512 * 1024).decode("utf-8", "ignore")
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
            if not cls._is_safe_https_apple(sub_url):
                return ""
            with _safe_urlopen(sub_url, allowed_suffixes=cls.APPLE_HOSTS, timeout=7) as r:
                media = r.read(512 * 1024).decode("utf-8", "ignore")
            map_uris = re.findall(r'#EXT-X-MAP:[^\n]*URI="([^"]+)"', media)
            seg_uris = [ln.strip() for ln in media.splitlines() if ln.strip() and not ln.startswith("#")]
            uniq = list(dict.fromkeys(map_uris + seg_uris))
            # Multi-segment fMP4 playlists (separate init segment + media chunks) must be passed to FFmpeg as .m3u8.
            if map_uris and len(uniq) > 1:
                return sub_url
            if uniq:
                final_u = urllib.parse.urljoin(sub_url, uniq[0])
                return final_u if cls._is_safe_https_apple(final_u) else ""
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
        port = ACTIVE_PORT
        if WEBM_CACHE.available():
            if sq:
                out["squareWebm"] = f"http://127.0.0.1:{port}/artwork/video?url={urllib.parse.quote(sq, safe='')}&size=1080"
                out["hudStripUrl"] = f"http://127.0.0.1:{port}/artwork/hud-frames?url={urllib.parse.quote(sq, safe='')}"
                if prewarm_hud:
                    WEBM_CACHE.prewarm_async(sq, 1080)
                    WEBM_CACHE.prewarm_hud_async(sq)
            else:
                out["squareWebm"] = ""
                out["hudStripUrl"] = ""
            if tl:
                # Blurred backdrop only needs 360px (encodes in ~0.4s and looks identical after blur(58px)!)
                out["tallWebm"] = f"http://127.0.0.1:{port}/artwork/video?url={urllib.parse.quote(tl, safe='')}&size=360"
                if prewarm_hud:
                    WEBM_CACHE.prewarm_async(tl, 360)
            else:
                out["tallWebm"] = ""
        else:
            out["squareWebm"] = ""
            out["tallWebm"] = ""
            out["hudStripUrl"] = ""
        return out

    def _apple_search(self, storefront: str, term: str, tok: str) -> list:
        import urllib.error
        import urllib.request

        self._throttle()
        qs = urllib.parse.urlencode({"term": term, "types": "albums", "limit": "10", "extend": "editorialVideo"})
        u = f"https://amp-api.music.apple.com/v1/catalog/{storefront}/search?{qs}"
        req = urllib.request.Request(
            u,
            headers={
                "Authorization": "Bearer " + tok,
                "Origin": "https://music.apple.com",
                "Referer": "https://music.apple.com/",
                "User-Agent": SAFARI_UA,
            },
        )
        try:
            with _safe_urlopen(req, allowed_suffixes=self.APPLE_HOSTS, timeout=7) as resp:
                data = json.loads(resp.read(2 * 1024 * 1024).decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429:
                ra = 0.0
                try:
                    ra = float(e.headers.get("Retry-After") or 0)
                except Exception:
                    ra = 0.0
                self._note_rate_limited(ra)
                raise _AppleRateLimited() from None
            raise
        self._note_success()
        return data.get("results", {}).get("albums", {}).get("data", []) or []

    @staticmethod
    def _extract_web_motion_from_html(html: str):
        m = re.search(r'<script[^>]*id="serialized-server-data"[^>]*>(.*?)</script>', html or "", re.S)
        if not m:
            return "", "", "", False
        try:
            data = json.loads(m.group(1))
        except Exception:
            return "", "", "", False
        # Scope strictly to the hero album lockup (sections[0].items[:2]) so recommended albums below never bleed in.
        items = []
        if isinstance(data, dict):
            for entry in data.get("data") or []:
                secs = (entry.get("data") or {}).get("sections") or []
                if secs:
                    items.extend((secs[0].get("items") or [])[:2])
        sq_m3u8, tl_m3u8, hd_cov = "", "", ""
        for item in items:
            if not isinstance(item, dict):
                continue
            va = (item.get("videoArtwork") or {}).get("dictionary") or {}
            tva = (item.get("tallVideoArtwork") or {}).get("dictionary") or {}
            for k in ("motionSquareVideo1x1", "motionDetailSquare", "motionSquareVideo"):
                v = (va.get(k) or {}).get("video")
                if v and not sq_m3u8:
                    sq_m3u8 = v
            for k in ("motionTallVideo3x4", "motionDetailTall", "motionDetailTall1x1"):
                v = (tva.get(k) or {}).get("video")
                if v and not tl_m3u8:
                    tl_m3u8 = v
            art = (item.get("artwork") or {}).get("dictionary") or {}
            if art.get("url") and not hd_cov:
                hd_cov = art["url"].replace("{w}", "1400").replace("{h}", "1400").replace("{f}", "jpg")
            if sq_m3u8 or tl_m3u8:
                break
        return sq_m3u8, tl_m3u8, hd_cov, True

    def _itunes_search(self, term: str, entity: str = "album", country: str = "us", limit: int = 8) -> list:
        qs = urllib.parse.urlencode({"term": term, "entity": entity, "limit": str(limit), "country": country})
        u = f"https://itunes.apple.com/search?{qs}"
        with _safe_urlopen(u, allowed_suffixes=self.APPLE_HOSTS, timeout=7) as resp:
            data = json.loads(resp.read(2 * 1024 * 1024).decode("utf-8"))
        return data.get("results") or []

    def _fetch_apple_web_html(self, album_url: str) -> str:
        import urllib.request

        if not self._is_safe_https_apple(album_url):
            return ""
        req = urllib.request.Request(
            album_url,
            headers={"User-Agent": SAFARI_UA, "Accept-Language": "en-US,en;q=0.9"},
        )
        with _safe_urlopen(req, allowed_suffixes=self.APPLE_HOSTS, timeout=8) as resp:
            return resp.read(3 * 1024 * 1024).decode("utf-8", "ignore")

    def _resolve_via_apple_web(
        self,
        lead_artist: str,
        wanted_a: str,
        wanted_alb: str,
        wanted_title: str,
        clean_album: str,
        title: str,
        alb_matches,
        res: dict,
    ) -> str:
        """Public iTunes Search + music.apple.com serialized-server-data fallback (no Bearer token / amp-api quota)."""
        candidates = []
        seen_ids = set()
        had_error = False
        itunes_ok = False
        bad_comp_re = re.compile(r"\b(karaoke|lullaby|tribute|rendition|instrumental version|hits of|made famous)\b", re.I)

        def add_cand(entry: dict, priority: int):
            cid = str(entry.get("collectionId") or "")
            raw_url = (entry.get("collectionViewUrl") or "").split("?")[0]
            if not cid or cid in seen_ids or not self._is_safe_https_apple(raw_url):
                return
            seen_ids.add(cid)
            art100 = entry.get("artworkUrl100") or ""
            cov = re.sub(r"/\d+x\d+bb\.[a-z]+$", "/1400x1400bb.jpg", art100) if art100 else ""
            candidates.append((priority, cid, raw_url, cov))

        album_term = f"{lead_artist} {clean_album or title}".strip()
        if album_term:
            try:
                rows = self._itunes_search(album_term, entity="album", country="us", limit=8)
                itunes_ok = True
                for entry in rows:
                    ea = self._plain(entry.get("artistName") or "")
                    en = self._plain(entry.get("collectionName") or "")
                    if wanted_a and ea and (wanted_a not in ea and ea not in wanted_a):
                        continue
                    if not alb_matches(en):
                        continue
                    add_cand(entry, 0 if en == wanted_alb else 1)
            except Exception:
                had_error = True

        # Song lookup uncovers the parent studio album when a track is played as a Single or alternate edition.
        if title and (not candidates or wanted_alb == wanted_title or "single" in (clean_album or "").lower()):
            song_term = f"{lead_artist} {title}".strip()
            if song_term:
                try:
                    rows = self._itunes_search(song_term, entity="song", country="us", limit=8)
                    itunes_ok = True
                    for entry in rows:
                        ea = self._plain(entry.get("artistName") or "")
                        et = self._plain(entry.get("trackName") or "")
                        raw_col = entry.get("collectionName") or ""
                        en = self._plain(raw_col)
                        if wanted_a and ea and (wanted_a not in ea and ea not in wanted_a):
                            continue
                        if wanted_title and et and (wanted_title not in et and et not in wanted_title):
                            continue
                        if bad_comp_re.search(raw_col):
                            continue
                        is_single = ("single" in raw_col.lower()) or (en == wanted_title)
                        prio = 0 if (wanted_alb and en == wanted_alb) else (3 if is_single else 2)
                        add_cand(entry, prio)
                except Exception:
                    had_error = True

        candidates.sort(key=lambda x: x[0])
        pages_checked = 0
        for _prio, _cid, alb_url, cov in candidates[:3]:
            if cov and not res["hdCover"]:
                res["hdCover"] = cov
            try:
                html = self._fetch_apple_web_html(alb_url)
            except Exception:
                had_error = True
                continue
            sq_m3u8, tl_m3u8, hd_cov, parsed_ok = self._extract_web_motion_from_html(html)
            if not parsed_ok:
                had_error = True
                continue
            pages_checked += 1
            if hd_cov and not res["hdCover"]:
                res["hdCover"] = hd_cov
            if sq_m3u8 or tl_m3u8:
                if sq_m3u8:
                    res["squareMp4"] = self._pick_mp4_from_m3u8(sq_m3u8, 2160)
                if tl_m3u8:
                    res["tallMp4"] = self._pick_mp4_from_m3u8(tl_m3u8, 2160)
                if not res["tallMp4"]:
                    res["tallMp4"] = res["squareMp4"]
                if not res["squareMp4"]:
                    res["squareMp4"] = res["tallMp4"]
                if res["squareMp4"] or res["tallMp4"]:
                    res["source"] = "Apple Music"
                    return "hit"
                had_error = True

        if pages_checked > 0 and not had_error:
            return "miss"
        if itunes_ok and not candidates and not had_error:
            return "miss"
        return "error"

    def resolve(self, artist: str, album: str, title: str, prefetch: bool = False, refresh: bool = False) -> dict:
        import urllib.error

        self._ensure_disk_loaded()
        key = f"{self._plain(artist)}||{self._plain(album or title)}"
        now = time.time()
        with self._lock:
            hit = self._cache.get(key)
        if hit and not refresh:
            age = now - float(hit.get("at") or 0)
            if age < self._entry_ttl(hit):
                return self._decorate_webm(hit, prewarm_hud=prefetch)
            # Short-lived memory entry for an incomplete lookup (keeps Deezer cover, avoids re-hitting Apple)
            if hit.get("apple") == "error" and now < float(hit.get("retryAt") or 0):
                out = dict(hit)
                out["retryAfterSec"] = max(1, int(float(hit.get("retryAt") or now) - now))
                return self._decorate_webm(out, prewarm_hud=False)

        res = {
            "squareMp4": "", "tallMp4": "", "hdCover": "", "source": "", "at": now,
            "v": self.CACHE_SCHEMA, "apple": "error", "incomplete": True, "retryAfterSec": 0,
        }
        if not (artist or album or title):
            res.update(apple="miss", incomplete=False)
            return self._decorate_webm(res, prewarm_hud=False)

        lead_artist = (artist or "").split(",")[0].strip()
        wanted_a = self._plain(lead_artist)
        wanted_alb = self._plain(album or title)
        wanted_title = self._plain(title)
        clean_album = re.sub(r"[(\[][^)\]]*[)\]]", "", album or "").strip()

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

        apple_errors = 0
        apple_completed = 0
        album_seen = False
        rate_limited = self.cooldown_remaining() > 0
        tok = "" if rate_limited else self._get_token()
        if tok and not rate_limited:
            queries = [f"{lead_artist} {clean_album or title}".strip()]
            if title and wanted_title != wanted_alb:
                queries.append(f"{lead_artist} {title}".strip())

            retried_auth = False
            for storefront in ("us", "mx"):
                if album_seen or rate_limited:
                    break  # Definitive answer from the first storefront; no need to spend more requests.
                for q in queries:
                    if not q:
                        continue
                    albs = None
                    for _attempt in range(2):
                        try:
                            albs = self._apple_search(storefront, q, tok)
                            break
                        except _AppleRateLimited:
                            rate_limited = True
                            break
                        except urllib.error.HTTPError as e:
                            if e.code == 401 and not retried_auth:
                                retried_auth = True
                                tok = self._get_token(force_refresh=True)
                                if tok:
                                    continue
                            break
                        except Exception:
                            break
                    if rate_limited:
                        apple_errors += 1
                        break
                    if albs is None:
                        apple_errors += 1
                        continue
                    apple_completed += 1
                    chosen = None
                    for entry in albs:
                        attr = entry.get("attributes") or {}
                        ea = self._plain(attr.get("artistName") or "")
                        en = self._plain(attr.get("name") or "")
                        if wanted_a and ea and (wanted_a not in ea and ea not in wanted_a):
                            continue
                        if not alb_matches(en):
                            continue
                        album_seen = True
                        if not res["hdCover"] and attr.get("artwork", {}).get("url"):
                            res["hdCover"] = attr["artwork"]["url"].replace("{w}", "1400").replace("{h}", "1400")
                        if attr.get("editorialVideo"):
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
                        else:
                            apple_errors += 1  # editorialVideo exists but HLS manifest fetch failed: retry later
                    if res["squareMp4"] or res["tallMp4"] or album_seen:
                        break
                if res["squareMp4"] or res["tallMp4"]:
                    break
        else:
            apple_errors += 1

        # Tier 2 fallback: public iTunes Search + music.apple.com serialized-server-data.
        # Runs whenever amp-api was 429/unavailable, missed the album, or the track was played as a Single.
        web_status = ""
        looks_single = bool(title) and (wanted_alb == wanted_title or "single" in (album or "").lower())
        if not (res["squareMp4"] or res["tallMp4"]) and (apple_errors > 0 or apple_completed == 0 or not album_seen or looks_single):
            web_status = self._resolve_via_apple_web(
                lead_artist, wanted_a, wanted_alb, wanted_title, clean_album, title, alb_matches, res
            )

        if res["squareMp4"] or res["tallMp4"]:
            res.update(apple="hit", incomplete=False, retryAfterSec=0)
        elif web_status == "miss" or (apple_errors == 0 and apple_completed > 0 and web_status != "error"):
            res.update(apple="miss", incomplete=False, retryAfterSec=0)
        else:
            cd = self.cooldown_remaining()
            res.update(apple="error", incomplete=True, retryAfterSec=int(cd) if cd > 0 else 45)

        if not res["hdCover"] and (artist or title):
            try:
                qs = urllib.parse.urlencode({"q": f"{artist} {title}".strip(), "limit": "3"})
                with _safe_urlopen(f"https://api.deezer.com/search?{qs}", exact_hosts=("api.deezer.com",), timeout=5) as resp:
                    d = json.loads(resp.read(1024 * 1024).decode("utf-8"))
                cov = (d.get("data") or [{}])[0].get("album", {}).get("cover_xl") or ""
                if cov:
                    res["hdCover"] = cov
            except Exception:
                pass

        if res["apple"] == "error":
            res["retryAt"] = time.time() + max(15, res["retryAfterSec"])
        with self._lock:
            self._cache[key] = res
            if len(self._cache) > 500:
                oldest = sorted(self._cache.items(), key=lambda kv: kv[1].get("at", 0))[:100]
                for ok_k, _ in oldest:
                    self._cache.pop(ok_k, None)
        if res["apple"] != "error":
            self._save_cache()
        return self._decorate_webm(res, prewarm_hud=prefetch and res["apple"] == "hit")


class MotionWebmCache:
    """Transcodes H.264 Apple Music / Spotify Canvas MP4 loops to VP8 WebM so Spotify's open-source CEF decodes them natively."""

    ALLOWED_HOSTS = (".apple.com", ".mzstatic.com", ".scdn.co", ".spotifycdn.com", ".deezer.com")

    def __init__(self):
        self._ffmpeg = ""
        self._ffmpeg_checked_at = 0.0
        self._dir = os.path.join(get_config_dir(), "motion_webm")
        self._hud_dir = os.path.join(get_config_dir(), "motion_hud")
        os.makedirs(self._dir, exist_ok=True)
        os.makedirs(self._hud_dir, exist_ok=True)
        self._locks = weakref.WeakValueDictionary()
        self._meta_lock = threading.Lock()
        self._transcode_sem = threading.Semaphore(2)
        self._prewarm_sem = threading.Semaphore(4)

    @staticmethod
    def _find_ffmpeg() -> str:
        p = _which_cached("ffmpeg", ttl=60.0)
        if p:
            return p
        candidates = [
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Links", "ffmpeg.exe"),
            r"C:\ffmpeg\bin\ffmpeg.exe",
            r"C:\Program Files\ffmpeg\bin\ffmpeg.exe",
            "/opt/homebrew/bin/ffmpeg",
            "/usr/local/bin/ffmpeg",
        ]
        for c in candidates:
            if c and os.path.isfile(c):
                return c
        return ""

    def available(self) -> bool:
        now = time.monotonic()
        if not self._ffmpeg and (now - self._ffmpeg_checked_at) >= 60.0:
            self._ffmpeg = self._find_ffmpeg()
            self._ffmpeg_checked_at = now
        return bool(self._ffmpeg)

    def _is_allowed_url(self, url: str) -> bool:
        try:
            u = urllib.parse.urlparse(url)
            if u.scheme != "https":
                return False
            host = (u.hostname or "").lower()
            return any(host == suf.lstrip(".") or host.endswith(suf) for suf in self.ALLOWED_HOSTS)
        except Exception:
            return False

    def _key_lock(self, key: str) -> threading.Lock:
        with self._meta_lock:
            lk = self._locks.get(key)
            if lk is None:
                lk = threading.Lock()
                self._locks[key] = lk
            return lk

    def _prune_dir(self, directory: str, ext: str, max_bytes: int):
        try:
            entries = []
            total = 0
            with os.scandir(directory) as it:
                for de in it:
                    if not de.name.endswith(ext):
                        continue
                    try:
                        st = de.stat(follow_symlinks=False)
                        entries.append((st.st_mtime, st.st_size, de.path))
                        total += st.st_size
                    except OSError:
                        pass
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

    def _prune_cache(self, max_bytes: int = 800 * 1024 * 1024):
        self._prune_dir(self._dir, ".webm", max_bytes)
        self._prune_dir(self._hud_dir, ".png", 150 * 1024 * 1024)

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
        br = "1200k" if size <= 480 else "3000k"
        mr = "1600k" if size <= 480 else "3800k"
        n_threads = str(min(4, max(2, (os.cpu_count() or 4) // 2)))
        proto = "hls,https,tls,tcp,crypto" if ".m3u8" in url.lower() else "https,tls,tcp"
        return [
            self._ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-protocol_whitelist", proto,
            "-rw_timeout", "15000000",
            "-user_agent", SAFARI_UA,
            "-i", url,
            "-an", "-sn",
            "-vf", f"scale='min({size},iw)':-2:flags=fast_bilinear",
            "-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "16", "-slices", "4",
            "-b:v", br, "-maxrate", mr, "-bufsize", "2400k",
            "-g", "30", "-threads", n_threads,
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
            with self._transcode_sem:
                tmp_path = os.path.join(self._dir, f"{key}.{os.getpid()}.{threading.get_ident()}.tmp.webm")
                cmd = self._build_vp8_cmd(url, size, tmp_path)
                try:
                    res = _run_tracked_proc(cmd, timeout=50, capture_output=False)
                    if res.returncode == 0 and os.path.isfile(tmp_path) and os.path.getsize(tmp_path) > 4096:
                        os.replace(tmp_path, out_path)
                        self._prune_cache()
                        return out_path
                except Exception:
                    pass
                finally:
                    if os.path.exists(tmp_path):
                        try:
                            os.remove(tmp_path)
                        except OSError:
                            pass
                return ""

    def stream_and_cache_webm(self, url: str, size: int, chunk_cb) -> str:
        """Streams live FFmpeg VP8 WebM chunks directly to Chromium <video> while caching to disk.
        Returns 'ok' on success, 'busy' if another worker owns this key (caller may wait via ensure_webm), or 'error'."""
        if not self.available() or not self._is_allowed_url(url):
            return "error"
        size, key, out_path = self._webm_key_and_path(url, size)
        lk = self._key_lock(key)
        if not lk.acquire(blocking=False):
            return "busy"
        tmp_path = os.path.join(self._dir, f"{key}.{os.getpid()}.{threading.get_ident()}.stream.webm")
        proc = None
        watchdog = None
        total = 0
        ok_disk = False
        acquired_sem = False
        try:
            if os.path.isfile(out_path) and os.path.getsize(out_path) > 4096:
                return "busy"
            acquired_sem = self._transcode_sem.acquire(timeout=20.0)
            if not acquired_sem:
                return "busy"
            cmd = self._build_vp8_cmd(url, size, "pipe:1")
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=_SUBPROC_FLAGS)
            _track_proc(proc)
            # Watchdog timer kills FFmpeg even if stdout.read() blocks on stalled remote TLS sockets.
            def _kill_timed_out():
                try:
                    if proc.poll() is None:
                        proc.kill()
                except Exception:
                    pass
            watchdog = threading.Timer(45.0, _kill_timed_out)
            watchdog.daemon = True
            watchdog.start()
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
            proc.wait(timeout=10)
            if proc.returncode == 0 and total > 4096:
                os.replace(tmp_path, out_path)
                self._prune_cache()
                ok_disk = True
                return "ok"
            return "error"
        except Exception:
            if proc and proc.poll() is None:
                try:
                    proc.kill()
                    proc.wait(timeout=3)
                except Exception:
                    pass
            return "error"
        finally:
            if watchdog is not None:
                watchdog.cancel()
            if proc is not None:
                try:
                    if proc.stdout:
                        proc.stdout.close()
                except Exception:
                    pass
                _untrack_proc(proc)
            if not ok_disk and os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            if acquired_sem:
                self._transcode_sem.release()
            lk.release()

    def prewarm_hud_async(self, url: str):
        if not self.available() or not self._is_allowed_url(url):
            return
        if not self._prewarm_sem.acquire(blocking=False):
            return
        def _run():
            try:
                self.ensure_hud_strip(url)
            finally:
                self._prewarm_sem.release()
        threading.Thread(target=_run, daemon=True).start()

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
            with self._transcode_sem:
                tmp_path = os.path.join(self._hud_dir, f"{key}.{os.getpid()}.{threading.get_ident()}.tmp.png")
                proto = "hls,https,tls,tcp,crypto" if ".m3u8" in url.lower() else "https,tls,tcp"
                cmd = [
                    self._ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
                    "-protocol_whitelist", proto,
                    "-rw_timeout", "15000000",
                    "-user_agent", SAFARI_UA,
                    "-stream_loop", "-1", "-t", "10",
                    "-i", url,
                    "-an", "-sn",
                    "-vf", "fps=12,scale=64:64:force_original_aspect_ratio=increase:flags=lanczos,crop=64:64,tile=1x120",
                    "-frames:v", "1",
                    tmp_path,
                ]
                try:
                    res = _run_tracked_proc(cmd, timeout=35, capture_output=False)
                    if res.returncode == 0 and os.path.isfile(tmp_path) and os.path.getsize(tmp_path) > 4096:
                        os.replace(tmp_path, out_path)
                        self._prune_cache()
                        return out_path
                except Exception:
                    pass
                finally:
                    if os.path.exists(tmp_path):
                        try:
                            os.remove(tmp_path)
                        except OSError:
                            pass
                return ""

    def prewarm_async(self, url: str, size: int = 1080):
        if not self.available() or not self._is_allowed_url(url):
            return
        if not self._prewarm_sem.acquire(blocking=False):
            return
        def _run():
            try:
                self.ensure_webm(url, size)
            finally:
                self._prewarm_sem.release()
        threading.Thread(target=_run, daemon=True).start()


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
_KANA_DIGRAPHS = {
    "きゃ": "kya", "きゅ": "kyu", "きょ": "kyo", "しゃ": "sha", "しゅ": "shu", "しょ": "sho",
    "ちゃ": "cha", "ちゅ": "chu", "ちょ": "cho", "にゃ": "nya", "にゅ": "nyu", "にょ": "nyo",
    "ひゃ": "hya", "ひゅ": "hyu", "ひょ": "hyo", "みゃ": "mya", "みゅ": "myu", "みょ": "myo",
    "りゃ": "rya", "りゅ": "ryu", "りょ": "ryo", "ぎゃ": "gya", "ぎゅ": "gyu", "ぎょ": "gyo",
    "じゃ": "ja", "じゅ": "ju", "じょ": "jo", "びゃ": "bya", "びゅ": "byu", "びょ": "byo",
    "ぴゃ": "pya", "ぴゅ": "pyu", "ぴょ": "pyo", "ふぁ": "fa", "ふぃ": "fi", "ふぇ": "fe", "ふぉ": "fo",
    "キャ": "kya", "キュ": "kyu", "キョ": "kyo", "シャ": "sha", "シュ": "shu", "ショ": "sho",
    "チャ": "cha", "チュ": "chu", "チョ": "cho", "ニャ": "nya", "ニュ": "nyu", "ニョ": "nyo",
    "ヒャ": "hya", "ヒュ": "hyu", "ヒョ": "hyo", "ミャ": "mya", "ミュ": "myu", "ミョ": "myo",
    "リャ": "rya", "リュ": "ryu", "リョ": "ryo", "ギャ": "gya", "ギュ": "gyu", "ギョ": "gyo",
    "ジャ": "ja", "ジュ": "ju", "ジョ": "jo", "ビャ": "bya", "ビュ": "byu", "ビョ": "byo",
    "ピャ": "pya", "ピュ": "pyu", "ピョ": "pyo", "ファ": "fa", "フィ": "fi", "フェ": "fe", "フォ": "fo",
    "ティ": "ti", "ディ": "di", "ウィ": "wi", "ウェ": "we", "ウォ": "wo", "ヴァ": "va", "ヴィ": "vi", "ヴェ": "ve", "ヴォ": "vo",
}
_KANA_MAP = {
    "あ": "a", "い": "i", "う": "u", "え": "e", "お": "o", "ぁ": "a", "ぃ": "i", "ぅ": "u", "ぇ": "e", "ぉ": "o",
    "か": "ka", "き": "ki", "く": "ku", "け": "ke", "こ": "ko",
    "さ": "sa", "し": "shi", "す": "su", "せ": "se", "そ": "so", "た": "ta", "ち": "chi", "つ": "tsu", "て": "te", "と": "to",
    "な": "na", "に": "ni", "ぬ": "nu", "ね": "ne", "の": "no", "は": "ha", "ひ": "hi", "ふ": "fu", "へ": "he", "ほ": "ho",
    "ま": "ma", "み": "mi", "む": "mu", "め": "me", "も": "mo", "や": "ya", "ゆ": "yu", "よ": "yo", "ゃ": "ya", "ゅ": "yu", "ょ": "yo",
    "ら": "ra", "り": "ri", "る": "ru", "れ": "re", "ろ": "ro", "わ": "wa", "を": "o", "ん": "n",
    "が": "ga", "ぎ": "gi", "ぐ": "gu", "げ": "ge", "ご": "go", "ざ": "za", "じ": "ji", "ず": "zu", "ぜ": "ze", "ぞ": "zo",
    "だ": "da", "ぢ": "ji", "づ": "zu", "で": "de", "ど": "do", "ば": "ba", "び": "bi", "ぶ": "bu", "べ": "be", "ぼ": "bo",
    "ぱ": "pa", "ぴ": "pi", "ぷ": "pu", "ぺ": "pe", "ぽ": "po", "っ": "",
    "ア": "a", "イ": "i", "ウ": "u", "エ": "e", "オ": "o", "ァ": "a", "ィ": "i", "ゥ": "u", "ェ": "e", "ォ": "o",
    "カ": "ka", "キ": "ki", "ク": "ku", "ケ": "ke", "コ": "ko",
    "サ": "sa", "シ": "shi", "ス": "su", "セ": "se", "ソ": "so", "タ": "ta", "チ": "chi", "ツ": "tsu", "テ": "te", "ト": "to",
    "ナ": "na", "ニ": "ni", "ヌ": "nu", "ネ": "ne", "ノ": "no", "ハ": "ha", "ヒ": "hi", "フ": "fu", "ヘ": "he", "ホ": "ho",
    "マ": "ma", "ミ": "mi", "ム": "mu", "メ": "me", "モ": "mo", "ヤ": "ya", "ユ": "yu", "ヨ": "yo", "ャ": "ya", "ュ": "yu", "ョ": "yo",
    "ラ": "ra", "リ": "ri", "ル": "ru", "レ": "re", "ロ": "ro", "ワ": "wa", "ヲ": "o", "ン": "n",
    "ガ": "ga", "ギ": "gi", "グ": "gu", "ゲ": "ge", "ゴ": "go", "ザ": "za", "ジ": "ji", "ズ": "zu", "ゼ": "ze", "ゾ": "zo",
    "ダ": "da", "ヂ": "ji", "ヅ": "zu", "デ": "de", "ド": "do", "バ": "ba", "ビ": "bi", "ブ": "bu", "ベ": "be", "ボ": "bo",
    "パ": "pa", "ピ": "pi", "プ": "pu", "ペ": "pe", "ポ": "po", "ヴ": "vu", "ッ": "", "ー": "-",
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
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        # Sokuon (っ/ッ) doubles the initial consonant of the following kana syllable
        if ch in ("っ", "ッ") and i + 1 < n:
            nxt_pair = text[i + 1:i + 3]
            nxt_rom = _KANA_DIGRAPHS.get(nxt_pair) or _KANA_MAP.get(text[i + 1], "")
            if nxt_rom and nxt_rom[0].isalpha() and nxt_rom[0] not in "aeiou":
                out.append("t" if nxt_rom.startswith("ch") else nxt_rom[0])
            i += 1
            continue
        if i + 1 < n and text[i:i + 2] in _KANA_DIGRAPHS:
            out.append(_KANA_DIGRAPHS[text[i:i + 2]])
            i += 2
            continue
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
        i += 1
    res = "".join(out)
    return res if res != text else ""


def _google_translate_request(text: str, target_lang: str):
    import urllib.request

    form = urllib.parse.urlencode([
        ("client", "gtx"),
        ("sl", "auto"),
        ("tl", target_lang or "en"),
        ("dt", "t"),
        ("dt", "rm"),
        ("q", text),
    ]).encode("utf-8")
    req = urllib.request.Request(
        "https://translate.googleapis.com/translate_a/single",
        data=form,
        headers={"User-Agent": SAFARI_UA, "Content-Type": "application/x-www-form-urlencoded; charset=utf-8"},
    )
    with _safe_urlopen(req, exact_hosts=("translate.googleapis.com",), timeout=8) as resp:
        data = json.loads(resp.read(1024 * 1024).decode("utf-8", "ignore"))
    blocks = data[0] if isinstance(data, list) and data else []
    tr_full = "".join(b[0] for b in blocks if isinstance(b, list) and len(b) > 0 and isinstance(b[0], str))
    rm_full = "".join(b[3] for b in blocks if isinstance(b, list) and len(b) >= 4 and isinstance(b[3], str) and b[3].strip())
    return tr_full, rm_full


def google_batch_lyrics(lines: list, want_rom: bool, want_tr: bool, target_lang: str = "en"):
    n = len(lines)
    rom_out = [""] * n
    tr_out = [""] * n
    has_cjk_or_other = False
    for i, ln in enumerate(lines):
        if want_rom and has_non_latin(ln):
            rom_out[i] = offline_romanize(ln)
            if any((0x4E00 <= ord(c) <= 0x9FFF) or (0x0600 <= ord(c) <= 0x0E7F) for c in ln):
                has_cjk_or_other = True

    if not want_tr and not has_cjk_or_other:
        return rom_out, tr_out

    for start in range(0, n, 16):
        chunk = lines[start:start + 16]
        joined = "\n§\n".join(ln.replace("\n", " ").replace("§", " ") for ln in chunk)
        if not joined.strip():
            continue
        try:
            tr_full, rm_full = _google_translate_request(joined, target_lang)
            if want_tr and tr_full:
                tr_lines = [p.strip() for p in tr_full.split("§")]
                if len(tr_lines) == len(chunk):
                    for j, val in enumerate(tr_lines):
                        if val and val.lower() != chunk[j].strip().lower():
                            tr_out[start + j] = val
                else:
                    # Fallback to line-by-line if Google collapsed/altered the § delimiter.
                    for j, ln in enumerate(chunk):
                        if not ln.strip():
                            continue
                        try:
                            t1, r1 = _google_translate_request(ln, target_lang)
                            if t1 and t1.strip().lower() != ln.strip().lower():
                                tr_out[start + j] = t1.strip()
                            if want_rom and r1 and has_non_latin(ln):
                                rom_out[start + j] = r1.strip()
                        except Exception:
                            pass
            if want_rom and rm_full:
                rm_lines = [p.strip() for p in rm_full.split("§")]
                if len(rm_lines) == len(chunk):
                    for j, val in enumerate(rm_lines):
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


def is_valid_lan_ip(host: str) -> bool:
    import ipaddress

    h = (host or "").strip()
    if not h:
        return True
    if h.lower() == "localhost":
        return True
    try:
        ip = ipaddress.ip_address(h)
        return ip.version == 4 and (ip.is_private or ip.is_loopback) and not ip.is_link_local and not ip.is_multicast
    except ValueError:
        return False


class RgbBridge:
    def __init__(self):
        self._lock = threading.Lock()
        self._cv = threading.Condition(self._lock)
        self._pending = None
        self._worker_started = False
        self._conns = {}  # (tag, host) -> persistent HTTPConnection
        self.cfg = {
            "enabled": False,
            "mode": "cover",
            "wledIp": "",
            "openRgbHost": "",
            "openRgbPort": 6742,
            "hueIp": "",
            "hueKey": "",
        }
        self._last_sent = 0.0

    def configure(self, patch: dict):
        with self._lock:
            if "enabled" in patch:
                self.cfg["enabled"] = bool(patch["enabled"])
            if "mode" in patch and patch["mode"] in ("cover", "beat"):
                self.cfg["mode"] = patch["mode"]
            for ipk in ("wledIp", "hueIp", "openRgbHost"):
                if ipk in patch:
                    val = str(patch[ipk] or "").strip()
                    if is_valid_lan_ip(val):
                        self.cfg[ipk] = val
            if "openRgbPort" in patch:
                try:
                    p = int(patch["openRgbPort"])
                    if 1 <= p <= 65535:
                        self.cfg["openRgbPort"] = p
                except (ValueError, TypeError):
                    pass
            if "hueKey" in patch:
                hk = str(patch["hueKey"] or "").strip()
                if hk == "" or re.fullmatch(r"[A-Za-z0-9_-]{8,64}", hk):
                    self.cfg["hueKey"] = hk
        return self.snapshot()

    def snapshot(self):
        with self._lock:
            out = dict(self.cfg)
            out["hueKeyConfigured"] = bool(out.get("hueKey"))
            out["hueKey"] = ""  # Never leak raw Philips Hue API secret on GET /slsk/status
            return out

    def _ensure_worker(self):
        if not self._worker_started:
            self._worker_started = True
            threading.Thread(target=self._worker_loop, daemon=True).start()

    def _worker_loop(self):
        while True:
            with self._cv:
                while self._pending is None:
                    self._cv.wait()
                item = self._pending
                self._pending = None
            c, rr, gg, bb = item
            self._dispatch(c, rr, gg, bb)

    def push_color(self, r: int, g: int, b: int, bass: float = 1.0):
        with self._cv:
            if not self.cfg.get("enabled"):
                return
            now = time.monotonic()
            if now - self._last_sent < 0.12:
                return
            self._last_sent = now
            c = dict(self.cfg)
            scale = max(0.25, min(1.0, 0.35 + 0.65 * float(bass))) if c.get("mode") == "beat" else 1.0
            rr = max(0, min(255, int(r * scale)))
            gg = max(0, min(255, int(g * scale)))
            bb = max(0, min(255, int(b * scale)))
            self._pending = (c, rr, gg, bb)
            self._ensure_worker()
            self._cv.notify()

    def _http_send_keepalive(self, tag: str, host: str, method: str, path: str, body: bytes):
        import http.client

        key = (tag, host)
        for _attempt in range(2):
            conn = self._conns.get(key)
            if conn is None:
                conn = http.client.HTTPConnection(host, 80, timeout=1.2)
                self._conns[key] = conn
            try:
                conn.request(method, path, body, {"Content-Type": "application/json", "Connection": "keep-alive"})
                conn.getresponse().read()
                return
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass
                self._conns.pop(key, None)

    def _dispatch(self, c: dict, r: int, g: int, b: int):
        wled = str(c.get("wledIp") or "").strip()
        if wled and is_valid_lan_ip(wled):
            body = json.dumps({"on": True, "bri": 210, "seg": [{"col": [[r, g, b]]}]}).encode("utf-8")
            self._http_send_keepalive("wled", wled, "POST", "/json/state", body)
        hue_ip = str(c.get("hueIp") or "").strip()
        hue_key = str(c.get("hueKey") or "").strip()
        if hue_ip and hue_key and is_valid_lan_ip(hue_ip) and re.fullmatch(r"[A-Za-z0-9_-]{8,64}", hue_key):
            xy = rgb_to_hue_xy(r, g, b)
            body = json.dumps({"on": True, "xy": xy, "bri": 200, "transitiontime": 2}).encode("utf-8")
            self._http_send_keepalive("hue", hue_ip, "PUT", f"/api/{hue_key}/groups/0/action", body)
        orgb = str(c.get("openRgbHost") or "").strip()
        if orgb and is_valid_lan_ip(orgb):
            try:
                port = int(c.get("openRgbPort") or 6742)
                with socket.create_connection((orgb, port), timeout=1.0) as s:
                    name = b"TaurusSuite\x00"
                    s.sendall(b"ORGB" + struct.pack("<III", 0, 50, len(name)) + name)
                    led_count = 64
                    data = struct.pack("<IH", 4 + 2 + led_count * 4, led_count) + bytes([r, g, b, 0]) * led_count
                    s.sendall(b"ORGB" + struct.pack("<III", 0, 1050, len(data)) + data)
            except Exception:
                pass


RGB_BRIDGE = RgbBridge()


# ---- C1: Anti-Fake-FLAC Spectral Cutoff Analyzer & D1: Offline DJ BPM/Key Analyzer ----

def _fft_radix2(buf: list):
    n = len(buf)
    j = 0
    for i in range(1, n):
        bit = n >> 1
        while j & bit:
            j ^= bit
            bit >>= 1
        j ^= bit
        if i < j:
            buf[i], buf[j] = buf[j], buf[i]
    step = 2
    while step <= n:
        half = step >> 1
        ang = -2.0 * math.pi / step
        w_step = complex(math.cos(ang), math.sin(ang))
        for start in range(0, n, step):
            w = 1.0 + 0.0j
            for k in range(half):
                u = buf[start + k]
                v = buf[start + k + half] * w
                buf[start + k] = u + v
                buf[start + k + half] = u - v
                w *= w_step
        step <<= 1


def _read_mono_pcm_slice(path: str, max_sec: float = 12.0, start_sec: float = 20.0):
    """Decodes a mid-track mono float32 slice at 44100 Hz into a compact array('f') (~4 MB vs ~40 MB Python list)."""
    sr = 44100
    if WEBM_CACHE.available():
        cmd = [
            WEBM_CACHE._ffmpeg, "-v", "error",
            "-ss", f"{max(0.0, start_sec):.1f}", "-t", f"{max_sec:.1f}",
            "-i", path, "-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1",
        ]
        try:
            res = _run_tracked_proc(cmd, timeout=20, capture_output=True)
            if res.returncode == 0 and len(res.stdout) >= 4096:
                cnt = len(res.stdout) // 4
                samples = array.array("f")
                samples.frombytes(res.stdout[:cnt * 4])
                if sys.byteorder != "little":
                    samples.byteswap()
                return sr, samples
            # Retry from start_sec=0 for short tracks
            if start_sec > 0.0:
                return _read_mono_pcm_slice(path, max_sec, 0.0)
        except Exception:
            pass
    if path.lower().endswith(".wav"):
        import wave
        try:
            with wave.open(path, "rb") as w:
                sr = w.getframerate()
                ch = w.getnchannels()
                sw = w.getsampwidth()
                total = w.getnframes()
                off = int(min(total * 0.25, start_sec * sr))
                w.setpos(off)
                take = int(min(total - off, max_sec * sr))
                raw = w.readframes(take)
                if sw == 2 and take > 0:
                    pcm16 = array.array("h")
                    pcm16.frombytes(raw[: (len(raw) // 2) * 2])
                    if sys.byteorder != "little":
                        pcm16.byteswap()
                    mono = array.array("f", (pcm16[i] / 32768.0 for i in range(0, len(pcm16), ch)))
                    return sr, mono
        except Exception:
            pass
    return sr, array.array("f")


def _resolve_lossless_file(name: str) -> str:
    if not name or "/" in name or "\\" in name or name in (".", ".."):
        return ""
    p = os.path.join(get_lossless_dir(), name)
    if os.path.isfile(p):
        return p
    # Also allow read-only analysis of files inside configured extra_lossless_dirs.txt
    dirs_file = os.path.join(get_config_dir(), "extra_lossless_dirs.txt")
    if os.path.isfile(dirs_file):
        clean_name = re.sub(r"^\[dir#\d+\]\s*", "", name)
        try:
            with open(dirs_file, "r", encoding="utf-8") as f:
                for line in f:
                    d = line.strip()
                    if not d or not os.path.isdir(d):
                        continue
                    cand = os.path.join(d, clean_name)
                    if os.path.isfile(cand):
                        return cand
        except OSError:
            pass
    return ""


def analyze_lossless_spectrum(path: str) -> dict:
    """C1: Spectral shelf cutoff analyzer detecting MP3 transcodes masquerading as FLAC."""
    if not path or not os.path.isfile(path):
        return {"ok": False, "error": "File not found"}
    sr, samples = _read_mono_pcm_slice(path, max_sec=10.0, start_sec=25.0)
    if len(samples) < 2048:
        return {"ok": False, "error": "Audio too short or FFmpeg unavailable"}

    nfft = 1024
    # 4-term Blackman-Harris window (-92 dB sidelobes) prevents spectral leakage from masking MP3 shelf cutoffs.
    win = [
        0.35875
        - 0.48829 * math.cos(2.0 * math.pi * i / (nfft - 1))
        + 0.14128 * math.cos(4.0 * math.pi * i / (nfft - 1))
        - 0.01168 * math.cos(6.0 * math.pi * i / (nfft - 1))
        for i in range(nfft)
    ]
    acc = [0.0] * (nfft // 2)
    frames = 0
    step = max(nfft, len(samples) // 36)
    for off in range(0, len(samples) - nfft, step):
        seg = samples[off:off + nfft]
        if sum(x * x for x in seg) / nfft < 1e-7:
            continue
        buf = [complex(seg[i] * win[i], 0.0) for i in range(nfft)]
        _fft_radix2(buf)
        for k in range(nfft // 2):
            acc[k] += abs(buf[k])
        frames += 1
    if frames == 0:
        return {"ok": False, "error": "Silent audio slice"}

    bin_hz = sr / float(nfft)
    band_db = []
    for khz in range(22):
        k0 = max(1, int(khz * 1000.0 / bin_hz))
        k1 = min(nfft // 2 - 1, max(k0 + 1, int((khz + 1) * 1000.0 / bin_hz)))
        avg_mag = sum(acc[k0:k1]) / max(1, (k1 - k0) * frames) / (nfft * 0.25)
        band_db.append(20.0 * math.log10(avg_mag + 1e-9))

    top_mid = sorted(band_db[1:12], reverse=True)[:4]
    mid_ref = sum(top_mid) / max(1, len(top_mid))
    rel_db = [round(b - mid_ref, 1) for b in band_db]
    cutoff_khz = 0
    for khz in range(21, -1, -1):
        if rel_db[khz] > -52.0:
            cutoff_khz = khz + 1
            break

    # Normalize 22 bands to [0..1] for UI mini-spectrogram display
    norm_spec = [round(max(0.0, min(1.0, (d + 72.0) / 72.0)), 3) for d in rel_db]
    if cutoff_khz >= 20:
        verdict = "verified_lossless"
        label = f"Verified True Lossless (spectrum up to {cutoff_khz} kHz)"
    elif cutoff_khz >= 17:
        verdict = "suspect_320"
        label = f"Suspect 320k/AAC Transcode (shelf ~{cutoff_khz} kHz)"
    else:
        verdict = "fake_transcode"
        label = f"FAKE FLAC Transcode detected (hard cutoff ~{cutoff_khz} kHz)"

    return {
        "ok": True,
        "sampleRate": sr,
        "cutoffKhz": cutoff_khz,
        "verdict": verdict,
        "label": label,
        "isFake": cutoff_khz < 17,
        "bandsDb": rel_db,
        "spectrum": norm_spec,
    }


_NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
_CAMELOT_MAJ = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"]
_CAMELOT_MIN = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"]
_KRUM_MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
_KRUM_MIN = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]


def analyze_dj_bpm_key(path: str) -> dict:
    """D1: Computes BPM (onset autocorrelation) + Musical Key & Camelot wheel code."""
    if not path or not os.path.isfile(path):
        return {"ok": False, "error": "File not found"}
    sr, samples = _read_mono_pcm_slice(path, max_sec=24.0, start_sec=20.0)
    if len(samples) < 8192:
        return {"ok": False, "error": "Audio too short"}

    # 1. Onset energy envelope at 100 Hz (10 ms frames) -> autocorrelation BPM (70..175)
    hop = max(1, sr // 100)
    env = []
    prev_e = 0.0
    for i in range(0, len(samples) - hop, hop):
        e = math.sqrt(sum(x * x for x in samples[i:i + hop]) / hop)
        env.append(max(0.0, e - prev_e))
        prev_e = e
    mean_e = sum(env) / max(1, len(env))
    flux = [max(0.0, v - mean_e) for v in env]
    best_lag, best_score = 50, -1.0
    for lag in range(34, 88):
        s = sum(flux[i] * flux[i - lag] for i in range(lag, len(flux)))
        bpm_cand = 6000.0 / lag
        prior = 1.0 - 0.16 * abs(bpm_cand - 120.0) / 60.0
        if s * prior > best_score:
            best_score = s * prior
            best_lag = lag
    bpm = round(6000.0 / best_lag, 1)

    # 2. 12-bin chromagram across 4096-pt slices -> Krumhansl-Schmuckler Major/Minor match
    nfft = 4096
    win = [0.5 * (1.0 - math.cos(2.0 * math.pi * i / (nfft - 1))) for i in range(nfft)]
    chroma = [0.0] * 12
    step = max(nfft, len(samples) // 16)
    bin_hz = sr / float(nfft)
    for off in range(0, len(samples) - nfft, step):
        buf = [complex(samples[off + i] * win[i], 0.0) for i in range(nfft)]
        _fft_radix2(buf)
        for k in range(1, nfft // 2):
            hz = k * bin_hz
            if 65.0 <= hz <= 2000.0:
                pc = int(round(69.0 + 12.0 * math.log2(hz / 440.0))) % 12
                m = abs(buf[k])
                chroma[pc] += m * m

    def corr(profile, shift):
        return sum(chroma[(i + shift) % 12] * profile[i] for i in range(12))

    best_key, best_cam, best_c = "C Major", "8B", -1.0
    for root in range(12):
        cmaj = corr(_KRUM_MAJ, root)
        if cmaj > best_c:
            best_c, best_key, best_cam = cmaj, f"{_NOTE_NAMES[root]} Major", _CAMELOT_MAJ[root]
        cmin = corr(_KRUM_MIN, root)
        if cmin > best_c:
            best_c, best_key, best_cam = cmin, f"{_NOTE_NAMES[root]} Minor", _CAMELOT_MIN[root]

    rms = math.sqrt(sum(x * x for x in samples[:min(len(samples), sr * 6)]) / max(1, min(len(samples), sr * 6)))
    return {"ok": True, "bpm": bpm, "key": best_key, "camelot": best_cam, "energy": round(min(1.0, rms * 3.5), 2)}


# ---- C4: FLAC/ID3 Tagger + Cover Embedder & Format Converter, C5: Offline FX Renderer ----

def tag_lossless_file(filename: str, title: str, artist: str, album: str, year: str, cover_url: str) -> dict:
    if not WEBM_CACHE.available():
        return {"ok": False, "error": "FFmpeg is required for tagging"}
    src = os.path.join(get_lossless_dir(), os.path.basename(filename or ""))
    if not os.path.isfile(src):
        return {"ok": False, "error": "File not found in primary lossless library"}
    ext = os.path.splitext(src)[1].lower()
    if ext not in (".flac", ".mp3", ".m4a"):
        return {"ok": False, "error": "Tagging supports .flac / .mp3 / .m4a"}

    cover_tmp = ""
    if cover_url:
        try:
            with _safe_urlopen(cover_url, allowed_suffixes=MotionWebmCache.ALLOWED_HOSTS, timeout=8) as r:
                img_bytes = r.read(4 * 1024 * 1024)
            if len(img_bytes) > 512:
                cover_tmp = f"{src}.{os.getpid()}.{threading.get_ident()}.cover.jpg"
                with open(cover_tmp, "wb") as f:
                    f.write(img_bytes)
        except Exception:
            cover_tmp = ""

    tmp_out = f"{src}.{os.getpid()}.{threading.get_ident()}.tagged{ext}"
    cmd = [WEBM_CACHE._ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src]
    if cover_tmp:
        cmd += ["-i", cover_tmp, "-map", "0:a", "-map", "1:v", "-c:a", "copy", "-c:v", "mjpeg",
                "-disposition:v", "attached_pic"]
    else:
        cmd += ["-map", "0", "-c", "copy"]
    if title:
        cmd += ["-metadata", f"title={title}"]
    if artist:
        cmd += ["-metadata", f"artist={artist}"]
    if album:
        cmd += ["-metadata", f"album={album}"]
    if year:
        cmd += ["-metadata", f"date={year}"]
    cmd.append(tmp_out)

    try:
        res = _run_tracked_proc(cmd, timeout=45, capture_output=True)
        if res.returncode == 0 and os.path.isfile(tmp_out) and os.path.getsize(tmp_out) > 4096:
            os.replace(tmp_out, src)
            return {"ok": True, "file": os.path.basename(src), "coverEmbedded": bool(cover_tmp)}
        return {"ok": False, "error": (res.stderr.decode("utf-8", "ignore") or "FFmpeg tag failed")[:160]}
    finally:
        for p in (tmp_out, cover_tmp):
            if p and os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass


def convert_lossless_file(filename: str, fmt: str = "alac", bitrate: str = "320k") -> dict:
    if not WEBM_CACHE.available():
        return {"ok": False, "error": "FFmpeg is required for conversion"}
    src = _resolve_lossless_file(filename)
    if not src:
        return {"ok": False, "error": "Source file not found"}
    fmt = (fmt or "alac").lower()
    base = os.path.splitext(os.path.basename(src))[0]
    if fmt == "alac":
        out_name, args = f"{base}.m4a", ["-vn", "-c:a", "alac"]
    elif fmt == "opus":
        out_name, args = f"{base}.opus", ["-vn", "-c:a", "libopus", "-b:a", "192k"]
    elif fmt == "mp3":
        br = bitrate if re.fullmatch(r"\d{2,3}k", bitrate or "") else "320k"
        out_name, args = f"{base}.mp3", ["-vn", "-c:a", "libmp3lame", "-b:a", br]
    elif fmt == "wav":
        out_name, args = f"{base}.wav", ["-vn", "-c:a", "pcm_s24le"]
    else:
        return {"ok": False, "error": "Unsupported format (use alac, opus, mp3, wav)"}

    dst = os.path.join(get_exports_dir(), out_name)
    cmd = [WEBM_CACHE._ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src] + args + [dst]
    try:
        res = _run_tracked_proc(cmd, timeout=90, capture_output=True)
    except Exception as e:
        return {"ok": False, "error": str(e)[:160]}
    if res.returncode == 0 and os.path.isfile(dst):
        return {"ok": True, "file": out_name, "path": dst, "sizeMb": round(os.path.getsize(dst) / 1048576.0, 2)}
    return {"ok": False, "error": (res.stderr.decode("utf-8", "ignore") or "Conversion failed")[:160]}


def render_offline_fx(filename: str, opts: dict) -> dict:
    """Fast offline FFmpeg FX renderer (Slowed+Reverb, Nightcore, Karaoke, Bass, AutoEQ PEQ)."""
    if not WEBM_CACHE.available():
        return {"ok": False, "error": "FFmpeg is required for Offline FX Render"}
    src = _resolve_lossless_file(filename)
    if not src:
        return {"ok": False, "error": "Source lossless file not found"}

    speed = max(0.5, min(1.8, _safe_float(opts.get("speed"), 1.0)))
    pitch_st = max(-12.0, min(12.0, _safe_float(opts.get("pitchSemitones"), 0.0)))
    reverb = bool(opts.get("reverb", False))
    karaoke = bool(opts.get("karaoke", False))
    bass_db = max(-6.0, min(12.0, _safe_float(opts.get("bassDb"), 0.0)))
    fmt = (opts.get("format") or "flac").lower()
    if fmt not in ("flac", "wav", "mp3"):
        fmt = "flac"

    filters = []
    if karaoke:
        filters.append("stereotools=mlev=0.05:slev=1.25")
    need_44k = (abs(pitch_st) > 0.05) or (abs(speed - 1.0) > 0.01 and bool(opts.get("varispeed", True)))
    # Normalize input sample rate to 44100 Hz before asetrate so 48/96 kHz FLACs keep exact pitch/speed!
    if need_44k:
        filters.append("aresample=44100")
    if abs(pitch_st) > 0.05:
        ratio = 2.0 ** (pitch_st / 12.0)
        filters.append(f"asetrate=44100*{ratio:.6f},aresample=44100")
        inv = 1.0 / ratio
        while inv < 0.5:
            filters.append("atempo=0.5"); inv /= 0.5
        while inv > 2.0:
            filters.append("atempo=2.0"); inv /= 2.0
        filters.append(f"atempo={inv:.5f}")
    if abs(speed - 1.0) > 0.01:
        if opts.get("varispeed", True):
            filters.append(f"asetrate=44100*{speed:.5f},aresample=44100")
        else:
            filters.append(f"atempo={speed:.5f}")
    if abs(bass_db) > 0.2:
        filters.append(f"bass=g={bass_db:.1f}:f=95:w=0.6")
    for b in (opts.get("peqBands") or [])[:10]:
        if isinstance(b, dict) and b.get("enabled"):
            g = max(-18.0, min(18.0, _safe_float(b.get("gainDb"), 0.0)))
            if abs(g) > 0.1:
                fc = max(20.0, min(18000.0, _safe_float(b.get("freqHz"), 1000.0)))
                q = max(0.2, min(12.0, _safe_float(b.get("q"), 1.4)))
                filters.append(f"equalizer=f={fc:.1f}:t=q:w={q:.2f}:g={g:.2f}")
    if reverb:
        filters.append("aecho=0.8:0.86:55|82|115:0.32|0.24|0.18")
    filters.append("alimiter=limit=0.95")

    base = os.path.splitext(os.path.basename(src))[0]
    suffix = "SlowedReverb" if (speed < 0.96 and reverb) else ("FX" if filters else "Copy")
    out_name = f"{base} [{suffix}].{fmt}"
    dst = os.path.join(get_exports_dir(), out_name)
    codec = ["-c:a", "flac"] if fmt == "flac" else (["-c:a", "pcm_s24le"] if fmt == "wav" else ["-c:a", "libmp3lame", "-b:a", "320k"])
    cmd = [WEBM_CACHE._ffmpeg, "-y", "-hide_banner", "-loglevel", "error", "-i", src, "-vn", "-af", ",".join(filters)] + codec + [dst]
    try:
        res = _run_tracked_proc(cmd, timeout=120, capture_output=True)
    except Exception as e:
        return {"ok": False, "error": str(e)[:160]}
    if res.returncode == 0 and os.path.isfile(dst):
        return {"ok": True, "file": out_name, "path": dst, "sizeMb": round(os.path.getsize(dst) / 1048576.0, 2)}
    return {"ok": False, "error": (res.stderr.decode("utf-8", "ignore") or "Render failed")[:160]}


# ---- Optional Local Demucs AI 4-Stem Separator ----

class DemucsManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._dir = os.path.join(get_config_dir(), "stems")
        os.makedirs(self._dir, exist_ok=True)
        self.state = {"running": False, "file": "", "status": "idle", "error": "", "outputDir": ""}

    def available(self) -> bool:
        return bool(_which_cached("demucs", ttl=60.0))

    def status(self) -> dict:
        with self._lock:
            st = dict(self.state)
        st["available"] = self.available()
        st["stemsDir"] = self._dir
        return st

    def start(self, filename: str) -> dict:
        if not self.available():
            return {"ok": False, "error": "demucs CLI not installed (run: pip install demucs)"}
        src = _resolve_lossless_file(filename)
        if not src:
            return {"ok": False, "error": "Lossless file not found"}
        with self._lock:
            if self.state["running"]:
                return {"ok": False, "error": "Demucs separation already in progress"}
            self.state = {"running": True, "file": os.path.basename(src), "status": "separating", "error": "", "outputDir": self._dir}

        def worker():
            proc = None
            try:
                cmd = ["demucs", "-n", "htdemucs", "-o", self._dir, src]
                proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, creationflags=_SUBPROC_FLAGS)
                _track_proc(proc)
                _, err_b = proc.communicate(timeout=600)
                with self._lock:
                    if proc.returncode == 0:
                        self.state.update({"running": False, "status": "done", "error": ""})
                    else:
                        self.state.update({"running": False, "status": "error", "error": (err_b or b"").decode("utf-8", "ignore")[:180]})
            except Exception as e:
                if proc is not None and proc.poll() is None:
                    try:
                        proc.kill()
                        proc.wait(timeout=3)
                    except Exception:
                        pass
                with self._lock:
                    self.state.update({"running": False, "status": "error", "error": str(e)[:160]})
            finally:
                if proc is not None:
                    _untrack_proc(proc)

        threading.Thread(target=worker, daemon=True).start()
        return {"ok": True, **self.status()}


DEMUCS = DemucsManager()


# ---- E2: Word Define/Translate & E4: Track Dossier (MusicBrainz + Wikipedia) ----

def define_word(word: str, target_lang: str = "en") -> dict:
    w = re.sub(r"[^\w\s'-]", "", (word or "").strip(), flags=re.UNICODE)[:64]
    if not w:
        return {"ok": False, "error": "Empty word"}
    out = {"ok": True, "word": w, "translation": "", "romanized": offline_romanize(w), "phonetic": "", "partOfSpeech": "", "definition": ""}
    try:
        tr, rm = _google_translate_request(w, target_lang or "en")
        out["translation"] = tr.strip()
        if rm.strip():
            out["romanized"] = rm.strip()
    except Exception:
        pass
    try:
        q = urllib.parse.quote(w.lower(), safe="")
        with _safe_urlopen(f"https://api.dictionaryapi.dev/api/v2/entries/en/{q}", exact_hosts=("api.dictionaryapi.dev",), timeout=5) as r:
            d = json.loads(r.read(512 * 1024).decode("utf-8", "ignore"))
        if isinstance(d, list) and d:
            entry = d[0]
            out["phonetic"] = entry.get("phonetic") or ""
            meanings = entry.get("meanings") or []
            if meanings:
                out["partOfSpeech"] = meanings[0].get("partOfSpeech") or ""
                defs = meanings[0].get("definitions") or []
                if defs:
                    out["definition"] = defs[0].get("definition") or ""
    except Exception:
        pass
    return out


def fetch_track_dossier(artist: str, title: str) -> dict:
    a = (artist or "").split(",")[0].strip()
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]", "", title or "").strip()
    a_esc = a.replace("\\", "\\\\").replace('"', '\\"')
    t_esc = t.replace("\\", "\\\\").replace('"', '\\"')
    out = {
        "ok": True, "artist": a, "title": t, "releaseDate": "", "isrc": "", "label": "",
        "credits": [], "tags": [], "summary": "",
        "links": {
            "whoSampled": "https://www.whosampled.com/search/?q=" + urllib.parse.quote(f"{a} {t}".strip()),
            "genius": "https://genius.com/search?q=" + urllib.parse.quote(f"{a} {t}".strip()),
            "musicBrainz": "https://musicbrainz.org/search?type=recording&query=" + urllib.parse.quote(f"{a} {t}".strip()),
        },
    }
    mb_headers = {"User-Agent": f"TaurusSuite/{TAURUS_VERSION} (https://github.com/ChampagneLuk/Taurus-Suite)"}
    try:
        q = urllib.parse.urlencode({"query": f'recording:"{t_esc}" AND artist:"{a_esc}"', "fmt": "json", "limit": "1"})
        with _safe_urlopen(f"https://musicbrainz.org/ws/2/recording/?{q}", exact_hosts=("musicbrainz.org",), timeout=6, headers=mb_headers) as r:
            rec_data = json.loads(r.read(512 * 1024).decode("utf-8", "ignore"))
        recs = rec_data.get("recordings") or []
        if recs:
            rec = recs[0]
            rid = rec.get("id") or ""
            out["releaseDate"] = rec.get("first-release-date") or ""
            out["tags"] = [tg.get("name") for tg in (rec.get("tags") or [])[:6] if tg.get("name")]
            if rid and re.fullmatch(r"[0-9a-fA-F-]+", rid):
                with _safe_urlopen(
                    f"https://musicbrainz.org/ws/2/recording/{rid}?inc=artist-rels+work-rels+isrcs+releases&fmt=json",
                    exact_hosts=("musicbrainz.org",), timeout=6, headers=mb_headers,
                ) as r2:
                    det = json.loads(r2.read(512 * 1024).decode("utf-8", "ignore"))
                isrcs = det.get("isrcs") or []
                if isrcs:
                    out["isrc"] = isrcs[0]
                seen_cr = set()
                for rel in (det.get("relations") or [])[:16]:
                    role = rel.get("type") or ""
                    aname = (rel.get("artist") or {}).get("name") or ""
                    if role and aname and (role, aname) not in seen_cr:
                        seen_cr.add((role, aname))
                        out["credits"].append({"role": role.title(), "name": aname})
    except Exception:
        pass
    try:
        wq = urllib.parse.quote(f"{t} ({a} song)".replace(" ", "_"), safe="")
        for slug in (wq, urllib.parse.quote(f"{t} (song)".replace(" ", "_"), safe=""), urllib.parse.quote(a.replace(" ", "_"), safe="")):
            if not slug:
                continue
            try:
                with _safe_urlopen(
                    f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}",
                    exact_hosts=("en.wikipedia.org",), timeout=4, headers=mb_headers,
                ) as r:
                    wd = json.loads(r.read(512 * 1024).decode("utf-8", "ignore"))
                if wd.get("type") == "standard" and wd.get("extract"):
                    out["summary"] = wd["extract"][:420]
                    break
            except Exception:
                continue
    except Exception:
        pass
    return out


# ---- F6: Multi-Platform Native Scrobbler (Last.fm / ListenBrainz / Libre.fm + Offline Retry Queue) ----

class ScrobbleManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._cfg_path = os.path.join(get_config_dir(), "scrobble.json")
        self._queue_path = os.path.join(get_config_dir(), "scrobble_queue.json")
        self.cfg = {
            "enabled": False,
            "lastfmEnabled": False, "lastfmApiKey": "", "lastfmApiSecret": "", "lastfmSessionKey": "", "lastfmUser": "",
            "lbEnabled": False, "lbToken": "",
            "librefmEnabled": False, "librefmSessionKey": "", "librefmUser": "",
        }
        self.queue = []
        self.last_status = {"ok": True, "detail": "Idle", "totalSubmitted": 0}
        self._load()

    def _load(self):
        try:
            if os.path.isfile(self._cfg_path):
                with open(self._cfg_path, "r", encoding="utf-8") as f:
                    raw = json.load(f)
                for k in ("enabled", "lastfmEnabled", "lastfmUser", "lbEnabled", "librefmEnabled", "librefmUser"):
                    if k in raw:
                        self.cfg[k] = raw[k]
                for sk in ("lastfmApiKey", "lastfmApiSecret", "lastfmSessionKey", "lbToken", "librefmSessionKey"):
                    if sk + "_enc" in raw:
                        self.cfg[sk] = unprotect_secret_str(raw[sk + "_enc"])
        except Exception:
            pass
        try:
            if os.path.isfile(self._queue_path):
                with open(self._queue_path, "r", encoding="utf-8") as f:
                    q = json.load(f)
                if isinstance(q, list):
                    self.queue = q[-200:]
        except Exception:
            pass

    def _save(self):
        out = {k: self.cfg[k] for k in ("enabled", "lastfmEnabled", "lastfmUser", "lbEnabled", "librefmEnabled", "librefmUser")}
        for sk in ("lastfmApiKey", "lastfmApiSecret", "lastfmSessionKey", "lbToken", "librefmSessionKey"):
            out[sk + "_enc"] = protect_secret_str(self.cfg.get(sk) or "")
        _write_json_atomic(self._cfg_path, out, private=True)

    def _save_queue(self):
        _write_json_atomic(self._queue_path, self.queue[-200:])

    def snapshot(self) -> dict:
        with self._lock:
            return {
                "enabled": self.cfg["enabled"],
                "lastfmEnabled": self.cfg["lastfmEnabled"],
                "lastfmUser": self.cfg["lastfmUser"],
                "lastfmConfigured": bool(self.cfg["lastfmApiKey"] and self.cfg["lastfmSessionKey"]),
                "lbEnabled": self.cfg["lbEnabled"],
                "lbConfigured": bool(self.cfg["lbToken"]),
                "librefmEnabled": self.cfg["librefmEnabled"],
                "librefmUser": self.cfg["librefmUser"],
                "librefmConfigured": bool(self.cfg["librefmSessionKey"]),
                "queuedCount": len(self.queue),
                "last": dict(self.last_status),
            }

    @staticmethod
    def _lfm_sign(params: dict, secret: str) -> str:
        sig_src = "".join(f"{k}{params[k]}" for k in sorted(params.keys()) if k != "format") + secret
        return hashlib.md5(sig_src.encode("utf-8")).hexdigest()

    def _lfm_post(self, endpoint: str, params: dict, secret: str):
        import urllib.request

        p = dict(params)
        p["api_sig"] = self._lfm_sign(p, secret)
        p["format"] = "json"
        req = urllib.request.Request(endpoint, data=urllib.parse.urlencode(p).encode("utf-8"), headers={"User-Agent": SAFARI_UA})
        with _safe_urlopen(req, exact_hosts=("ws.audioscrobbler.com", "libre.fm"), timeout=8) as r:
            return json.loads(r.read(512 * 1024).decode("utf-8", "ignore"))

    def configure(self, data: dict) -> dict:
        lfm_auth = None
        with self._lock:
            for bk in ("enabled", "lastfmEnabled", "lbEnabled", "librefmEnabled"):
                if bk in data:
                    self.cfg[bk] = bool(data[bk])
            for tk in ("lastfmApiKey", "lastfmApiSecret", "lastfmSessionKey", "lastfmUser", "lbToken", "librefmSessionKey", "librefmUser"):
                if tk in data and data[tk] is not None and str(data[tk]).strip() != "":
                    self.cfg[tk] = str(data[tk]).strip()
            lfm_pw = str(data.get("lastfmPassword") or "")
            if self.cfg["lastfmUser"] and lfm_pw and self.cfg["lastfmApiKey"] and self.cfg["lastfmApiSecret"]:
                lfm_auth = (self.cfg["lastfmUser"], lfm_pw, self.cfg["lastfmApiKey"], self.cfg["lastfmApiSecret"])
            if lfm_auth is None:
                self._save()

        # Perform network mobile auth OUTSIDE self._lock so concurrent polls and snapshot() never deadlock!
        if lfm_auth is not None:
            lfm_user, lfm_pw, lfm_key, lfm_secret = lfm_auth
            try:
                res = self._lfm_post(
                    "https://ws.audioscrobbler.com/2.0/",
                    {"method": "auth.getMobileSession", "username": lfm_user,
                     "password": lfm_pw, "api_key": lfm_key},
                    lfm_secret,
                )
                sk = (res.get("session") or {}).get("key") or ""
                if sk:
                    with self._lock:
                        self.cfg["lastfmSessionKey"] = sk
                        self.last_status = {"ok": True, "detail": "Last.fm authenticated", "totalSubmitted": self.last_status["totalSubmitted"]}
                        self._save()
                else:
                    return {"ok": False, "error": res.get("message") or "Last.fm auth failed", **self.snapshot()}
            except Exception as e:
                return {"ok": False, "error": f"Last.fm auth error: {e}", **self.snapshot()}
        return {"ok": True, **self.snapshot()}

    def _send_one(self, item: dict, is_now_playing: bool) -> bool:
        import urllib.request

        with self._lock:
            c = dict(self.cfg)
        if not c["enabled"]:
            return True
        any_target = False
        all_ok = True
        artist, track, album = item["artist"], item["track"], item.get("album", "")
        ts = int(item.get("ts") or time.time())

        if c["lastfmEnabled"] and c["lastfmApiKey"] and c["lastfmApiSecret"] and c["lastfmSessionKey"]:
            any_target = True
            try:
                p = {"method": "track.updateNowPlaying" if is_now_playing else "track.scrobble",
                     "api_key": c["lastfmApiKey"], "sk": c["lastfmSessionKey"], "artist": artist, "track": track}
                if album:
                    p["album"] = album
                if not is_now_playing:
                    p["timestamp"] = str(ts)
                res = self._lfm_post("https://ws.audioscrobbler.com/2.0/", p, c["lastfmApiSecret"])
                if "error" in res:
                    all_ok = False
            except Exception:
                all_ok = False

        if c["lbEnabled"] and c["lbToken"]:
            any_target = True
            try:
                meta = {"artist_name": artist, "track_name": track}
                if album:
                    meta["release_name"] = album
                pl = {"track_metadata": meta}
                if not is_now_playing:
                    pl["listened_at"] = ts
                body = json.dumps({"listen_type": "playing_now" if is_now_playing else "single", "payload": [pl]}).encode("utf-8")
                req = urllib.request.Request(
                    "https://api.listenbrainz.org/1/submit-listens",
                    data=body,
                    headers={"Authorization": f"Token {c['lbToken']}", "Content-Type": "application/json", "User-Agent": SAFARI_UA},
                )
                with _safe_urlopen(req, exact_hosts=("api.listenbrainz.org",), timeout=8) as r:
                    if r.status >= 300:
                        all_ok = False
            except Exception:
                all_ok = False

        if c["librefmEnabled"] and c["librefmSessionKey"]:
            any_target = True
            try:
                p = {"method": "track.updateNowPlaying" if is_now_playing else "track.scrobble",
                     "api_key": "taurussuite000000000000000000000", "sk": c["librefmSessionKey"], "artist": artist, "track": track}
                if album:
                    p["album"] = album
                if not is_now_playing:
                    p["timestamp"] = str(ts)
                self._lfm_post("https://libre.fm/2.0/", p, "taurussuitesecret000000000000000")
            except Exception:
                all_ok = False
        return (not any_target) or all_ok

    def now_playing(self, artist: str, track: str, album: str = ""):
        if not artist or not track:
            return
        threading.Thread(target=self._send_one, args=({"artist": artist, "track": track, "album": album}, True), daemon=True).start()

    def _submit_sync(self, item: dict):
        ok = self._send_one(item, False)
        if not ok:
            with self._lock:
                self.queue.append(item)
                self.queue = self.queue[-200:]
                self._save_queue()
                self.last_status["ok"] = False
                self.last_status["detail"] = f"Offline — queued ({len(self.queue)} pending)"
            return

        # Drain offline queue OUTSIDE self._lock so _send_one() never re-enters self._lock!
        with self._lock:
            self.last_status["totalSubmitted"] += 1
            self.last_status["ok"] = True
            self.last_status["detail"] = f"Scrobbled: {item['artist']} - {item['track']}"
            pending = list(self.queue)
            self.queue = []
            if pending:
                self._save_queue()

        if pending:
            rem = []
            flushed = 0
            for qitem in pending:
                if self._send_one(qitem, False):
                    flushed += 1
                else:
                    rem.append(qitem)
            with self._lock:
                self.last_status["totalSubmitted"] += flushed
                if rem:
                    self.queue = (rem + self.queue)[-200:]
                self._save_queue()

    def submit(self, artist: str, track: str, album: str = "", ts: int = 0):
        if not artist or not track:
            return
        item = {"artist": artist, "track": track, "album": album, "ts": int(ts or time.time())}
        threading.Thread(target=self._submit_sync, args=(item,), daemon=True).start()


SCROBBLER = ScrobbleManager()


# ---- H2: Listen Together Outside LAN (Cloudflare Quick Tunnel) ----

class CloudflareTunnelManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._op_lock = threading.Lock()
        self._proc = None
        self._url = ""
        self._error = ""
        self._bin_dir = os.path.join(get_config_dir(), "bin")
        os.makedirs(self._bin_dir, exist_ok=True)

    def _local_bin_path(self) -> str:
        return os.path.join(self._bin_dir, "cloudflared.exe" if os.name == "nt" else "cloudflared")

    def _find_cloudflared(self) -> str:
        local_exe = self._local_bin_path()
        if os.path.isfile(local_exe) and os.path.getsize(local_exe) > 1_000_000:
            return local_exe
        p = _which_cached("cloudflared", ttl=60.0)
        if p:
            return p
        for c in (
            os.path.join(os.environ.get("LOCALAPPDATA", ""), "Microsoft", "WinGet", "Links", "cloudflared.exe"),
            r"C:\Program Files (x86)\cloudflared\cloudflared.exe",
            r"C:\Program Files\cloudflared\cloudflared.exe",
            "/opt/homebrew/bin/cloudflared",
            "/usr/local/bin/cloudflared",
        ):
            if c and os.path.isfile(c):
                return c
        return ""

    def _ensure_cloudflared(self):
        exe = self._find_cloudflared()
        if exe:
            return exe, ""
        dst = self._local_bin_path()
        tmp = f"{dst}.{os.getpid()}.tmp"
        tgz = f"{dst}.{os.getpid()}.tgz"
        gh_hdrs = {"User-Agent": f"TaurusSuite/{TAURUS_VERSION}"}
        gh_hosts = (".github.com", ".githubusercontent.com")
        try:
            if os.name == "nt":
                url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
                with _safe_urlopen(url, allowed_suffixes=gh_hosts, timeout=45, headers=gh_hdrs) as resp, open(tmp, "wb") as out:
                    shutil.copyfileobj(resp, out, length=131072)
                if os.path.getsize(tmp) < 1_000_000:
                    return "", "Downloaded cloudflared binary was incomplete."
                os.replace(tmp, dst)
                return dst, ""
            elif sys.platform == "darwin":
                import tarfile
                arch = "arm64" if platform.machine().lower() in ("arm64", "aarch64") else "amd64"
                url = f"https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-{arch}.tgz"
                with _safe_urlopen(url, allowed_suffixes=gh_hosts, timeout=45, headers=gh_hdrs) as resp, open(tgz, "wb") as out:
                    shutil.copyfileobj(resp, out, length=131072)
                with tarfile.open(tgz, "r:gz") as tf:
                    for m in tf.getmembers():
                        if os.path.basename(m.name) == "cloudflared":
                            fsrc = tf.extractfile(m)
                            if fsrc:
                                with open(tmp, "wb") as out:
                                    shutil.copyfileobj(fsrc, out)
                                os.chmod(tmp, 0o755)
                                os.replace(tmp, dst)
                                break
                if os.path.isfile(dst):
                    return dst, ""
                return "", "Failed to extract cloudflared for macOS."
        except Exception as e:
            return "", f"Could not auto-download cloudflared: {str(e)[:120]}"
        finally:
            for p in (tmp, tgz):
                if os.path.exists(p):
                    try:
                        os.remove(p)
                    except OSError:
                        pass
        return "", "Install cloudflared to share outside LAN."

    def status(self) -> dict:
        with self._lock:
            running = self._proc is not None and self._proc.poll() is None
            if not running:
                self._url = ""
            url = self._url
            err = self._error
        return {"running": running, "url": url, "error": err, "available": bool(self._find_cloudflared())}

    def _stop_unlocked(self):
        with self._lock:
            proc = self._proc
            self._proc = None
            self._url = ""
        if proc is not None:
            _untrack_proc(proc)
            try:
                if proc.poll() is None:
                    proc.terminate()
                    proc.wait(timeout=3)
            except Exception:
                try:
                    proc.kill()
                    proc.wait(timeout=2)
                except Exception:
                    pass
            try:
                if proc.stdout:
                    proc.stdout.close()
            except Exception:
                pass

    def start(self) -> dict:
        with self._op_lock:
            exe, dl_err = self._ensure_cloudflared()
            if not exe:
                with self._lock:
                    self._error = dl_err
                return {"ok": False, "error": dl_err, **self.status()}
            self._stop_unlocked()
            # Use --protocol http2 so ISP/router UDP/QUIC blocks never break Quick Tunnels or drop live PCM streams.
            cmd = [exe, "tunnel", "--url", "http://127.0.0.1:49732", "--protocol", "http2", "--no-autoupdate"]
            try:
                proc = subprocess.Popen(
                    cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                    text=True, encoding="utf-8", errors="replace", creationflags=_SUBPROC_FLAGS,
                )
                _track_proc(proc)
                with self._lock:
                    self._proc = proc
                    self._url = ""
                    self._error = ""

                found_ev = threading.Event()
                ready_ev = threading.Event()
                last_err_lines = []

                def reader():
                    try:
                        for ln in proc.stdout:
                            s = ln.strip()
                            if s:
                                last_err_lines.append(s)
                                if len(last_err_lines) > 8:
                                    last_err_lines.pop(0)
                            m = re.search(r"https://[a-z0-9-]+\.trycloudflare\.com", ln)
                            if m:
                                with self._lock:
                                    self._url = m.group(0)
                                found_ev.set()
                            if "Registered tunnel connection" in ln:
                                ready_ev.set()
                    except Exception:
                        pass

                threading.Thread(target=reader, daemon=True).start()
                found_ev.wait(timeout=22.0)
                st = self.status()
                if st["url"]:
                    # Wait for edge registration + DNS propagation so the first browser click never hits Windows negative DNS caching.
                    ready_ev.wait(timeout=8.0)
                    time.sleep(2.0)
                    st = self.status()
                    if st["running"] and st["url"]:
                        return {"ok": True, **st}
                tail = " | ".join(last_err_lines[-2:])[:160]
                err_msg = f"Cloudflare Quick Tunnel failed: {tail}" if tail else "Timed out waiting for Cloudflare Quick Tunnel URL"
                self._stop_unlocked()
                with self._lock:
                    self._error = err_msg
                return {"ok": False, "error": err_msg, **self.status()}
            except Exception as e:
                self._stop_unlocked()
                return {"ok": False, "error": str(e)[:140], **self.status()}

    def stop(self) -> dict:
        with self._op_lock:
            self._stop_unlocked()
        return {"ok": True, **self.status()}


TUNNEL = CloudflareTunnelManager()


# ---- 1-Click In-Panel GitHub Auto-Updater ----

def check_github_update() -> dict:
    try:
        hdrs = {"User-Agent": f"TaurusSuite/{TAURUS_VERSION}", "Accept": "application/vnd.github+json"}
        with _safe_urlopen(
            "https://api.github.com/repos/ChampagneLuk/Taurus-Suite/releases/latest",
            exact_hosts=("api.github.com",), timeout=7, headers=hdrs,
        ) as r:
            rel = json.loads(r.read(512 * 1024).decode("utf-8", "ignore"))
        tag = str(rel.get("tag_name") or "").lstrip("vV")
        cur_t = tuple(int(x) for x in re.findall(r"\d+", TAURUS_VERSION)[:3])
        rem_t = tuple(int(x) for x in re.findall(r"\d+", tag)[:3])
        has_upd = bool(rem_t and rem_t > cur_t)
        return {
            "ok": True,
            "currentVersion": TAURUS_VERSION,
            "latestVersion": tag or TAURUS_VERSION,
            "updateAvailable": has_upd,
            "releaseUrl": rel.get("html_url") or "https://github.com/ChampagneLuk/Taurus-Suite/releases",
            "notes": (rel.get("body") or "")[:400],
        }
    except Exception as e:
        return {"ok": False, "currentVersion": TAURUS_VERSION, "error": str(e)[:140]}


def apply_github_update() -> dict:
    updated = []
    targets = [
        ("https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/scripts/soulseek_helper.py",
         os.path.join(get_config_dir(), "soulseek_helper.py"), "py"),
    ]
    sp_ext = os.path.join(os.environ.get("APPDATA") or os.path.expanduser("~/.config"), "spicetify", "Extensions", "taurus-suite.js")
    if os.path.isdir(os.path.dirname(sp_ext)):
        targets.append(("https://raw.githubusercontent.com/ChampagneLuk/Taurus-Suite/main/dist/taurus-suite.js", sp_ext, "js"))
    hdrs = {"User-Agent": f"TaurusSuite/{TAURUS_VERSION}"}
    for url, dst, kind in targets:
        tmp = f"{dst}.{os.getpid()}.upd"
        try:
            with _safe_urlopen(url, exact_hosts=("raw.githubusercontent.com",), timeout=12, headers=hdrs) as r:
                raw = r.read(4 * 1024 * 1024)
            if len(raw) < 2048:
                continue
            # Validate syntax/shape before overwriting local runtime files!
            text = raw.decode("utf-8")
            if kind == "py":
                compile(text, dst, "exec")
            elif kind == "js" and "mount();" not in text:
                raise ValueError("Downloaded JS bundle failed integrity check")
            with open(tmp, "wb") as f:
                f.write(raw)
            os.replace(tmp, dst)
            updated.append(os.path.basename(dst))
        except Exception as e:
            return {"ok": False, "error": f"Update failed for {os.path.basename(dst)}: {e}"}
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
    return {"ok": True, "updated": updated, "message": "Updated files cleanly. Restart Spotify to apply."}


# ---- Universal Playlist Importer (Apple Music / Deezer / YouTube / SoundCloud / Plain Text) ----

_IMPORT_ALLOWED_HOSTS = ("music.apple.com", "deezer.com", "www.deezer.com", "api.deezer.com",
                         "youtube.com", "www.youtube.com", "music.youtube.com", "soundcloud.com", "www.soundcloud.com")


def parse_universal_playlist(url: str = "", raw_text: str = "") -> dict:
    tracks = []
    if raw_text:
        for ln in raw_text.splitlines():
            s = re.sub(r"^\s*\d+[\.\)]\s*", "", ln).strip()
            if not s or len(s) < 3:
                continue
            if " - " in s:
                a, t = s.split(" - ", 1)
                tracks.append({"artist": a.strip(), "title": t.strip()})
            elif " — " in s:
                a, t = s.split(" — ", 1)
                tracks.append({"artist": a.strip(), "title": t.strip()})
            else:
                tracks.append({"artist": "", "title": s})
            if len(tracks) >= 200:
                break
        return {"ok": True, "source": "text", "tracks": tracks}

    u = urllib.parse.urlparse((url or "").strip())
    host = (u.hostname or "").lower()
    if u.scheme != "https" or host not in _IMPORT_ALLOWED_HOSTS:
        return {"ok": False, "error": "Supported URLs: Apple Music, Deezer, YouTube, SoundCloud (HTTPS)"}

    try:
        # Deezer public playlist API
        dm = re.search(r"deezer\.com/(?:[a-z]{2}/)?playlist/(\d+)", url)
        if dm:
            with _safe_urlopen(
                f"https://api.deezer.com/playlist/{dm.group(1)}/tracks?limit=100",
                exact_hosts=("api.deezer.com",), timeout=8,
            ) as r:
                d = json.loads(r.read(1024 * 1024).decode("utf-8", "ignore"))
            for item in (d.get("data") or []):
                tracks.append({"artist": (item.get("artist") or {}).get("name") or "", "title": item.get("title") or ""})
            return {"ok": True, "source": "Deezer", "tracks": tracks}

        # Apple Music / YouTube / SoundCloud HTML JSON-LD & embedded JSON scraping (redirect-validated!)
        with _safe_urlopen(url, exact_hosts=_IMPORT_ALLOWED_HOSTS, timeout=10) as r:
            html = r.read(2 * 1024 * 1024).decode("utf-8", "ignore")

        for m in re.finditer(r'<script[^>]+type="application/ld\+json"[^>]*>(.*?)</script>', html, re.S | re.I):
            try:
                ld = json.loads(m.group(1))
                objs = ld if isinstance(ld, list) else [ld]
                for obj in objs:
                    for tr in (obj.get("track") or []):
                        if isinstance(tr, dict) and tr.get("name"):
                            by = tr.get("byArtist") or {}
                            aname = by[0].get("name") if isinstance(by, list) and by else (by.get("name") if isinstance(by, dict) else "")
                            tracks.append({"artist": aname or "", "title": str(tr["name"])})
            except Exception:
                continue

        if not tracks and "youtube" in host:
            for m in re.finditer(r'"playlistVideoRenderer":\{"videoId":"[^"]+","thumbnail":.*?"title":\{"runs":\[\{"text":"([^"]+)"\}\]', html):
                raw_t = m.group(1).replace("\\u0026", "&")
                if " - " in raw_t:
                    a, t = raw_t.split(" - ", 1)
                    tracks.append({"artist": a.strip(), "title": t.strip()})
                else:
                    tracks.append({"artist": "", "title": raw_t.strip()})
                if len(tracks) >= 150:
                    break

        if not tracks and "soundcloud" in host:
            for m in re.finditer(r'itemprop="url"[^>]+href="/([^/"]+)/([^/"]+)"[^>]*>([^<]+)<', html):
                tracks.append({"artist": m.group(1).replace("-", " ").title(), "title": m.group(3).strip()})
                if len(tracks) >= 150:
                    break

        return {"ok": len(tracks) > 0, "source": host, "tracks": tracks, "error": "" if tracks else "No public tracks found on URL"}
    except Exception as e:
        return {"ok": False, "error": str(e)[:160], "tracks": []}


# ---- L1: Custom Local Cover Art & Animated Artwork Overrides ----

class CustomArtworkStore:
    def __init__(self):
        self._lock = threading.Lock()
        self._dir = os.path.join(get_config_dir(), "custom_art")
        self._idx_path = os.path.join(self._dir, "index.json")
        os.makedirs(self._dir, exist_ok=True)
        self._index = {}
        self._loaded = False

    def _ensure_loaded(self):
        with self._lock:
            if self._loaded:
                return
            self._loaded = True
            try:
                if os.path.isfile(self._idx_path):
                    with open(self._idx_path, "r", encoding="utf-8") as f:
                        raw = json.load(f)
                    if isinstance(raw, dict):
                        self._index = raw
            except Exception:
                pass

    def list_all(self) -> dict:
        self._ensure_loaded()
        port = ACTIVE_PORT
        with self._lock:
            out = {}
            for k, v in self._index.items():
                out[k] = {
                    "id": v["id"], "mime": v["mime"], "isVideo": v["mime"].startswith("video/"),
                    "url": f"http://127.0.0.1:{port}/artwork/custom-file?id={v['id']}",
                }
            return out

    def save(self, track_key: str, data_b64: str, mime: str = "image/jpeg") -> dict:
        self._ensure_loaded()
        key = (track_key or "").strip()[:128]
        if not key or not data_b64:
            return {"ok": False, "error": "trackKey and dataBase64 required"}
        allowed_mimes = {
            "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
            "image/gif": ".gif", "video/webm": ".webm", "video/mp4": ".mp4",
        }
        ext = allowed_mimes.get(mime.lower())
        if not ext:
            return {"ok": False, "error": "Unsupported media type"}
        try:
            raw = base64.b64decode(data_b64.split(",", 1)[-1])
        except Exception:
            return {"ok": False, "error": "Invalid base64 payload"}
        if len(raw) == 0 or len(raw) > 12 * 1024 * 1024:
            return {"ok": False, "error": "File size must be between 1 B and 12 MB"}
        fid = hashlib.sha1(key.encode("utf-8")).hexdigest()[:16] + ext
        dst = os.path.join(self._dir, fid)
        tmp = f"{dst}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            with open(tmp, "wb") as f:
                f.write(raw)
            os.replace(tmp, dst)
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass
        old_id = ""
        with self._lock:
            prev = self._index.get(key)
            if prev and prev.get("id") and prev["id"] != fid:
                old_id = prev["id"]
            self._index[key] = {"id": fid, "mime": mime.lower()}
            _write_json_atomic(self._idx_path, self._index)
        if old_id:
            old_fp = os.path.join(self._dir, old_id)
            if os.path.isfile(old_fp):
                try:
                    os.remove(old_fp)
                except OSError:
                    pass
        return {"ok": True, "id": fid, "url": f"http://127.0.0.1:{ACTIVE_PORT}/artwork/custom-file?id={fid}", "items": self.list_all()}

    def delete(self, track_key: str) -> dict:
        self._ensure_loaded()
        with self._lock:
            entry = self._index.pop((track_key or "").strip(), None)
            _write_json_atomic(self._idx_path, self._index)
        if entry:
            fp = os.path.join(self._dir, entry["id"])
            if os.path.isfile(fp):
                try:
                    os.remove(fp)
                except OSError:
                    pass
        return {"ok": True, "items": self.list_all()}

    def resolve_file(self, fid: str):
        if not fid or not re.fullmatch(r"[0-9a-f]{16}\.(jpg|png|webp|gif|webm|mp4)", fid):
            return "", ""
        fp = os.path.join(self._dir, fid)
        if not os.path.isfile(fp):
            return "", ""
        ext_map = {".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
                   ".gif": "image/gif", ".webm": "video/webm", ".mp4": "video/mp4"}
        return fp, ext_map.get(os.path.splitext(fid)[1].lower(), "application/octet-stream")


CUSTOM_ART = CustomArtworkStore()


# ---- N2: Custom HRIR .wav / .sofa Importer ----

def import_hrir_file(name: str, data_b64: str) -> dict:
    raw_name = os.path.basename((name or "").strip())
    if not raw_name or not data_b64:
        return {"ok": False, "error": "Filename and dataBase64 required"}
    low = raw_name.lower()
    if not (low.endswith(".wav") or low.endswith(".sofa")):
        return {"ok": False, "error": "Only .wav and .sofa HRIR files are supported"}
    try:
        raw = base64.b64decode(data_b64.split(",", 1)[-1])
    except Exception:
        return {"ok": False, "error": "Invalid base64 data"}
    if len(raw) < 44 or len(raw) > 24 * 1024 * 1024:
        return {"ok": False, "error": "HRIR file size out of range (44 B..24 MB)"}

    clean_stem = re.sub(r"[^A-Za-z0-9._ -]+", "_", os.path.splitext(raw_name)[0]).strip(" .")[:80] or "Custom-HRIR"
    if clean_stem.split(".", 1)[0].upper() in _WIN_RESERVED_NAMES:
        clean_stem = "_" + clean_stem
    dst = os.path.join(get_ir_dir(), f"{clean_stem}.wav")

    if low.endswith(".wav"):
        if not (raw[:4] == b"RIFF" and raw[8:12] == b"WAVE"):
            return {"ok": False, "error": "Invalid RIFF/WAVE header"}
        tmp = f"{dst}.{os.getpid()}.{threading.get_ident()}.tmp"
        try:
            with open(tmp, "wb") as f:
                f.write(raw)
            os.replace(tmp, dst)
            return {"ok": True, "file": os.path.basename(dst)}
        finally:
            if os.path.exists(tmp):
                try:
                    os.remove(tmp)
                except OSError:
                    pass

    # .sofa conversion via FFmpeg sofalizer impulse extraction (renders a Dirac delta impulse through the SOFA file!)
    if not WEBM_CACHE.available():
        return {"ok": False, "error": "FFmpeg is required to convert .sofa files to HRIR .wav"}
    sofa_tmp = os.path.join(get_ir_dir(), f".{os.getpid()}.{threading.get_ident()}.tmp.sofa")
    wav_tmp = f"{dst}.{os.getpid()}.{threading.get_ident()}.tmp.wav"
    try:
        with open(sofa_tmp, "wb") as f:
            f.write(raw)
        esc_sofa = sofa_tmp.replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
        cmd = [
            WEBM_CACHE._ffmpeg, "-y", "-hide_banner", "-loglevel", "error",
            "-f", "lavfi", "-i", "aevalsrc=if(eq(n\\,0)\\,0.9\\,0)|if(eq(n\\,0)\\,0.9\\,0):s=48000:d=0.15",
            "-af", f"sofalizer=sofa='{esc_sofa}':type=freq",
            "-c:a", "pcm_s16le", wav_tmp,
        ]
        res = _run_tracked_proc(cmd, timeout=30, capture_output=True)
        if res.returncode == 0 and os.path.isfile(wav_tmp) and os.path.getsize(wav_tmp) > 100:
            os.replace(wav_tmp, dst)
            return {"ok": True, "file": os.path.basename(dst), "convertedFromSofa": True}
        return {"ok": False, "error": "FFmpeg sofalizer failed on this .sofa file (export frontal stereo HRIR .wav instead)"}
    finally:
        for p in (sofa_tmp, wav_tmp):
            if os.path.exists(p):
                try:
                    os.remove(p)
                except OSError:
                    pass


# ---- D4: PC Sleep & O4: 1-Click Auto-Repair ----

def trigger_pc_sleep() -> dict:
    try:
        if os.name == "nt":
            ctypes.windll.powrprof.SetSuspendState(False, False, False)
            return {"ok": True, "message": "System sleep requested"}
        if sys.platform == "darwin":
            subprocess.Popen(["pmset", "sleepnow"])
            return {"ok": True, "message": "macOS sleep requested"}
        return {"ok": False, "error": "Sleep not supported on this OS"}
    except Exception as e:
        return {"ok": False, "error": str(e)[:120]}


def run_auto_repair() -> dict:
    actions = []
    cfg_dir = get_config_dir()
    safe_flag = os.path.join(cfg_dir, "safe_mode.flag")
    if os.path.isfile(safe_flag):
        try:
            os.remove(safe_flag)
            actions.append("Cleared safe_mode.flag")
        except OSError:
            pass
    cfg_file = os.path.join(cfg_dir, "config.json")
    if os.path.isfile(cfg_file):
        try:
            with open(cfg_file, "r", encoding="utf-8") as f:
                json.load(f)
            actions.append("Verified config.json valid JSON")
        except Exception:
            bak = cfg_file + ".corrupt.bak"
            try:
                os.replace(cfg_file, bak)
                actions.append("Backed up corrupt config.json -> config.json.corrupt.bak")
            except OSError:
                pass
    # Clean orphaned temporary/partial files across all working directories
    cleaned = 0
    temp_suffixes = (".tmp", ".part", ".upd", ".cut", ".tmp.webm", ".stream.webm", ".tmp.png", ".tmp.sofa", ".tmp.wav", ".cover.jpg")
    for sub in (cfg_dir, get_lossless_dir(), get_ir_dir(), os.path.join(cfg_dir, "custom_art"),
                os.path.join(cfg_dir, "motion_webm"), os.path.join(cfg_dir, "motion_hud")):
        if not os.path.isdir(sub):
            continue
        for fn in os.listdir(sub):
            if fn.endswith(temp_suffixes):
                try:
                    os.remove(os.path.join(sub, fn))
                    cleaned += 1
                except OSError:
                    pass
    if cleaned:
        actions.append(f"Removed {cleaned} stale temp/partial file(s)")
    # Ensure at least one HRIR exists
    ir_dir = get_ir_dir()
    if not any(fn.lower().endswith(".wav") for fn in os.listdir(ir_dir)):
        actions.append("IR directory empty — run gen_hrir.py or import .wav/.sofa")
    return {"ok": True, "actions": actions or ["All Taurus configuration files healthy"]}


# ---- Download Manager (+ Batch Playlist Queue + C1 Anti-Fake-FLAC Gate) ----

class DownloadManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._pause_cv = threading.Condition(self._lock)
        # Single session lock ensures single download and batch queue never log into Soulseek simultaneously.
        self._session_lock = threading.Lock()
        self._active_cancel = threading.Event()
        self._thread = None
        self._queue_thread = None
        self._queue_paused = False
        self._queue_items = []
        self._queue_total = 0
        self._queue_done = 0
        self._queue_failed = 0
        self._queue_max_gb = 0.0
        self.reject_fake_flac = True
        self.job = {
            "state": "idle",
            "track": "",
            "file": "",
            "progress": 0.0,
            "detail": "",
            "error": "",
            "bytesDone": 0,
            "bytesTotal": 0,
            "spectral": None,
        }

    def snapshot(self):
        user, configured = cached_credential_summary()
        ds = disk_space_stats()
        with self._lock:
            return {
                "version": TAURUS_VERSION,
                "configured": configured,
                "username": user,
                "rejectFakeFlac": self.reject_fake_flac,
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
                "scrobble": SCROBBLER.snapshot(),
                "tunnel": TUNNEL.status(),
                "demucs": DEMUCS.status(),
            }

    def _set_job(self, **kw):
        with self._lock:
            self.job.update(kw)

    def cancel(self):
        with self._lock:
            self._active_cancel.set()
            if self.job["state"] in ("searching", "queued", "downloading"):
                self.job["state"] = "cancelled"
                self.job["detail"] = "Cancelled by user"
            self._pause_cv.notify_all()

    def pause_queue(self):
        with self._lock:
            self._queue_paused = True
            self._pause_cv.notify_all()

    def resume_queue(self):
        with self._lock:
            self._queue_paused = False
            self._pause_cv.notify_all()

    def clear_queue(self):
        with self._lock:
            self._queue_items.clear()
            self._queue_total = 0
            self._queue_done = 0
            self._queue_failed = 0
            self._queue_paused = False
            self._active_cancel.set()
            self._pause_cv.notify_all()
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
                if not isinstance(tr, dict):
                    continue
                t = str(tr.get("title") or "").strip()
                a = str(tr.get("artist") or "").strip()
                d = _safe_float(tr.get("durationSec"), 0.0)
                if not t:
                    continue
                fn = safe_filename(a, t, "flac")
                if os.path.isfile(os.path.join(get_lossless_dir(), fn)):
                    continue
                self._queue_items.append({"title": t, "artist": a, "durationSec": d})
                added += 1
            self._queue_total += added
            need_start = (self._queue_thread is None or not self._queue_thread.is_alive())
            self._pause_cv.notify_all()
        if need_start and added > 0:
            self._queue_thread = threading.Thread(target=self._run_queue_worker, daemon=True)
            self._queue_thread.start()
        return True, f"{added} tracks added to Soulseek queue"

    def _download_one_with_session(self, sess: SoulseekSession, cancel_ev: threading.Event, title: str, artist: str,
                                   duration_sec: float, hint_sec: float, auto_attach: bool) -> bool:
        dl_started_mono = time.monotonic()
        track_label = f"{artist} - {title}" if artist else title
        self._set_job(
            state="searching", track=track_label, file="", progress=0.0,
            detail="Searching on Soulseek...", error="", bytesDone=0, bytesTotal=0, spectral=None,
        )
        q1 = build_search_query(artist, title, include_artist=True)
        self._set_job(state="searching", detail=f"Searching FLAC: {q1}")
        offered = sess.search(q1, SEARCH_SECONDS, 12)
        cands = rank_candidates(offered, title, artist, duration_sec)
        if not cands and artist and not cancel_ev.is_set():
            q2 = build_search_query(artist, title, include_artist=False)
            if q2 and q2 != q1:
                self._set_job(state="searching", detail=f"Broadening search: {q2}")
                offered2 = sess.search(q2, SEARCH_EXTRA_SECONDS, 8)
                cands = rank_candidates(offered2, title, artist, duration_sec)

        if cancel_ev.is_set():
            self._set_job(state="cancelled", detail="Cancelled")
            return False
        if not cands:
            self._set_job(state="error", error="No matching FLAC found on Soulseek.", detail="")
            return False

        last_err = ""
        for idx, cand in enumerate(cands):
            if cancel_ev.is_set():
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
                # Verify spectral shelf cutoff automatically before accepting downloaded FLAC (including last candidate).
                spec = analyze_lossless_spectrum(dest) if self.reject_fake_flac else None
                if spec and spec.get("ok") and spec.get("isFake"):
                    try:
                        os.remove(dest)
                    except OSError:
                        pass
                    last_err = f"Rejected fake FLAC from {cand.username} (cutoff {spec['cutoffKhz']} kHz)"
                    self._set_job(detail=last_err)
                    continue
                disk_space_stats(force=True)
                verdict_lbl = f" · {spec['cutoffKhz']}kHz Verified" if (spec and spec.get("ok")) else ""
                self._set_job(
                    state="done", file=fname, progress=1.0,
                    detail=f"FLAC ready ({rate_lbl}{verdict_lbl})", error="",
                    bytesDone=cand.file_size, bytesTotal=cand.file_size, spectral=spec,
                )
                if auto_attach:
                    # Advance hint_sec by actual search+download duration so auto-anchor searches near current playback!
                    fresh_hint = (hint_sec + max(0.0, time.monotonic() - dl_started_mono)) if hint_sec >= 0 else -1.0
                    notify_engine_attach(fname, fresh_hint)
                return True
            last_err = err
            if sess.lost:
                break

        if not cancel_ev.is_set():
            self._set_job(state="error", error=last_err or "No peer completed the transfer.", detail="")
        return False

    def _run_queue_worker(self):
        user, pw = load_credentials()
        if not user or not pw:
            return
        while True:
            # Wait OUTSIDE _session_lock while paused so single-track downloads are never blocked!
            with self._lock:
                while self._queue_paused and self._queue_items:
                    self._pause_cv.wait(timeout=2.0)
                if not self._queue_items:
                    return
                max_gb = self._queue_max_gb

            with self._session_lock:
                cancel_ev = threading.Event()
                with self._lock:
                    self._active_cancel = cancel_ev
                sess = SoulseekSession(
                    progress_cb=lambda st, frac, det, done, tot: self._set_job(
                        state=st, progress=round(frac, 4), detail=det, bytesDone=done, bytesTotal=tot
                    ),
                    cancel_ev=cancel_ev,
                )
                try:
                    err = sess.login(user, pw)
                    if err:
                        self._set_job(state="error", error=err, detail="")
                        return
                    while True:
                        with self._lock:
                            if not self._queue_items or self._queue_paused:
                                break
                            max_gb = self._queue_max_gb
                        ds = disk_space_stats(force=True)
                        if ds["diskFreeGb"] < 1.0 or (max_gb > 0 and ds["diskUsedMb"] >= max_gb * 1024.0):
                            self._set_job(state="error", error=f"Low disk space ({ds['diskFreeGb']} GB free). Queue paused.")
                            with self._lock:
                                self._queue_paused = True
                            break
                        with self._lock:
                            if not self._queue_items or self._queue_paused:
                                break
                            item = self._queue_items.pop(0)
                            cancel_ev = threading.Event()
                            self._active_cancel = cancel_ev
                            sess.cancel_ev = cancel_ev
                        ok = self._download_one_with_session(
                            sess, cancel_ev, item["title"], item["artist"], item["durationSec"], -1.0, False
                        )
                        with self._lock:
                            if ok:
                                self._queue_done += 1
                            else:
                                self._queue_failed += 1
                        if sess.lost:
                            return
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
            prev.join(timeout=2.0)

        cancel_ev = threading.Event()
        with self._lock:
            self._active_cancel = cancel_ev
        track_label = f"{artist} - {title}" if artist else title
        self._set_job(
            state="searching", track=track_label, file="", progress=0.0,
            detail="Connecting to Soulseek...", error="", bytesDone=0, bytesTotal=0, spectral=None,
        )

        def run():
            with self._session_lock:
                if cancel_ev.is_set():
                    return
                sess = SoulseekSession(
                    progress_cb=lambda st, frac, det, done, tot: self._set_job(
                        state=st, progress=round(frac, 4), detail=det, bytesDone=done, bytesTotal=tot
                    ),
                    cancel_ev=cancel_ev,
                )
                try:
                    err = sess.login(user, pw)
                    if err:
                        self._set_job(state="error", error=err, detail="")
                        return
                    self._download_one_with_session(sess, cancel_ev, title, artist, duration_sec, hint_sec, auto_attach)
                finally:
                    sess.close()

        self._thread = threading.Thread(target=run, daemon=True)
        self._thread.start()
        return True, ""


def notify_engine_attach(filename: str, hint_sec: float):
    import http.client

    conn = None
    try:
        conn = http.client.HTTPConnection("127.0.0.1", CONTROL_PORT, timeout=3.0)
        body = json.dumps({"file": filename, "hintSec": hint_sec}).encode("utf-8")
        conn.request("POST", "/api/lossless/attach", body, {"Content-Type": "application/json"})
        conn.getresponse().read()
    except Exception:
        pass
    finally:
        if conn:
            try:
                conn.close()
            except Exception:
                pass


class AutoEqWebClient:
    """Live searchable client for the official jaakkopasanen/AutoEq database (~8,850+ headphone/IEM curves)."""

    INDEX_URL = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/INDEX.md"
    RESULTS_BASE = "https://raw.githubusercontent.com/jaakkopasanen/AutoEq/master/results/"
    INDEX_TTL_SEC = 7 * 86400
    IDLE_EVICT_SEC = 300.0
    PREFERRED_SOURCES = (
        ("oratory1990", 95),
        ("crinacle", 75),
        ("rtings", 60),
        ("innerfidelity", 45),
        ("headphone.com", 38),
        ("jaakkopasanen", 35),
        ("reference audio analyzer", 20),
    )

    def __init__(self):
        self._lock = threading.Lock()
        # Compact tuple pool: (name, name_low, relPath, source, source_low) -> ~60% less RAM than dicts.
        self._entries = []
        self._loaded_at = 0.0
        self._last_used_at = 0.0
        self._evict_timer = None
        self._cache_path = os.path.join(get_config_dir(), "autoeq_index_cache.json")
        self._txt_dir = os.path.join(get_config_dir(), "autoeq_cache")
        os.makedirs(self._txt_dir, exist_ok=True)

    @staticmethod
    def parse_index_markdown(md_text: str):
        entries = []
        for raw_line in md_text.splitlines():
            line = raw_line.strip()
            if not line.startswith("- ["):
                continue
            mid = line.find("](./", 3)
            if mid < 4:
                continue
            name = line[3:mid].strip()
            # Balanced-parenthesis scan handles nested parens in model paths AND trailing "(GRAS)" in source text.
            idx = mid + 4
            depth = 1
            n = len(line)
            while idx < n and depth > 0:
                ch = line[idx]
                if ch == "(":
                    depth += 1
                elif ch == ")":
                    depth -= 1
                idx += 1
            if depth != 0:
                continue
            rel = line[mid + 4:idx - 1].strip()
            tail = line[idx:].strip()
            source = tail[3:].strip() if tail.lower().startswith("by ") else ""
            if not name or not rel or ".." in rel or "://" in rel:
                continue
            entries.append({"name": name, "relPath": rel, "source": source})
        return entries

    @staticmethod
    def _to_compact_tuples(dicts_list: list) -> list:
        out = []
        for e in dicts_list:
            if not isinstance(e, dict):
                continue
            nm = str(e.get("name") or "")
            rp = str(e.get("relPath") or "")
            sr = str(e.get("source") or "")
            if nm and rp:
                out.append((nm, nm.lower(), rp, sr, sr.lower()))
        return out

    def _schedule_idle_evict(self):
        if self._evict_timer is not None:
            self._evict_timer.cancel()
        t = threading.Timer(self.IDLE_EVICT_SEC, self._evict_if_idle)
        t.daemon = True
        self._evict_timer = t
        t.start()

    def _evict_if_idle(self):
        evicted = False
        with self._lock:
            if self._entries and (time.monotonic() - self._last_used_at) >= self.IDLE_EVICT_SEC:
                self._entries = []
                evicted = True
        if evicted:
            _trim_working_set()

    def _load_disk_cache(self):
        try:
            if not os.path.isfile(self._cache_path):
                return False
            with open(self._cache_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            entries = data.get("entries")
            at = float(data.get("at") or 0)
            if isinstance(entries, list) and len(entries) > 500:
                self._entries = self._to_compact_tuples(entries)
                self._loaded_at = at
                return (time.time() - at) < self.INDEX_TTL_SEC
        except Exception:
            pass
        return False

    def _save_disk_cache(self, raw_dicts: list):
        try:
            tmp = f"{self._cache_path}.{os.getpid()}.tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"at": self._loaded_at, "entries": raw_dicts}, f, ensure_ascii=False)
            os.replace(tmp, self._cache_path)
        except Exception:
            pass

    def ensure_index(self, force_refresh: bool = False):
        with self._lock:
            now = time.time()
            self._last_used_at = time.monotonic()
            if not force_refresh and self._entries and (now - self._loaded_at) < self.INDEX_TTL_SEC:
                self._schedule_idle_evict()
                return len(self._entries), ""
            if not force_refresh and not self._entries and self._load_disk_cache():
                self._schedule_idle_evict()
                return len(self._entries), ""

        try:
            with _safe_urlopen(
                self.INDEX_URL, exact_hosts=("raw.githubusercontent.com",),
                timeout=18, headers={"User-Agent": f"TaurusSuite/{TAURUS_VERSION}"},
            ) as resp:
                raw = resp.read(4 * 1024 * 1024).decode("utf-8", "replace")
            parsed = self.parse_index_markdown(raw)
            if len(parsed) > 100:
                compact = self._to_compact_tuples(parsed)
                with self._lock:
                    self._entries = compact
                    self._loaded_at = time.time()
                    self._last_used_at = time.monotonic()
                    self._save_disk_cache(parsed)
                    self._schedule_idle_evict()
                return len(compact), ""
            return len(self._entries), "AutoEQ index returned unexpectedly few entries"
        except Exception as e:
            with self._lock:
                if self._entries:
                    self._schedule_idle_evict()
                    return len(self._entries), ""
            return 0, f"Could not reach AutoEQ online database: {e}"

    def search(self, query: str, limit: int = 30):
        total, err = self.ensure_index(False)
        q = (query or "").strip().lower()
        tokens = [t for t in re.split(r"[\s\-_/]+", q) if t]
        limit = max(1, min(60, int(limit or 30)))

        with self._lock:
            pool = self._entries
            self._last_used_at = time.monotonic()

        if not pool:
            return {"ok": False, "error": err or "AutoEQ index unavailable", "totalIndexed": 0, "results": []}

        def _scored_iter():
            for nm, nl, rp, sr, sl in pool:
                if tokens:
                    hay = nl + " " + sl
                    if not all(tok in hay for tok in tokens):
                        continue
                score = 0
                if q:
                    if nl == q:
                        score += 600
                    elif nl.startswith(q):
                        score += 240
                    elif q in nl:
                        score += 120
                    else:
                        score += 40
                for pref_src, bonus in self.PREFERRED_SOURCES:
                    if pref_src in sl:
                        score += bonus
                        break
                score -= min(40, len(nl) // 3)
                yield (-score, nl, nm, rp, sr)

        top = heapq.nsmallest(limit, _scored_iter())
        return {
            "ok": True,
            "totalIndexed": total,
            "results": [{"name": x[2], "relPath": x[3], "source": x[4]} for x in top],
        }

    @staticmethod
    def _validate_rel_path(rel_path: str) -> str:
        rel = (rel_path or "").strip().lstrip("/")
        if rel.startswith("./"):
            rel = rel[2:]
        dec = urllib.parse.unquote(rel)
        if not rel or len(rel) > 400 or ".." in dec or "\\" in dec or "\x00" in dec or "://" in dec:
            return ""
        return rel

    def fetch_profile(self, rel_path: str, name: str = ""):
        rel = self._validate_rel_path(rel_path)
        if not rel:
            return {"ok": False, "error": "Invalid AutoEQ profile path."}
        leaf = rel.rsplit("/", 1)[-1]
        if not leaf:
            return {"ok": False, "error": "Malformed AutoEQ profile path."}

        cache_key = hashlib.sha1(rel.encode("utf-8")).hexdigest()
        cache_file = os.path.join(self._txt_dir, f"{cache_key}.json")
        if os.path.isfile(cache_file):
            try:
                with open(cache_file, "r", encoding="utf-8") as f:
                    cached = json.load(f)
                if cached.get("rawText"):
                    cached["ok"] = True
                    cached["cached"] = True
                    return cached
            except Exception:
                pass

        # AutoEQ stores `<Model> ParametricEQ.txt` (preferred 10-band biquad PEQ) and `<Model> GraphicEQ.txt`.
        candidates = [
            ("peq", f"{self.RESULTS_BASE}{rel}/{leaf}%20ParametricEQ.txt"),
            ("graphic", f"{self.RESULTS_BASE}{rel}/{leaf}%20GraphicEQ.txt"),
        ]
        last_err = "Profile file not found in AutoEQ repository."
        for fmt, url in candidates:
            try:
                with _safe_urlopen(
                    url, exact_hosts=("raw.githubusercontent.com",),
                    timeout=12, headers={"User-Agent": f"TaurusSuite/{TAURUS_VERSION}"},
                ) as resp:
                    txt = resp.read(256 * 1024).decode("utf-8", "replace")
                if txt.strip():
                    out = {
                        "ok": True,
                        "name": name or urllib.parse.unquote(leaf),
                        "format": fmt,
                        "rawText": txt,
                        "sourceUrl": url,
                        "cached": False,
                    }
                    try:
                        tmp = f"{cache_file}.{os.getpid()}.tmp"
                        with open(tmp, "w", encoding="utf-8") as f:
                            json.dump(out, f, ensure_ascii=False)
                        os.replace(tmp, cache_file)
                    except Exception:
                        pass
                    return out
            except Exception as e:
                last_err = str(e)
        return {"ok": False, "error": f"Failed to download AutoEQ curve: {last_err}"}


MANAGER = DownloadManager()
AUTOEQ_WEB = AutoEqWebClient()


def _resolve_cors_origin(origin: str) -> str:
    if not origin:
        return "https://xpui.app.spotify.com"
    if len(origin) > 128 or any(ord(ch) < 32 or ord(ch) >= 127 for ch in origin):
        return ""
    if origin == "https://xpui.app.spotify.com":
        return origin
    try:
        u = urllib.parse.urlparse(origin)
        if u.scheme != "http" or u.username is not None or u.password is not None:
            return ""
        if u.path or u.params or u.query or u.fragment:
            return ""
        if (u.hostname or "").lower() not in ("127.0.0.1", "localhost"):
            return ""
        if u.port is not None and not (1 <= u.port <= 65535):
            return ""
        return origin
    except Exception:
        return ""


def _safe_int(val, default: int = 0) -> int:
    try:
        return int(val)
    except (ValueError, TypeError):
        return default


def _safe_float(val, default: float = 0.0) -> float:
    try:
        v = float(val)
        return v if math.isfinite(v) else default
    except (ValueError, TypeError):
        return default


class _BoundedThreadingHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 32

    def __init__(self, server_address, RequestHandlerClass, max_workers: int = 32):
        self._worker_sem = threading.Semaphore(max_workers)
        super().__init__(server_address, RequestHandlerClass)

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self._worker_sem.release()

    def process_request(self, request, client_address):
        if not self._worker_sem.acquire(timeout=2.0):
            try:
                request.sendall(b"HTTP/1.1 503 Service Unavailable\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")
            except OSError:
                pass
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except Exception:
            self._worker_sem.release()
            raise


class SlskHttpHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    disable_nagle_algorithm = True  # Eliminates 40-200ms Windows loopback Nagle+Delayed-ACK latency.

    def setup(self):
        super().setup()
        self.request.settimeout(15.0)

    def log_message(self, format, *args):
        return

    def _cors_origin(self):
        orig = self.headers.get("Origin") or ""
        allowed = _resolve_cors_origin(orig)
        if orig and not allowed:
            return None
        return allowed

    def _send_json(self, status: int, obj: dict, allowed_origin: str = "", head_only: bool = False):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Keep-Alive", "timeout=5, max=100")
        if allowed_origin:
            self.send_header("Access-Control-Allow-Origin", allowed_origin)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _read_json(self, max_bytes: int = 16 * 1024 * 1024):
        try:
            cl = int(self.headers.get("Content-Length") or "0")
        except ValueError:
            self.close_connection = True
            return None, 400
        if cl < 0 or cl > max_bytes:
            self.close_connection = True
            return None, 413
        if cl == 0:
            return {}, 200
        raw = self.rfile.read(cl)
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                return {}, 200
            return parsed, 200
        except Exception:
            return {}, 200

    def do_OPTIONS(self):
        allowed = self._cors_origin()
        if allowed is None:
            self._send_json(403, {"error": "origin_forbidden"}, "")
            return
        self.send_response(204)
        self.send_header("Content-Length", "0")
        self.send_header("Access-Control-Allow-Origin", allowed)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, HEAD, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.end_headers()

    def _serve_file_ranged(self, path: str, content_type: str, head_only: bool = False, allowed: str = ""):
        if not path or not os.path.isfile(path):
            self._send_json(404, {"error": "file_unavailable"}, allowed, head_only=head_only)
            return
        total = os.path.getsize(path)
        start, end = 0, max(0, total - 1)
        status = 200
        rng = self.headers.get("Range") or ""
        m = re.match(r"bytes=(\d*)-(\d*)", rng.strip())
        if m and total > 0:
            g1, g2 = m.group(1), m.group(2)
            if g1 and g2:
                start, end = int(g1), min(total - 1, int(g2))
            elif g1:
                start, end = int(g1), total - 1
            elif g2:
                # RFC 9110 suffix-byte-range-spec: bytes=-N means last N bytes
                suffix = int(g2)
                start = max(0, total - suffix)
                end = total - 1
            if start >= total or start > end:
                self.send_response(416)
                self.send_header("Content-Range", f"bytes */{total}")
                self.send_header("Content-Length", "0")
                self.end_headers()
                return
            status = 206
        length = (end - start) + 1 if total > 0 else 0
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
        if allowed:
            self.send_header("Access-Control-Allow-Origin", allowed)
            self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "public, max-age=604800")
        self.end_headers()
        if head_only or length == 0:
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
            self.close_connection = True

    def do_HEAD(self):
        allowed = self._cors_origin()
        if allowed is None:
            self._send_json(403, {"error": "origin_forbidden"}, "", head_only=True)
            return
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/artwork/video":
            qs = urllib.parse.parse_qs(parsed.query)
            url = (qs.get("url") or [""])[0]
            size = _safe_int((qs.get("size") or ["1080"])[0], 1080)
            # Never stall HEAD for 50s transcoding; serve cached metadata if ready, else 404 immediately.
            cached = WEBM_CACHE.get_cached_webm(url, size)
            if cached:
                self._serve_file_ranged(cached, "video/webm", head_only=True, allowed=allowed)
            else:
                self.send_response(404)
                self.send_header("Content-Length", "0")
                if allowed:
                    self.send_header("Access-Control-Allow-Origin", allowed)
                self.end_headers()
        else:
            self.send_response(404)
            self.send_header("Content-Length", "0")
            self.end_headers()

    def do_GET(self):
        allowed = self._cors_origin()
        if allowed is None:
            self._send_json(403, {"error": "origin_forbidden"}, "")
            return
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)

        if parsed.path in ("/slsk/status", "/"):
            self._send_json(200, MANAGER.snapshot(), allowed)
        elif parsed.path == "/artwork/motion":
            artist = (qs.get("artist") or [""])[0]
            album = (qs.get("album") or [""])[0]
            title = (qs.get("title") or [""])[0]
            prefetch = (qs.get("prefetch") or ["0"])[0] in ("1", "true", "yes")
            refresh = (qs.get("refresh") or ["0"])[0] in ("1", "true", "yes")
            # Prefetch never spends Apple quota while a 429 cooldown is active.
            if prefetch and MOTION_RESOLVER.cooldown_remaining() > 0:
                self._send_json(200, {"squareMp4": "", "tallMp4": "", "hdCover": "", "source": "", "apple": "error",
                                      "incomplete": True, "retryAfterSec": int(MOTION_RESOLVER.cooldown_remaining())}, allowed)
            else:
                self._send_json(200, MOTION_RESOLVER.resolve(artist, album, title, prefetch=prefetch, refresh=refresh), allowed)
        elif parsed.path == "/artwork/video":
            url = (qs.get("url") or [""])[0]
            size = _safe_int((qs.get("size") or ["1080"])[0], 1080)
            cached = WEBM_CACHE.get_cached_webm(url, size)
            if cached:
                self._serve_file_ranged(cached, "video/webm", head_only=False, allowed=allowed)
                return
            sent_headers = [False]

            def send_chunk(chunk: bytes):
                if not sent_headers[0]:
                    sent_headers[0] = True
                    self.send_response(200)
                    self.send_header("Content-Type", "video/webm")
                    self.send_header("Transfer-Encoding", "chunked")
                    if allowed:
                        self.send_header("Access-Control-Allow-Origin", allowed)
                        self.send_header("Access-Control-Allow-Private-Network", "true")
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                self.wfile.write(f"{len(chunk):x}\r\n".encode("ascii") + chunk + b"\r\n")
                self.wfile.flush()

            stream_state = WEBM_CACHE.stream_and_cache_webm(url, size, send_chunk)
            if sent_headers[0]:
                if stream_state == "ok":
                    try:
                        self.wfile.write(b"0\r\n\r\n")
                        self.wfile.flush()
                    except OSError:
                        self.close_connection = True
                else:
                    # Do NOT emit 0\r\n\r\n on aborted/failed FFmpeg stream; close so client sees truncation.
                    self.close_connection = True
                return
            if stream_state == "busy":
                # Another worker is already encoding this exact key; wait for it instead of failing.
                self._serve_file_ranged(WEBM_CACHE.ensure_webm(url, size), "video/webm", head_only=False, allowed=allowed)
            else:
                self._send_json(404, {"error": "video_transcode_failed"}, allowed)
        elif parsed.path == "/artwork/hud-frames":
            url = (qs.get("url") or [""])[0]
            p = WEBM_CACHE.ensure_hud_strip(url)
            self._serve_file_ranged(p, "image/png", head_only=False, allowed=allowed)
        elif parsed.path == "/artwork/custom":
            self._send_json(200, {"ok": True, "items": CUSTOM_ART.list_all()}, allowed)
        elif parsed.path == "/artwork/custom-file":
            fid = (qs.get("id") or [""])[0]
            fp, mime = CUSTOM_ART.resolve_file(fid)
            self._serve_file_ranged(fp, mime, head_only=False, allowed=allowed)
        elif parsed.path == "/lossless/analyze":
            fn = (qs.get("file") or [""])[0]
            res = analyze_lossless_spectrum(_resolve_lossless_file(fn))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif parsed.path == "/audio/analyze-dj":
            fn = (qs.get("file") or [""])[0]
            res = analyze_dj_bpm_key(_resolve_lossless_file(fn))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif parsed.path == "/stems/status":
            self._send_json(200, DEMUCS.status(), allowed)
        elif parsed.path == "/lyrics/define":
            word = (qs.get("word") or [""])[0]
            lang = (qs.get("targetLang") or ["en"])[0]
            self._send_json(200, define_word(word, lang), allowed)
        elif parsed.path == "/track/dossier":
            artist = (qs.get("artist") or [""])[0]
            title = (qs.get("title") or [""])[0]
            self._send_json(200, fetch_track_dossier(artist, title), allowed)
        elif parsed.path == "/scrobble/status":
            self._send_json(200, SCROBBLER.snapshot(), allowed)
        elif parsed.path == "/jam/tunnel/status":
            self._send_json(200, TUNNEL.status(), allowed)
        elif parsed.path == "/system/check-update":
            self._send_json(200, check_github_update(), allowed)
        elif parsed.path == "/autoeq/search":
            q = (qs.get("q") or [""])[0]
            lim = _safe_int((qs.get("limit") or ["30"])[0], 30)
            self._send_json(200, AUTOEQ_WEB.search(q, lim), allowed)
        else:
            self._send_json(404, {"error": "not_found"}, allowed)

    def do_POST(self):
        allowed = self._cors_origin()
        if allowed is None:
            self._send_json(403, {"error": "origin_forbidden"}, "")
            return
        path = urllib.parse.urlparse(self.path).path
        max_b = 32 * 1024 * 1024 if path in ("/artwork/custom", "/ir/import") else 524288
        data, code = self._read_json(max_bytes=max_b)
        if code != 200 or data is None:
            self._send_json(code, {"ok": False, "error": "payload_error"}, allowed)
            return

        if path == "/slsk/account":
            user = str(data.get("username") or "").strip()
            pw = str(data.get("password") or "")
            if not user or not pw:
                self._send_json(400, {"ok": False, "error": "Username and password required."}, allowed)
                return
            if not data.get("skipVerify"):
                sess = SoulseekSession()
                try:
                    err = sess.login(user, pw)
                finally:
                    sess.close()
                if err:
                    self._send_json(401, {"ok": False, "error": err}, allowed)
                    return
            try:
                save_credentials(user, pw)
            except Exception as e:
                self._send_json(500, {"ok": False, "error": f"Credential store error: {e}"}, allowed)
                return
            snap = MANAGER.snapshot(); snap["ok"] = True
            self._send_json(200, snap, allowed)
        elif path == "/slsk/logout":
            MANAGER.cancel()
            clear_credentials()
            snap = MANAGER.snapshot(); snap["ok"] = True
            self._send_json(200, snap, allowed)
        elif path == "/slsk/options":
            if "rejectFakeFlac" in data:
                MANAGER.reject_fake_flac = bool(data["rejectFakeFlac"])
            snap = MANAGER.snapshot(); snap["ok"] = True
            self._send_json(200, snap, allowed)
        elif path == "/slsk/download":
            title = str(data.get("title") or "").strip()
            artist = str(data.get("artist") or "").strip()
            dur = _safe_float(data.get("durationSec"), 0.0)
            hint = _safe_float(data.get("hintSec"), -1.0)
            auto_attach = bool(data.get("autoAttach", True))
            if not title:
                self._send_json(400, {"ok": False, "error": "Track title is required."}, allowed)
                return
            ok, err = MANAGER.start_download(title, artist, dur, hint, auto_attach)
            snap = MANAGER.snapshot(); snap["ok"] = ok
            if err:
                snap["error"] = err
            self._send_json(200 if ok else 400, snap, allowed)
        elif path == "/slsk/cancel":
            MANAGER.cancel()
            snap = MANAGER.snapshot(); snap["ok"] = True
            self._send_json(200, snap, allowed)
        elif path == "/slsk/queue":
            tracks = data.get("tracks") if isinstance(data.get("tracks"), list) else []
            max_gb = _safe_float(data.get("maxGb"), 0.0)
            ok, msg = MANAGER.enqueue_tracks(tracks, max_gb)
            snap = MANAGER.snapshot(); snap["ok"] = ok; snap["message"] = msg
            self._send_json(200 if ok else 400, snap, allowed)
        elif path == "/slsk/queue/pause":
            MANAGER.pause_queue()
            self._send_json(200, MANAGER.snapshot(), allowed)
        elif path == "/slsk/queue/resume":
            MANAGER.resume_queue()
            self._send_json(200, MANAGER.snapshot(), allowed)
        elif path == "/slsk/queue/clear":
            MANAGER.clear_queue()
            self._send_json(200, MANAGER.snapshot(), allowed)
        elif path == "/lossless/tag":
            res = tag_lossless_file(
                str(data.get("file") or ""), str(data.get("title") or ""), str(data.get("artist") or ""),
                str(data.get("album") or ""), str(data.get("year") or ""), str(data.get("coverUrl") or ""),
            )
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/lossless/convert":
            res = convert_lossless_file(str(data.get("file") or ""), str(data.get("format") or "alac"), str(data.get("bitrate") or "320k"))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/lossless/render-fx":
            res = render_offline_fx(str(data.get("file") or ""), data)
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/stems/separate":
            res = DEMUCS.start(str(data.get("file") or ""))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/lyrics/process":
            raw_lines = data.get("lines") if isinstance(data.get("lines"), list) else []
            lines = [str(x) for x in raw_lines][:300]
            want_rom = bool(data.get("romanize", True))
            want_tr = bool(data.get("translate", False))
            lang = str(data.get("targetLang") or "en")
            rom, tr = google_batch_lyrics(lines, want_rom, want_tr, lang)
            self._send_json(200, {"ok": True, "romanized": rom, "translated": tr}, allowed)
        elif path == "/rgb/config":
            cfg = RGB_BRIDGE.configure(data)
            self._send_json(200, {"ok": True, "rgb": cfg}, allowed)
        elif path == "/rgb/color":
            RGB_BRIDGE.push_color(
                _safe_int(data.get("r"), 0),
                _safe_int(data.get("g"), 0),
                _safe_int(data.get("b"), 0),
                _safe_float(data.get("bass"), 1.0),
            )
            self._send_json(200, {"ok": True}, allowed)
        elif path == "/scrobble/config":
            res = SCROBBLER.configure(data)
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/scrobble/now-playing":
            SCROBBLER.now_playing(str(data.get("artist") or ""), str(data.get("track") or ""), str(data.get("album") or ""))
            self._send_json(200, {"ok": True}, allowed)
        elif path == "/scrobble/submit":
            SCROBBLER.submit(str(data.get("artist") or ""), str(data.get("track") or ""), str(data.get("album") or ""), _safe_int(data.get("ts"), 0))
            self._send_json(200, {"ok": True, "scrobble": SCROBBLER.snapshot()}, allowed)
        elif path == "/jam/tunnel/start":
            res = TUNNEL.start()
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/jam/tunnel/stop":
            self._send_json(200, TUNNEL.stop(), allowed)
        elif path == "/import/parse-url":
            res = parse_universal_playlist(str(data.get("url") or ""), str(data.get("text") or ""))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/artwork/custom":
            res = CUSTOM_ART.save(str(data.get("trackKey") or ""), str(data.get("dataBase64") or ""), str(data.get("mime") or "image/jpeg"))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/artwork/custom/delete":
            self._send_json(200, CUSTOM_ART.delete(str(data.get("trackKey") or "")), allowed)
        elif path == "/ir/import":
            res = import_hrir_file(str(data.get("name") or ""), str(data.get("dataBase64") or ""))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/system/sleep-pc":
            res = trigger_pc_sleep()
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/system/apply-update":
            res = apply_github_update()
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        elif path == "/system/repair":
            self._send_json(200, run_auto_repair(), allowed)
        elif path == "/autoeq/fetch":
            res = AUTOEQ_WEB.fetch_profile(str(data.get("relPath") or ""), str(data.get("name") or ""))
            self._send_json(200 if res.get("ok") else 400, res, allowed)
        else:
            self._send_json(404, {"error": "not_found"}, allowed)


def watch_parent_pid(parent_pid: int, server: ThreadingHTTPServer):
    if parent_pid <= 0:
        return
    if os.name == "nt":
        SYNCHRONIZE = 0x00100000
        INFINITE = 0xFFFFFFFF
        h = _kernel32.OpenProcess(SYNCHRONIZE, False, parent_pid)
        if not h:
            kill_all_subprocesses()
            os._exit(0)
        try:
            # Kernel-blocking INFINITE wait: zero timer wakeups per second while Spotify is running!
            res = _kernel32.WaitForSingleObject(h, INFINITE)
            if res == 0:
                MANAGER.cancel()
                TUNNEL.stop()
                kill_all_subprocesses()
                try:
                    server.shutdown()
                except Exception:
                    pass
                os._exit(0)
        finally:
            _kernel32.CloseHandle(h)
    else:
        while True:
            time.sleep(2.0)
            try:
                os.kill(parent_pid, 0)
            except OSError:
                MANAGER.cancel()
                TUNNEL.stop()
                kill_all_subprocesses()
                try:
                    server.shutdown()
                except Exception:
                    pass
                os._exit(0)


def run_self_test():
    import wave

    # 1. Secret protection roundtrip
    secret = b"taurus-dpapi-test-!@#123"
    ct = dpapi_protect(secret)
    assert ct != secret and dpapi_unprotect(ct) == secret, "DPAPI/secret roundtrip failed"

    # 2. TrackMatcher scoring & variant filtering + reserved filename + contraction query safety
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
    assert safe_filename("", "CON", "flac").startswith("_CON"), "Windows reserved name not escaped"
    assert safe_filename("", "CON.test", "flac").startswith("_CON.test"), "Dotted Windows reserved name not escaped"
    assert "Dont" in build_search_query("Queen", "Don't Stop Me Now"), "Contraction word dropped from query"

    # 3. IP decoding + ID3v2 strip check
    assert sl_addr_str(0x7F000001) == "127.0.0.1"
    tmp_flac = os.path.join(get_lossless_dir(), "_test_id3.flac")
    try:
        with open(tmp_flac, "wb") as f:
            f.write(b"ID3\x03\x00\x00\x00\x00\x00\x04ABCDfLaC123456")
        assert find_flac_offset(tmp_flac) == 14
        assert strip_file_head(tmp_flac, 14)
        assert find_flac_offset(tmp_flac) == 0
    finally:
        if os.path.exists(tmp_flac):
            os.remove(tmp_flac)

    # 4. RGB SSRF guard + Hue key masking + XY conversion
    assert is_valid_lan_ip("192.168.1.50") and is_valid_lan_ip("127.0.0.1")
    assert not is_valid_lan_ip("169.254.169.254") and not is_valid_lan_ip("8.8.8.8")
    rb = RgbBridge()
    rb.configure({"hueIp": "192.168.1.20", "hueKey": "MySecretHueKey12345"})
    snap_rgb = rb.snapshot()
    assert snap_rgb["hueKeyConfigured"] is True and snap_rgb["hueKey"] == "", "Hue key leaked in snapshot!"
    xy = rgb_to_hue_xy(30, 215, 96)
    assert 0.1 < xy[0] < 0.4 and 0.4 < xy[1] < 0.8

    # 5. Strict Origin CORS allowlist check (must reject 'null', lookalike hosts, invalid ports, CRLF)
    assert _resolve_cors_origin("https://xpui.app.spotify.com") == "https://xpui.app.spotify.com"
    assert _resolve_cors_origin("http://127.0.0.1:49732") == "http://127.0.0.1:49732"
    assert _resolve_cors_origin("http://localhost:49732") == "http://localhost:49732"
    assert _resolve_cors_origin("null") == "", "'null' origin must be rejected"
    assert _resolve_cors_origin("http://localhost.evil.com") == "", "Lookalike localhost origin must be rejected"
    assert _resolve_cors_origin("http://127.0.0.1:99999") == "", "Out-of-range port must be rejected"
    assert _resolve_cors_origin("https://evil.example.com") == ""

    # 6. Hangul / Kana digraphs & gemination / Cyrillic romanization
    assert offline_romanize("안녕하세요") == "annyeonghaseyo"
    assert offline_romanize("きっと") == "kitto", f"Gemination fail: {offline_romanize('きっと')}"
    assert offline_romanize("しゃしん") == "shashin", f"Digraph fail: {offline_romanize('しゃしん')}"
    assert offline_romanize("Привет") == "privet"

    # 7. Anti-Fake-FLAC spectral cutoff check (synthetic 15 kHz fake vs 21 kHz true lossless WAV)
    sr = 44100
    tmp_fake = os.path.join(get_lossless_dir(), "_test_fake15k.wav")
    tmp_true = os.path.join(get_lossless_dir(), "_test_true21k.wav")
    try:
        for p, freqs in ((tmp_fake, [1000, 4000, 8000, 14000]), (tmp_true, [1000, 4000, 12000, 20500])):
            with wave.open(p, "wb") as w:
                w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
                frames = bytearray()
                for i in range(sr * 2):
                    v = sum(0.2 * math.sin(2.0 * math.pi * f * i / sr) for f in freqs)
                    frames += struct.pack("<h", int(v * 30000))
                w.writeframes(bytes(frames))
        res_fake = analyze_lossless_spectrum(tmp_fake)
        res_true = analyze_lossless_spectrum(tmp_true)
        assert res_fake["ok"] and res_fake["isFake"], f"Fake FLAC not flagged: {res_fake}"
        assert res_true["ok"] and not res_true["isFake"] and res_true["cutoffKhz"] >= 20, f"True FLAC failed: {res_true}"
        # 8. DJ BPM/Key analyzer check on true WAV
        dj = analyze_dj_bpm_key(tmp_true)
        assert dj["ok"] and dj["camelot"] and dj["bpm"] > 0, f"DJ analyzer fail: {dj}"
    finally:
        for p in (tmp_fake, tmp_true):
            if os.path.exists(p):
                os.remove(p)

    # 9. Plain text playlist parser + auto-repair + AutoEQ balanced-paren index parser/path guard
    pl = parse_universal_playlist("", "1. Daft Punk - Digital Love\n2. Radiohead - Reckoner")
    assert pl["ok"] and len(pl["tracks"]) == 2 and pl["tracks"][0]["artist"] == "Daft Punk"
    rep = run_auto_repair()
    assert rep["ok"]
    ae_sample = (
        "- [Sennheiser HD 650](./oratory1990/over-ear/Sennheiser%20HD%20650) by oratory1990 on GRAS\n"
        "- [1MORE Aero (ANC Off)](./HypetheSonics/GRAS%20RA0045%20in-ear/1MORE%20Aero%20(ANC%20Off)) by HypetheSonics (GRAS)\n"
        "- [Bad](../etc/passwd) by bad"
    )
    ae_parsed = AutoEqWebClient.parse_index_markdown(ae_sample)
    assert len(ae_parsed) == 2 and ae_parsed[1]["relPath"].endswith("(ANC%20Off)"), f"Balanced-paren fail: {ae_parsed}"
    assert ae_parsed[1]["source"] == "HypetheSonics (GRAS)", f"Source split fail: {ae_parsed[1]}"
    assert AutoEqWebClient._validate_rel_path("../secret") == ""
    assert AutoEqWebClient._validate_rel_path("oratory1990/over-ear/Sennheiser%20HD%20650") != ""

    # 10. ScrobbleManager non-deadlock regression test (offline queue flush + auth failure must never self-deadlock!)
    sm = ScrobbleManager()
    sm.cfg["enabled"] = False
    sm.queue = [{"artist": "A", "track": "B", "album": "", "ts": 1000}]
    sm._save_queue = lambda: None
    sm._save = lambda: None
    sm._submit_sync({"artist": "C", "track": "D", "album": "", "ts": 1001})
    assert len(sm.queue) == 0 and sm.last_status["totalSubmitted"] >= 2, "Scrobbler queue flush failed"
    sm._lfm_post = lambda *a, **kw: {"error": 4, "message": "Invalid auth"}
    bad_cfg = sm.configure({"lastfmUser": "u", "lastfmPassword": "p", "lastfmApiKey": "k", "lastfmApiSecret": "s"})
    assert bad_cfg["ok"] is False and "Invalid auth" in bad_cfg["error"], "Scrobbler auth error handling failed"

    print("ALL TAURUS SUITE v4.1 PYTHON HELPER UNIT TESTS PASSED")


def _parse_cli_args(argv):
    port = DEFAULT_PORT
    parent_pid = 0
    self_test = False
    i = 0
    n = len(argv)
    while i < n:
        a = argv[i]
        if a == "--self-test":
            self_test = True
        elif a == "--port" and i + 1 < n:
            port = _safe_int(argv[i + 1], DEFAULT_PORT)
            i += 1
        elif a.startswith("--port="):
            port = _safe_int(a.split("=", 1)[1], DEFAULT_PORT)
        elif a == "--parent-pid" and i + 1 < n:
            parent_pid = _safe_int(argv[i + 1], 0)
            i += 1
        elif a.startswith("--parent-pid="):
            parent_pid = _safe_int(a.split("=", 1)[1], 0)
        i += 1
    return port, parent_pid, self_test


def main():
    global ACTIVE_PORT
    port, parent_pid, self_test = _parse_cli_args(sys.argv[1:])
    ACTIVE_PORT = port

    if self_test:
        run_self_test()
        return

    server = None
    for _ in range(25):
        try:
            _BoundedThreadingHTTPServer.allow_reuse_address = (os.name != "nt")
            server = _BoundedThreadingHTTPServer(("127.0.0.1", port), SlskHttpHandler, max_workers=32)
            break
        except OSError:
            time.sleep(0.2)
    if server is None:
        sys.exit(1)

    if parent_pid > 0:
        threading.Thread(target=watch_parent_pid, args=(parent_pid, server), daemon=True).start()

    _trim_working_set()
    try:
        server.serve_forever(poll_interval=2.0)
    except KeyboardInterrupt:
        pass
    finally:
        MANAGER.cancel()
        TUNNEL.stop()
        kill_all_subprocesses()
        server.server_close()


if __name__ == "__main__":
    main()
