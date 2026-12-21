"""Regression tests for AppleMotionResolver: 429 cooldown, Apple web fallback, Single->Album recovery, and cache safety."""
import importlib.util
import json
import os
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TMP = tempfile.mkdtemp(prefix="taurus-motion-test-")
os.environ["APPDATA"] = TMP
os.environ["XDG_CONFIG_HOME"] = TMP
os.environ["HOME"] = TMP

spec = importlib.util.spec_from_file_location("soulseek_helper", os.path.join(ROOT, "scripts", "soulseek_helper.py"))
helper = importlib.util.module_from_spec(spec)
spec.loader.exec_module(helper)

# Never touch the network in tests.
helper.AppleMotionResolver._pick_mp4_from_m3u8 = classmethod(
    lambda cls, u, w=2160: "https://video.mzstatic.com/" + u.rsplit("/", 1)[-1] + ".mp4"
)
helper._safe_urlopen = lambda *a, **k: (_ for _ in ()).throw(OSError("network disabled in tests"))
helper.WEBM_CACHE.available = lambda: False


def make_resolver(search_impl, itunes_impl=None, html_impl=None):
    r = helper.AppleMotionResolver()
    r._get_token = lambda force_refresh=False: "test-token"
    r.MIN_CALL_GAP = 0.0
    r._apple_search = search_impl.__get__(r, helper.AppleMotionResolver)
    if itunes_impl is not None:
        r._itunes_search = itunes_impl.__get__(r, helper.AppleMotionResolver)
    else:
        r._itunes_search = lambda *a, **k: (_ for _ in ()).throw(OSError("itunes offline"))
    if html_impl is not None:
        r._fetch_apple_web_html = html_impl.__get__(r, helper.AppleMotionResolver)
    else:
        r._fetch_apple_web_html = lambda *a, **k: (_ for _ in ()).throw(OSError("web offline"))
    return r


def views_album(with_motion=True, name="Views"):
    attr = {"artistName": "Drake", "name": name, "artwork": {"url": "https://is1-ssl.mzstatic.com/a/{w}x{h}bb.jpg"}}
    if with_motion:
        attr["editorialVideo"] = {"motionSquareVideo1x1": {"video": "https://mvod.itunes.apple.com/sq.m3u8"}}
    return [{"attributes": attr}]


def make_web_html(hero_sq="", hero_tl="", rec_sq=""):
    hero = {"artwork": {"dictionary": {"url": "https://is1-ssl.mzstatic.com/hero/{w}x{h}bb.{f}"}}}
    if hero_sq:
        hero["videoArtwork"] = {"dictionary": {"motionDetailSquare": {"video": hero_sq}}}
    if hero_tl:
        hero["tallVideoArtwork"] = {"dictionary": {"motionDetailTall": {"video": hero_tl}}}
    rec = {}
    if rec_sq:
        rec["videoArtwork"] = {"dictionary": {"motionDetailSquare": {"video": rec_sq}}}
    payload = {"data": [{"data": {"sections": [{"items": [hero]}, {"items": [rec]}]}}]}
    return f'<html><script id="serialized-server-data">{json.dumps(payload)}</script></html>'


# 1. Both amp-api (429) AND web fallback fail: must return incomplete and NEVER poison disk cache.
def search_429(self, storefront, term, tok):
    self._note_rate_limited(30)
    raise helper._AppleRateLimited()


r = make_resolver(search_429)
out = r.resolve("Drake", "Views", "One Dance")
assert out["incomplete"] is True, out
assert out["apple"] == "error", out
assert out["retryAfterSec"] >= 30, out
assert not out["squareMp4"], out
disk = r._cache_path()
persisted = json.load(open(disk)) if os.path.isfile(disk) else {}
assert not persisted, f"429 result must not be written to disk cache: {persisted}"

# 1b. While amp-api is cooling down, no amp-api calls are made.
calls = {"n": 0}
def search_counting(self, storefront, term, tok):
    calls["n"] += 1
    return views_album(True)
r._apple_search = search_counting.__get__(r, helper.AppleMotionResolver)
out2 = r.resolve("Drake", "Views", "One Dance")
assert calls["n"] == 0, "Must not hit amp-api during cooldown"
assert out2["incomplete"] is True

# 2. Tier 2 Apple Web fallback IMMEDIATELY rescues amp-api 429 cooldown for "Drake - Views (One Dance)"!
def itunes_views(self, term, entity="album", country="us", limit=8):
    if entity == "album":
        return [{
            "collectionId": 1440842556,
            "artistName": "Drake",
            "collectionName": "Views",
            "collectionViewUrl": "https://music.apple.com/us/album/views/1440842556?uo=4",
            "artworkUrl100": "https://is1-ssl.mzstatic.com/a/100x100bb.jpg",
        }]
    return []


