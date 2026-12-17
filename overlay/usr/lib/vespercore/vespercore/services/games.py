"""games — Comet game library, launch plans, play time and controllers.

Runs sandboxed: read-only view of /home (CAP_DAC_READ_SEARCH only, so it can read the
caller's ~/Games without owning anything), no network, and writes only to
/var/lib/vesper-games. It never starts games itself: it returns a validated launch plan
that the caller's console session runs, so the GPU/session stays with the user.

Nothing here downloads firmware, BIOS files, keys or games. Users bring their own dumps.
"""
import hashlib
import json
import os
import pwd
import re
import time

from ..service import Service, ServiceError

CORES = "/usr/lib/x86_64-linux-gnu/libretro"
# platform -> (label, extensions, launcher)
PLATFORMS = {
    "ps4":     ("PlayStation 4", (".bin",), "shadps4"),
    "switch":  ("Nintendo Switch", (".nsp", ".xci", ".nro", ".nca"), "ryubing"),
    "x360":    ("Xbox 360", (".iso", ".xex", ".zar"), "xenia"),
    "nes":     ("NES", (".nes",), "retro:nestopia"),
    "snes":    ("Super Nintendo", (".sfc", ".smc"), "retro:bsnes_mercury_balanced"),
    "gba":     ("Game Boy Advance", (".gba",), "retro:mgba"),
    "gb":      ("Game Boy / Color", (".gb", ".gbc"), "retro:gambatte"),
    "nds":     ("Nintendo DS", (".nds",), "retro:desmume"),
    "pce":     ("PC Engine", (".pce",), "retro:mednafen_pce_fast"),
}
EMULATORS = {
    "shadps4": {"name": "shadPS4", "flatpak": "net.shadps4.shadPS4", "for": "PlayStation 4",
                "state": "Early but improving; a growing list of PS4 games boot. Needs a Vulkan GPU.",
                "needs": "Your own PS4 game dumps (decrypted, from a console you own) and, for some games, your own firmware modules."},
    "ryubing": {"name": "Ryubing (Ryujinx)", "flatpak": "app.ryujinx.Ryujinx", "for": "Nintendo Switch",
                "state": "Mature: most of the library is playable on a decent GPU.",
                "needs": "prod.keys/title.keys and firmware dumped from your own Switch, plus your own game dumps."},
    "xenia": {"name": "Xenia Canary", "download": "https://github.com/xenia-canary/xenia-canary-releases/releases/latest",
              "for": "Xbox 360", "state": "Experimental on Linux: the native build is early and many games do not boot or have glitches. The Windows build via Wine/Proton is often further along.",
              "needs": "Your own Xbox 360 disc images or XEX dumps. No firmware is required."},
    "retroarch": {"name": "RetroArch", "binary": "/usr/bin/retroarch", "for": "Retro consoles",
                  "state": "Preinstalled with NES, SNES, GB/GBC, GBA, DS and PC Engine cores (more cores via RetroArch's online updater).",
                  "needs": "Your own ROM dumps. Some systems need your own BIOS files."},
    "steam": {"name": "Steam + Proton", "flatpak": "com.valvesoftware.Steam", "for": "PC games",
              "state": "Big Picture mode, Proton runs most Windows games.", "needs": "A Steam account."},
    "heroic": {"name": "Heroic", "flatpak": "com.heroicgameslauncher.hgl", "for": "Epic, GOG, Amazon",
               "state": "Runs non-Steam PC games through Wine/Proton.", "needs": "Your store accounts."},
    "lutris": {"name": "Lutris", "flatpak": "net.lutris.Lutris", "for": "Wine games",
               "state": "Installers and Wine runners for other PC games.", "needs": "Your own installers."},
    "plexhtpc": {"name": "Plex HTPC", "flatpak": "tv.plex.PlexHTPC", "for": "Media",
                 "state": "Official TV app for Plex.", "needs": "A Plex account and server."},
}
XENIA_DIR = ".local/share/vesper-console/xenia"


def gid(path):
    return hashlib.sha1(path.encode()).hexdigest()[:12]


def pretty(name):
    name = re.sub(r"\.[A-Za-z0-9]+$", "", name)
    name = re.sub(r"[\[(][^\])]*[\])]", "", name).replace("_", " ")
    return re.sub(r"\s+", " ", name).strip() or "Untitled"


