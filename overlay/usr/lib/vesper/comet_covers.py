"""comet_covers — cover art for the Comet game library.

Order for every game (first hit wins, nothing is ever bundled):
  1. your own art next to the game: cover.png/jpg/jpeg/webp, <game name>.png/jpg, or Games/<system>/covers/<game name>.png
  2. art embedded in the dump: PS4 sce_sys/icon0.png, Switch .nro icon, STFS (Xbox 360 package) thumbnail, an image inside an NSP
  3. the local cache (~/.cache/comet/covers), filled by 4.
  4. online, no API key: Steam's library art for Steam games; libretro-thumbnails
     (Named_Boxarts, then Named_Titles, then Named_Snaps) for retro systems, PS4 and Xbox 360.
When none exist the UI draws a clean title card, so nothing here ever fabricates art.

Runs in the console process (as the user). The sandboxed VesperCore games service has no network and
only writes /var/lib/vesper-games, so it never touches covers.
"""
import json
import os
import re
import struct
import time
import urllib.error
import urllib.parse
import urllib.request

CACHE = os.path.join(os.environ.get("XDG_CACHE_HOME", os.path.expanduser("~/.cache")), "comet", "covers")
UA = "Comet/1.0 (game console cover fetch; +https://github.com/rawanaljarazi-create/vesper-os-beta)"
EXTS = (".png", ".jpg", ".jpeg", ".webp")
MAX_BYTES = 4 << 20
RETRY_AFTER = 7 * 86400

# platform -> libretro-thumbnails repository / system folder
SYSTEMS = {
    "nes": "Nintendo - Nintendo Entertainment System",
    "snes": "Nintendo - Super Nintendo Entertainment System",
    "gba": "Nintendo - Game Boy Advance",
    "gb": "Nintendo - Game Boy",
    "gbc": "Nintendo - Game Boy Color",
    "nds": "Nintendo - Nintendo DS",
    "pce": "NEC - PC Engine - TurboGrafx 16",
    "ps4": "Sony - PlayStation 4",
    "x360": "Microsoft - Xbox 360",
}
KINDS = ("Named_Boxarts", "Named_Titles", "Named_Snaps")


def is_image(b):
    return b[:8] == b"\x89PNG\r\n\x1a\n" or b[:3] == b"\xff\xd8\xff" or (b[:4] == b"RIFF" and b[8:12] == b"WEBP")


def ext_of(b):
    return ".png" if b[:4] == b"\x89PNG" else ".webp" if b[:4] == b"RIFF" else ".jpg"


def _slug(s):
    return re.sub(r"[^a-z0-9]+", "", s.lower())


# ---------------------------------------------------------------- 1. user override
def local_override(game):
    path = game.get("path")
    if not path:
        return None
    d = os.path.dirname(path)
    stem = game.get("stem") or os.path.splitext(os.path.basename(path))[0]
    if os.path.basename(path).lower() in ("eboot.bin", "default.xex"):   # a game folder (PS4, Xbox 360)
        cands = [(d, b + e) for b in ("cover", "folder", "boxart", "poster") for e in EXTS]
        cands += [(q, stem + e) for q in (os.path.dirname(d), os.path.join(os.path.dirname(d), "covers")) for e in EXTS]
    else:                                                                 # a single file
        cands = [(q, stem + e) for q in (d, os.path.join(d, "covers"), os.path.join(os.path.dirname(d), "covers")) for e in EXTS]
        if not _shared_dir(d):                                            # one game per folder: cover.png works too
            cands += [(d, b + e) for b in ("cover", "folder", "boxart", "poster") for e in EXTS]
    for dd, n in cands:
        p = os.path.join(dd, n)
        try:
            with open(p, "rb") as fh:
                if is_image(fh.read(16)):
                    return p
        except OSError:
            pass
    return None


def _shared_dir(d):
    """A system folder holds many games, so a bare cover.png there must not apply to all of them."""
    return os.path.basename(d) in ("ps4", "switch", "x360", "nes", "snes", "gba", "gb", "nds", "pce") and \
        os.path.basename(os.path.dirname(d)) == "Games"


