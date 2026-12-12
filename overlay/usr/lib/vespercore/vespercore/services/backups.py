"""backups — automatic encrypted backups of /home (restic, AES-256).

The repository password lives in /etc/vesper/backup.key (root 0600), created
on first configure; restic encrypts everything client-side.
"""
import os
import secrets

from ..service import Service, ServiceError


class Backups(Service):
    name = "backups"

    def key(self):
        return self.path("/etc/vesper/backup.key")

    def env_argv(self, target, *rest):
        return ["restic", "--repo", target, "--password-file", self.key(), *rest]

    def m_status(self, args, caller):
        return {"configured": os.path.exists(self.key()),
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
        return self.run(self.env_argv(target, "init"))

    def m_run(self, args, caller):
        target = str(args.get("target", ""))
        if not target:
            raise ServiceError("backup target required")
        return self.run(self.env_argv(target, "backup", self.path("/home"),
                                      "--exclude-caches", "--exclude", "/home/*/.cache",
                                      "--tag", "vesper-auto"))


SERVICE = Backups
