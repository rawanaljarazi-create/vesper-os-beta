"""recovery — status of the standalone recovery partition and boot-to-recovery."""
import os

from ..service import Service


class Recovery(Service):
    name = "recovery"

    def m_status(self, args, caller):
        dev = self.path("/dev/disk/by-label/VESPER_RECOVERY")
        req = self.path("/var/lib/vesper/recovery-request")
        pending = None
        if os.path.exists(req):
            with open(req) as fh:
                pending = fh.read().strip()
        return {"partition": os.path.realpath(dev) if os.path.exists(dev) else None,
                "pending_request": pending}

    def m_reboot_to_recovery(self, args, caller):
        res = self.run(["grub-reboot", "vesper-recovery"])
        return {"next_boot": "vesper-recovery", "exec": res}


SERVICE = Recovery