# ---------------------------------------------------------------- 2. embedded art
def embedded(game):
    """Return image bytes embedded in the dump, or None."""
    path, plat = game.get("path"), game.get("platform")
    if not path:
        return None
    try:
        if plat == "ps4":
            d = os.path.dirname(path)
            for base in (d, os.path.dirname(d)):
                p = os.path.join(base, "sce_sys", "icon0.png")
                if os.path.exists(p):
                    b = open(p, "rb").read(MAX_BYTES)
                    return b if is_image(b) else None
        elif plat == "switch":
            low = path.lower()
            if low.endswith(".nro"):
                return _nro_icon(path)
            if low.endswith(".nsp"):
                return _pfs0_image(path)
        elif plat == "x360":
            return _stfs_thumb(path)
    except (OSError, struct.error, ValueError):
        return None
    return None


def _nro_icon(path):
    with open(path, "rb") as fh:
        head = fh.read(0x20)
        if head[0x10:0x14] != b"NRO0":
            return None
        size = struct.unpack("<I", head[0x18:0x1c])[0]
        fh.seek(size)
        a = fh.read(0x38)
        if a[:4] != b"ASET":
            return None
        off, sz = struct.unpack("<QQ", a[8:24])
        if not 0 < sz <= MAX_BYTES:
            return None
        fh.seek(size + off)
        b = fh.read(sz)
        return b if is_image(b) else None


def _pfs0_image(path):
    """An NSP is a PFS0 archive; use a plain .jpg/.png inside it if the dump tool added one.
    (The game's real icon sits in an encrypted NCA that needs your keys, which Comet never touches.)"""
    with open(path, "rb") as fh:
        h = fh.read(16)
        if h[:4] != b"PFS0":
            return None
        n, strsz = struct.unpack("<II", h[4:12])
        if n > 4096:
            return None
        ents = [struct.unpack("<QQI4x", fh.read(24)) for _ in range(n)]
        strs = fh.read(strsz)
        base = 16 + 24 * n + strsz
        for off, size, so in ents:
            name = strs[so:strs.index(b"\0", so)].decode("latin1").lower()
            if name.endswith((".jpg", ".jpeg", ".png")) and 0 < size <= MAX_BYTES:
                fh.seek(base + off)
                b = fh.read(size)
                if is_image(b):
                    return b
    return None


def _stfs_thumb(path):
    """Xbox 360 STFS packages (CON/LIVE/PIRS) carry the title thumbnail in their header."""
    with open(path, "rb") as fh:
        h = fh.read(0x1800)
    if h[:4] not in (b"CON ", b"LIVE", b"PIRS") or len(h) < 0x1800:
        return None
    n = struct.unpack(">I", h[0x1712:0x1716])[0]
    if not 0 < n <= 0x4000:
        return None
    b = h[0x171A:0x171A + n]
    return b if is_image(b) else None


# ---------------------------------------------------------------- 4. online sources
def _get(url, timeout=8, limit=MAX_BYTES):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise OSError("response too large: " + url)
    return data


def libretro_name(s):
    return re.sub(r'[&*/:`<>?\\|]', "_", s)


def _key(name):
    n = re.sub(r"\s*[\(\[][^\)\]]*[\)\]]", "", name)
    n = re.sub(r"^(.*), (The|A|An)$", r"\2 \1", n.strip())
    return _slug(n.replace("&", " and "))


REGION_RANK = ("(usa", "(world", "(europe", "(en", "(japan")


def pick(names, stem):
    """Best libretro file name for a game name, or None."""
    if stem in names:
        return stem
    k = _key(stem)
    cands = [n for n in names if _key(n) == k]
    if not cands:
        return None

    def rank(n):
        low = n.lower()
        r = next((i for i, t in enumerate(REGION_RANK) if t in low), len(REGION_RANK))
        return (r, "(proto" in low or "(beta" in low or "(demo" in low or "(unl" in low, len(n))
    return sorted(cands, key=rank)[0]


def _tree(repo, sha="master"):
    return json.loads(_get("https://api.github.com/repos/libretro-thumbnails/%s/git/trees/%s" % (repo, sha), 40, 24 << 20))


def _index(system, kinds=KINDS):
    """Names of the thumbnail files, per kind. Reads each kind's own directory listing (about a
    quarter of the full recursive tree, which is ~17 MB for the NES repo and keeps growing)."""
    repo = system.replace(" - ", "_-_").replace(" ", "_")
    f = os.path.join(CACHE, "index-" + repo + ".json")
    try:
        if time.time() - os.path.getmtime(f) < 30 * 86400:
            idx = json.load(open(f))
            if all(k in idx for k in kinds):
                return idx
    except (OSError, ValueError):
        idx = {}
    idx = {}
    top = _tree(repo)
    subs = {t["path"]: t["sha"] for t in top.get("tree", []) if t.get("type") == "tree"}
    for k in KINDS:
        if k not in subs:
            idx[k] = []
            continue
        d = _tree(repo, subs[k])
        idx[k] = [t["path"][:-4] for t in d.get("tree", []) if t["path"].endswith(".png")]
    os.makedirs(CACHE, exist_ok=True)
    with open(f + ".tmp", "w") as fh:
        json.dump(idx, fh)
    os.replace(f + ".tmp", f)
    return idx


