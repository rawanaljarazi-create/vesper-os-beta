"""pairing — phone pairing (files + notifications) via GSConnect/KDE Connect protocol.

The per-user pairing UI is the GSConnect extension; this system service only
manages what needs root: the firewall ports and the global on/off switch.
"""
import shutil

from ..service import Service

PORTS = "1714:1764"


class Pairing(Service):
    name = "pairing"

    def m_status(self, args, caller):
        return {"gsconnect": bool(shutil.which("gsconnect") or
                                  self._exists("/usr/share/gnome-shell/extensions/gsconnect@andyholmes.github.io")),
                "ufw": bool(shutil.which("ufw")), "ports": PORTS}

    def _exists(self, p):
        import os
        return os.path.isdir(self.path(p))

    def m_enable(self, args, caller):
        return [self.run(["ufw", "allow", PORTS + "/tcp"]), self.run(["ufw", "allow", PORTS + "/udp"])]

    def m_disable(self, args, caller):
        return [self.run(["ufw", "delete", "allow", PORTS + "/tcp"]),
                self.run(["ufw", "delete", "allow", PORTS + "/udp"])]


SERVICE = Pairing
