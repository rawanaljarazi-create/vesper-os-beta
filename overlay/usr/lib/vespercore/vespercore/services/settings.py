"""settings — system-wide Vesper settings (what Vesper Settings edits as root).

Only whitelisted keys, each with a validator. Stored in /etc/vesper/settings.json;
the update channel is mirrored to /etc/vesper/update-channel for vesper-update.
"""
import json
import os
import re

from ..service import Service, ServiceError

KEYS = {
    "update-channel": lambda v: v in ("stable", "beta"),
    "snapshot-schedule": lambda v: v in ("off", "daily", "before-update", "daily+before-update"),
    "snapshot-keep": lambda v: isinstance(v, int) and 1 <= v <= 50,
    "backup-enabled": lambda v: isinstance(v, bool),
    "backup-target": lambda v: isinstance(v, str) and len(v) < 512,
    "backup-schedule": lambda v: v in ("daily", "weekly"),
    "hostname": lambda v: isinstance(v, str) and re.match(r"^[a-zA-Z0-9-]{1,63}$", v) is not None,
    "pairing-enabled": lambda v: isinstance(v, bool),
}
DEFAULTS = {"update-channel": "beta", "snapshot-schedule": "daily+before-update",
            "snapshot-keep": 10, "backup-enabled": False, "backup-target": "",
            "backup-schedule": "weekly", "hostname": "vesperos", "pairing-enabled": True}


class Settings(Service):
    name = "settings"

    def file(self):
        return self.path("/etc/vesper/settings.json")

    def load(self):
        data = dict(DEFAULTS)
        try:
            with open(self.file()) as fh:
                data.update(json.load(fh))
        except FileNotFoundError:
            pass
        return data

    def m_get(self, args, caller):
        data = self.load()
        key = args.get("key")
        return data if key is None else data.get(key)

    def m_set(self, args, caller):
        key, value = args.get("key"), args.get("value")
        if key not in KEYS or not KEYS[key](value):
            raise ServiceError("invalid setting %r" % key)
        data = self.load()
        data[key] = value
        os.makedirs(os.path.dirname(self.file()), exist_ok=True)
        tmp = self.file() + ".tmp"
        with open(tmp, "w") as fh:
            json.dump(data, fh, indent=2, sort_keys=True)
        os.replace(tmp, self.file())
        if key == "update-channel":
            with open(self.path("/etc/vesper/update-channel"), "w") as fh:
                fh.write(value + "\n")
        return {key: value}


SERVICE = Settings