def html_views(self, album_url):
    assert album_url == "https://music.apple.com/us/album/views/1440842556"
    return make_web_html(
        hero_sq="https://mvod.itunes.apple.com/views_sq.m3u8",
        hero_tl="https://mvod.itunes.apple.com/views_tl.m3u8",
    )


r_web = make_resolver(search_429, itunes_views, html_views)
out_web = r_web.resolve("Drake", "Views", "One Dance", refresh=True)
assert out_web["apple"] == "hit" and out_web["incomplete"] is False, out_web
assert out_web["squareMp4"].endswith("views_sq.m3u8.mp4"), out_web
assert out_web["tallMp4"].endswith("views_tl.m3u8.mp4"), out_web
assert out_web["source"] == "Apple Music", out_web
persisted = json.load(open(disk))
assert any(v.get("squareMp4") for v in persisted.values()), "Web fallback hit must be persisted"

# 3. Single -> Parent Album recovery (ignoring tribute/lullaby compilations):
# Playing "One Dance" with album="One Dance - Single" recovers motion artwork from parent album "Views".
def itunes_single_to_album(self, term, entity="album", country="us", limit=8):
    if entity == "album":
        return [{
            "collectionId": 1444879252,
            "artistName": "Drake",
            "collectionName": "One Dance (feat. Wizkid & Kyla) - Single",
            "collectionViewUrl": "https://music.apple.com/us/album/one-dance/1444879252",
        }]
    return [
        {
            "collectionId": 1449278118,
            "artistName": "Rockabye Baby!",
            "trackName": "One Dance",
            "collectionName": "Lullaby Renditions of Drake",
            "collectionViewUrl": "https://music.apple.com/us/album/lullaby/1449278118",
        },
        {
            "collectionId": 1440841363,
            "artistName": "Drake",
            "trackName": "One Dance (feat. Wizkid & Kyla)",
            "collectionName": "Views",
            "collectionViewUrl": "https://music.apple.com/us/album/one-dance/1440841363?i=1440841384",
        },
    ]


def html_single_vs_views(self, album_url):
    if "1444879252" in album_url:
        return make_web_html()  # Single has no motion art
    if "1440841363" in album_url:
        return make_web_html(hero_sq="https://mvod.itunes.apple.com/parent_views.m3u8")
    raise AssertionError(f"Unexpected URL fetched: {album_url}")


r_single = make_resolver(lambda self, sf, t, tok: [], itunes_single_to_album, html_single_vs_views)
out_single = r_single.resolve("Drake", "One Dance - Single", "One Dance")
assert out_single["apple"] == "hit" and out_single["squareMp4"].endswith("parent_views.m3u8.mp4"), out_single

# 4. Hero-scoping: recommended albums in sections[1] must NEVER bleed into sections[0] (Scorpion).
def itunes_scorpion(self, term, entity="album", country="us", limit=8):
    if entity == "album":
        return [{
            "collectionId": 1406109769,
            "artistName": "Drake",
            "collectionName": "Scorpion",
            "collectionViewUrl": "https://music.apple.com/us/album/scorpion/1406109769",
        }]
    return []


def html_scorpion_with_recs(self, album_url):
    return make_web_html(hero_sq="", rec_sq="https://mvod.itunes.apple.com/wrong_recommended.m3u8")


r_scorp = make_resolver(search_429, itunes_scorpion, html_scorpion_with_recs)
out_scorp = r_scorp.resolve("Drake", "Scorpion", "God's Plan")
assert out_scorp["apple"] == "miss" and out_scorp["incomplete"] is False, out_scorp
assert not out_scorp["squareMp4"], "Recommended album motion art must never bleed into hero album"

# 5. Definitive miss via amp-api stops after 1 storefront without hitting Tier 2.
miss_calls = {"n": 0}
def search_miss(self, storefront, term, tok):
    miss_calls["n"] += 1
    return views_album(False, name="Iceman")


r2 = make_resolver(search_miss)
out4 = r2.resolve("Drake", "Iceman", "Dust")
assert out4["apple"] == "miss" and out4["incomplete"] is False, out4
assert miss_calls["n"] == 1, f"Definitive miss should stop after first storefront, got {miss_calls['n']}"

# 6. Legacy poisoned negative entries (no schema, no motion, only Deezer cover) are dropped on load.
helper._write_json_atomic(disk, {
    "drake||views": {"squareMp4": "", "tallMp4": "", "hdCover": "https://cdn-images.dzcdn.net/x.jpg", "source": "", "at": time.time()},
})
r3 = make_resolver(search_counting)
r3._ensure_disk_loaded()
assert "drake||views" not in r3._cache, "Legacy negative cache entry must be discarded"

print("ALL MOTION RESOLVER TESTS PASSED")
