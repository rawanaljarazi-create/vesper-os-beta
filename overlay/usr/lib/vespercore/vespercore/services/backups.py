"""backups — automatic encrypted backups of /home (restic, AES-256).

The repository password lives in /etc/vesper/backup.key (root 0600), created
on first configure; restic encrypts everything client-side.
"""
import json
import os
import secrets

from ..service import Service, ServiceError


class Backups(Service):
    name = "backups"

    def key(self):
        return self.path("/etc/vesper/backup.key")

    def settings_file(self):
        return self.path("/etc/vesper/settings.json")

    def _saved_target(self):
        try:
            with open(self.settings_file()) as fh:
                return str(json.load(fh).get("backup-target", ""))
        except (OSError, ValueError):
            return ""

    def _save_target(self, target):
        if self.dryrun:
            return
        data = {}
        try:
            with open(self.settings_file()) as fh:
                data = json.load(fh)
        except (OSError, ValueError):
            pass
        data["backup-target"] = target
        data["backup-enabled"] = True
        os.makedirs(os.path.dirname(self.settings_file()), exist_ok=True)
        tmp = self.settings_file() + ".tmp"
        with open(tmp, "w") as fh:
            json.dump(data, fh, indent=2, sort_keys=True)
        os.replace(tmp, self.settings_file())

    def _resolve_target(self, args):
        target = str(args.get("target") or self._saved_target())
        if not target or len(target) > 512:
            raise ServiceError("backup target required")
        return target

    def env_argv(self, target, *rest):
        return ["restic", "--repo", target, "--password-file", self.key(), *rest]

    def m_status(self, args, caller):
        target = self._saved_target()
        enabled = False
        try:
            with open(self.settings_file()) as fh:
                enabled = bool(json.load(fh).get("backup-enabled", False))
        except (OSError, ValueError):
            pass
        return {"configured": os.path.exists(self.key()),
                "enabled": enabled,
                "target": target or None,
                "key": self.key() if os.path.exists(self.key()) else None}

    def m_configure(self, args, caller):
        target = str(args.get("target", ""))
        if not target or len(target) > 512:
            raise ServiceError("backup target required")
        if not self.dryrun and not os.path.exists(self.key()):
            os.makedirs(os.path.dirname(self.key()), exist_ok=True)
            fd = os.open(self.key(), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w") as fh:
                fh.write(secrets.token_urlsafe(48) + "\n")
        res = self.run(self.env_argv(target, "init"))
        self._save_target(target)
        return res

    def m_run(self, args, caller):
        target = self._resolve_target(args)
        res = self.run(self.env_argv(target, "backup", self.path("/home"),
                                     "--exclude-caches", "--exclude", "/home/*/.cache",
                                     "--tag", "vesper-auto"))
        if args.get("prune", True):
            self.run(self.env_argv(target, "forget", "--tag", "vesper-auto",
                                   "--keep-daily", "7", "--keep-weekly", "4",
                                   "--keep-monthly", "6", "--prune"))
        return res

    def m_list(self, args, caller):
        target = self._resolve_target(args)
        return self.run(self.env_argv(target, "snapshots", "--json"))

    def m_restore(self, args, caller):
        target = self._resolve_target(args)
        snap = str(args.get("snapshot", "latest"))
        dest = str(args.get("dest", ""))
        if not dest or not os.path.isabs(dest):
            raise ServiceError("absolute restore destination required")
        return self.run(self.env_argv(target, "restore", snap, "--target", dest))


SERVICE = Backups
