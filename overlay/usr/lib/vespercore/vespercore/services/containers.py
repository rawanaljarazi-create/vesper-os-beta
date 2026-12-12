"""containers — wraps the existing VesperOS container manager (vesper-container).

VesperOS 4 machines live in /var/lib/machines; NEXT keeps that path and the
same vesper-ctl container commands, now on systemd-nspawn/machinectl.
"""
import os
import re

from ..service import Service, ServiceError

NAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,62}$")
DISTROS = {"alpine", "debian", "ubuntu", "arch", "fedora", "opensuse", "void", "nixos"}


class Containers(Service):
    name = "containers"
    tool = os.environ.get("VESPER_CONTAINER_TOOL", "/usr/lib/vesper/vesper-container")

    def machines(self):
        return self.path(os.environ.get("VESPER_MACHINES", "/var/lib/machines"))

    @staticmethod
    def _name(args, key="name"):
        n = str(args.get(key, ""))
        if not NAME_RE.match(n):
            raise ServiceError("invalid container name")
        return n

    def m_list(self, args, caller):
        d = self.machines()
        if not os.path.isdir(d):
            return []
        return sorted(e for e in os.listdir(d)
                      if not e.startswith(".") and os.path.isdir(os.path.join(d, e)))

    def m_create(self, args, caller):
        distro = args.get("distro", "ubuntu")
        if distro not in DISTROS:
            raise ServiceError("unsupported distro")
        return self.run([self.tool, "create", self._name(args), distro])

    def m_start(self, args, caller):
        return self.run([self.tool, "start", self._name(args), "--yes"])

    def m_stop(self, args, caller):
        return self.run([self.tool, "stop", self._name(args)])

    def m_snapshot(self, args, caller):
        return self.run([self.tool, "snapshot", self._name(args)])

    def m_remove(self, args, caller):
        return self.run([self.tool, "remove", self._name(args)])


SERVICE = Containers