def scan_home(home):
    out = []
    root = os.path.join(home, "Games")
    for plat, (label, exts, launcher) in PLATFORMS.items():
        d = os.path.join(root, plat)
        if not os.path.isdir(d):
            continue
        for dirpath, dirs, files in os.walk(d):
            dirs[:] = [x for x in dirs if not x.startswith(".")]
            if dirpath[len(d):].count(os.sep) > 3:
                continue
            for f in sorted(files):
                low = f.lower()
                if plat == "ps4":
                    if low != "eboot.bin":
                        continue
                    title = pretty(os.path.basename(dirpath))
                elif plat == "x360" and low == "default.xex":
                    title = pretty(os.path.basename(dirpath))
                elif not low.endswith(exts):
                    continue
                else:
                    title = pretty(f)
                p = os.path.join(dirpath, f)
                stem = os.path.basename(dirpath) if plat in ("ps4", "x360") and low in ("eboot.bin", "default.xex") else re.sub(r"\.[A-Za-z0-9]+$", "", f)
                out.append({"id": gid(p), "title": title, "stem": stem, "platform": plat, "platformLabel": label,
                            "launcher": launcher, "path": p})
    steam = os.path.join(home, ".var/app/com.valvesoftware.Steam/.local/share/Steam/steamapps")
    if os.path.isdir(steam):
        for f in os.listdir(steam):
            m = re.match(r"appmanifest_(\d+)\.acf$", f)
            if not m:
                continue
            try:
                txt = open(os.path.join(steam, f), errors="replace").read()
            except OSError:
                continue
            n = re.search(r'"name"\s+"([^"]+)"', txt)
            if m.group(1) in ("228980",):   # Steamworks redistributables
                continue
            out.append({"id": "steam" + m.group(1), "title": n.group(1) if n else "Steam " + m.group(1),
                        "platform": "pc", "platformLabel": "PC (Steam)", "launcher": "steam", "appid": m.group(1)})
    return sorted(out, key=lambda g: (g["platform"], g["title"].lower()))


# Flathub renamed Ryubing: io.github.ryubing.Ryujinx is end-of-life and installing it
# now lands as app.ryujinx.Ryujinx. Accept either id so an install is recognised.
FLATPAK_ALT = {"ryubing": ("io.github.ryubing.Ryujinx",)}


def flatpak_ids(key):
    e = EMULATORS[key]
    return (e["flatpak"],) + tuple(FLATPAK_ALT.get(key, ()))


def flatpak_installed_id(home, key):
    for appid in flatpak_ids(key):
        if any(os.path.isdir(os.path.join(b, "app", appid)) for b in
               ("/var/lib/flatpak", os.path.join(home, ".local/share/flatpak"))):
            return appid
    return None


def installed(home, key):
    e = EMULATORS[key]
    if "flatpak" in e:
        return flatpak_installed_id(home, key) is not None
    if "binary" in e:
        return os.access(e["binary"], os.X_OK)
    if key == "xenia":
        return os.path.exists(os.path.join(home, XENIA_DIR, "xenia_canary"))
    return False


def plan_for(game, home):
    l = game["launcher"]
    if l.startswith("retro:"):
        core = os.path.join(CORES, l[6:] + "_libretro.so")
        return {"argv": ["retroarch", "-f", "-L", core, game["path"]], "needs": "retroarch", "core": core}
    if l == "shadps4":
        return {"argv": ["flatpak", "run", EMULATORS["shadps4"]["flatpak"], "-g", game["path"]], "needs": "shadps4"}
    if l == "ryubing":
        return {"argv": ["flatpak", "run", flatpak_installed_id(home, "ryubing") or EMULATORS["ryubing"]["flatpak"], "--fullscreen", game["path"]], "needs": "ryubing"}
    if l == "xenia":
        return {"argv": [os.path.join(home, XENIA_DIR, "xenia_canary"), "--fullscreen", game["path"]], "needs": "xenia"}
    if l == "steam":
        return {"argv": ["flatpak", "run", EMULATORS["steam"]["flatpak"], "steam://rungameid/" + game["appid"]], "needs": "steam"}
    raise ServiceError("no launcher for %s" % l)


