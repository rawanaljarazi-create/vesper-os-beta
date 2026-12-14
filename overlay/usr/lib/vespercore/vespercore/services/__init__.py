"""VesperCore services. Each module defines one Service subclass."""
import importlib

NAMES = ["containers", "settings", "snapshots", "backups", "pairing", "recovery", "setup", "games"]


def load(name):
    if name not in NAMES:
        raise SystemExit("unknown VesperCore service: %s" % name)
    mod = importlib.import_module("vespercore.services." + name)
    return mod.SERVICE
