"""snapshots — automatic system snapshots and rollback.

Fresh NEXT installs use btrfs for / (subvolumes @ and @snapshots), so a
snapshot is instant and rollback just switches the default subvolume.
Installs upgraded in place from VesperOS 4 keep their ext4 root; there the
rsync backend keeps hard-linked copies of system dirs in /var/lib/vesper/snapshots
and rollback is applied from recovery mode on the next boot.
"""
import json
import os
import re
import time

from ..service import Service, ServiceError

SNAP_RE = re.compile(r"^[0-9A-Za-z._-]{1,80}$")
SYSTEM_DIRS = ["etc", "usr", "opt", "var/lib/dpkg", "var/lib/apt"]


class Snapshots(Service):
    name = "snapshots"

    def backend(self):
        forced = os.environ.get("VESPER_SNAPSHOT_BACKEND")
        if forced:
            return forced
        try:
            with open(self.path("/proc/self/mounts")) as fh:
                for line in fh:
                    parts = line.split()
                    if len(parts) > 2 and parts[1] == "/":
                        return "btrfs" if parts[2] == "btrfs" else "rsync"
        except OSError:
            pass
        return "rsync"

    def store(self):
        return self.path("/.snapshots" if self.backend() == "btrfs" else "/var/lib/vesper/snapshots")

    def _keep_count(self, override=None):
        if override is not None:
            keep = int(override)
            if not (1 <= keep <= 50):
                raise ServiceError("keep must be between 1 and 50")
            return keep
        try:
            with open(self.path("/etc/vesper/settings.json")) as fh:
                val = int(json.load(fh).get("snapshot-keep", 10))
                if 1 <= val <= 50:
                    return val
        except (OSError, ValueError, TypeError):
            pass
        return 10

    def m_list(self, args, caller):
        d = self.store()
        if not os.path.isdir(d):
            return {"backend": self.backend(), "snapshots": []}
        return {"backend": self.backend(), "snapshots": sorted(os.listdir(d))}

    def m_create(self, args, caller):
        label = str(args.get("label", "manual"))
        if not SNAP_RE.match(label):
            raise ServiceError("invalid label")
        name = time.strftime("%Y%m%d-%H%M%S") + "-" + label
        dest = os.path.join(self.store(), name)
        if self.backend() == "btrfs":
            res = self.run(["btrfs", "subvolume", "snapshot", "-r", self.path("/"), dest])
        else:
            if not self.dryrun:
                os.makedirs(dest, exist_ok=True)
            prev = sorted(os.listdir(self.store())) if os.path.isdir(self.store()) else []
            prev = [p for p in prev if p != name]
            argv = ["rsync", "-aHAX", "--delete", "--relative"]
            if prev:
                argv += ["--link-dest=" + os.path.join(self.store(), prev[-1])]
            argv += [self.path("/") + "./" + d for d in SYSTEM_DIRS] + [dest + "/"]
            res = self.run(argv)
        pruned = []
        if label == "auto" and args.get("prune", True):
            pruned = self.m_prune({"prefix": "-auto"}, caller)["pruned"]
        return {"snapshot": name, "backend": self.backend(), "pruned": pruned, "exec": res}

    def m_delete(self, args, caller):
        name = str(args.get("name", ""))
        if not SNAP_RE.match(name):
            raise ServiceError("invalid snapshot")
        dest = os.path.join(self.store(), name)
        if self.backend() == "btrfs":
            return self.run(["btrfs", "subvolume", "delete", dest])
        return self.run(["rm", "-rf", "--one-file-system", dest])

    def m_prune(self, args, caller):
        keep = self._keep_count(args.get("keep"))
        suffix = str(args.get("prefix", "-auto"))
        d = self.store()
        if not os.path.isdir(d):
            return {"keep": keep, "pruned": []}
        snaps = sorted(s for s in os.listdir(d) if (not suffix or s.endswith(suffix)))
        drop = snaps[:-keep] if len(snaps) > keep else []
        for name in drop:
            self.m_delete({"name": name}, caller)
        return {"keep": keep, "pruned": drop}

    def m_rollback(self, args, caller):
        name = str(args.get("name", ""))
        if not SNAP_RE.match(name) or (not self.dryrun and not os.path.isdir(os.path.join(self.store(), name))):
            raise ServiceError("no such snapshot")
        # Never rewrite the running system under itself: hand the job to recovery mode.
        req = self.path("/var/lib/vesper/recovery-request")
        if not self.dryrun:
            os.makedirs(os.path.dirname(req), exist_ok=True)
            with open(req, "w") as fh:
                fh.write("action=rollback\nsnapshot=%s\nbackend=%s\n" % (name, self.backend()))
        boot = self.run(["grub-reboot", "vesper-recovery"])
        return {"scheduled": name, "reboot_required": True, "exec": boot}


SERVICE = Snapshots