def controllers():
    out, cur = [], {}
    try:
        txt = open("/proc/bus/input/devices").read()
    except OSError:
        return out
    for block in txt.strip().split("\n\n"):
        name = re.search(r'N: Name="([^"]*)"', block)
        hnd = re.search(r"H: Handlers=(.*)", block)
        if not hnd or not re.search(r"\bjs\d+", hnd.group(1)):
            continue
        n = name.group(1) if name else "Controller"
        low = n.lower()
        kind = ("dualsense" if "dualsense" in low else "dualshock" if ("wireless controller" in low or "dualshock" in low)
                else "joycon" if "joy-con" in low else "switchpro" if "pro controller" in low
                else "xbox" if ("xbox" in low or "x-box" in low) else "generic")
        out.append({"name": n, "kind": kind, "handlers": hnd.group(1).split()})
    return out


class Games(Service):
    name = "games"

    def home_of(self, caller):
        uid = caller.get("uid")
        if uid is None:
            raise ServiceError("unknown caller")
        if self.root != "/" or os.environ.get("VESPERCORE_GAMES_HOME"):
            return os.environ.get("VESPERCORE_GAMES_HOME") or self.path("/home/test")
        return pwd.getpwuid(uid).pw_dir

    def state_file(self, caller, kind):
        d = self.path("/var/lib/vesper-games/" + kind)
        os.makedirs(d, exist_ok=True)
        return os.path.join(d, "%d.json" % int(caller.get("uid", 0)))

    def load(self, caller, kind, default):
        try:
            with open(self.state_file(caller, kind)) as fh:
                return json.load(fh)
        except (FileNotFoundError, ValueError):
            return default

    def save(self, caller, kind, data):
        f = self.state_file(caller, kind)
        with open(f + ".tmp", "w") as fh:
            json.dump(data, fh, indent=1)
        os.replace(f + ".tmp", f)

    def m_library(self, args, caller):
        home = self.home_of(caller)
        lib = scan_home(home)
        stats = self.load(caller, "stats", {})
        for g in lib:
            g.pop("path", None) if args.get("public") else None
            s = stats.get(g["id"], {})
            g["seconds"], g["lastPlayed"], g["plays"] = s.get("seconds", 0), s.get("last", 0), s.get("plays", 0)
        return lib

    def m_emulators(self, args, caller):
        home = self.home_of(caller)
        return {k: dict(v, key=k, installed=installed(home, k)) for k, v in EMULATORS.items()}

    def m_launch_plan(self, args, caller):
        home = self.home_of(caller)
        game = next((g for g in scan_home(home) if g["id"] == args.get("id")), None)
        if game is None:
            raise ServiceError("not in your library")
        plan = plan_for(game, home)
        plan.update({"id": game["id"], "title": game["title"], "installed": installed(home, plan["needs"])})
        return plan

    def m_record_play(self, args, caller):
        sec = args.get("seconds")
        if not isinstance(sec, (int, float)) or not 0 <= sec <= 86400 * 2:
            raise ServiceError("bad seconds")
        gidv = str(args.get("id", ""))
        if not re.match(r"^[a-z0-9]{1,24}$", gidv):
            raise ServiceError("bad id")
        stats = self.load(caller, "stats", {})
        s = stats.setdefault(gidv, {"seconds": 0, "plays": 0})
        s["seconds"] = int(s["seconds"] + sec)
        s["plays"] += 1
        s["last"] = int(time.time())
        if args.get("title"):
            s["title"] = str(args["title"])[:120]
        self.save(caller, "stats", stats)
        return s

    def m_stats(self, args, caller):
        stats = self.load(caller, "stats", {})
        total = sum(v.get("seconds", 0) for v in stats.values())
        top = sorted(({"id": k, **v} for k, v in stats.items()), key=lambda v: -v.get("seconds", 0))[:10]
        return {"totalSeconds": total, "games": len(stats), "sessions": sum(v.get("plays", 0) for v in stats.values()), "top": top}

    def m_controllers(self, args, caller):
        profiles = self.load({"uid": 0}, "controllers", {})
        return {"connected": controllers(), "profiles": profiles}

    def m_set_controller(self, args, caller):
        kind, prof = args.get("kind"), args.get("profile")
        if kind not in ("xbox", "dualshock", "dualsense", "joycon", "switchpro", "generic"):
            raise ServiceError("unknown controller kind")
        if not isinstance(prof, dict) or len(json.dumps(prof)) > 4096:
            raise ServiceError("bad profile")
        profiles = self.load({"uid": 0}, "controllers", {})
        profiles[kind] = prof
        self.save({"uid": 0}, "controllers", profiles)
        return profiles[kind]


SERVICE = Games