def name_variants(stem):
    """Likely libretro file names for a dump name, tried directly (one small request each, no index)."""
    out = []
    base = re.sub(r"\s*[\(\[][^\)\]]*[\)\]]", "", stem).strip()
    alts = [base]
    m = re.match(r"^(.*), (The|A|An)$", base)
    if m:
        alts.append(m.group(2) + " " + m.group(1))
    elif re.match(r"^(The|A|An) ", base):
        w, rest = base.split(" ", 1)
        alts.append(rest + ", " + w)
    tags = ["", " (USA)", " (World)", " (Europe)", " (USA, Europe)", " (Japan, USA)", " (Japan)", " (Europe, USA)"]
    for x in [stem] + [a + t for a in alts for t in tags]:
        x = libretro_name(x)
        if x and x not in out:
            out.append(x)
    return out


def _fetch_png(repo, kind, name):
    for u in ("https://thumbnails.libretro.com/%s/%s/%s.png" % (urllib.parse.quote(repo.replace("_-_", " - ").replace("_", " ")), kind, urllib.parse.quote(name)),
              "https://raw.githubusercontent.com/libretro-thumbnails/%s/master/%s/%s.png" % (repo, kind, urllib.parse.quote(name))):
        try:
            b = _get(u)
            if is_image(b):
                return b
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
    return None


def _libretro(system, stem):
    repo = system.replace(" - ", "_-_").replace(" ", "_")
    # 1. the dump's own name, then common region / article variants: direct file requests, no index needed
    for name in name_variants(stem):
        for kind in KINDS:                                   # boxart first, then title screen, then snap
            b = _fetch_png(repo, kind, name)
            if b:
                return b
    # 2. fuzzy: the directory listing of each kind, matched ignoring region tags etc.
    for kind in KINDS:
        n = pick(_index(system).get(kind, []), stem)
        if n and n not in name_variants(stem):
            b = _fetch_png(repo, kind, n)
            if b:
                return b
    return None                                              # every request answered (404 or image): no art


def _steam(appid):
    last = None
    for u in ("https://cdn.cloudflare.steamstatic.com/steam/apps/%s/library_600x900.jpg" % appid,
              "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/%s/library_600x900.jpg" % appid,
              "https://cdn.cloudflare.steamstatic.com/steam/apps/%s/library_600x900_2x.jpg" % appid):
        try:
            b = _get(u)
            if is_image(b):
                return b
        except OSError as e:
            last = e
    if last is not None and not isinstance(last, urllib.error.HTTPError):
        raise last
    return None


def online(game):
    if game.get("platform") == "pc" and game.get("appid"):
        return _steam(game["appid"])
    system = SYSTEMS.get("gbc" if str(game.get("path", "")).lower().endswith(".gbc") else game.get("platform"))
    if system and game.get("stem"):
        return _libretro(system, game["stem"])
    return None


# ---------------------------------------------------------------- cache + resolve
def cached(game):
    for e in EXTS:
        p = os.path.join(CACHE, game["id"] + e)
        if os.path.exists(p):
            return p
    return None


def quick(game):
    """Cover path that is available right now without network, or None."""
    return local_override(game) or cached(game)


def _store(game, b):
    os.makedirs(CACHE, exist_ok=True)
    p = os.path.join(CACHE, game["id"] + ext_of(b))
    with open(p + ".tmp", "wb") as fh:
        fh.write(b)
    os.replace(p + ".tmp", p)
    return p


def resolve(game, network=True):
    """Find or fetch art for one game; returns a file path or None. Network errors raise OSError."""
    p = quick(game)
    if p:
        return p
    b = embedded(game)
    if b:
        return _store(game, b)
    miss = os.path.join(CACHE, game["id"] + ".none")
    try:
        if time.time() - os.path.getmtime(miss) < RETRY_AFTER:
            return None
    except OSError:
        pass
    if not network:
        return None
    b = online(game)
    if b:
        return _store(game, b)
    os.makedirs(CACHE, exist_ok=True)
    open(miss, "w").close()
    return None
