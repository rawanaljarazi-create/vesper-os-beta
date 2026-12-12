"""setup — privileged steps for the first-boot OOBE (vesper-oobe).

Only answers while /var/lib/vesper/oobe-pending exists, and only the
vesper-oobe user is granted setup.* in the policy.
"""
import os
import re

from ..service import Service, ServiceError

USER_RE = re.compile(r"^[a-z_][a-z0-9_-]{0,31}$")
GROUPS = "sudo,adm,audio,video,input,plugdev,netdev,lpadmin"


class Setup(Service):
    name = "setup"

    def pending(self):
        return self.path("/var/lib/vesper/oobe-pending")

    def _guard(self):
        if not os.path.exists(self.pending()):
            raise ServiceError("first-boot setup already finished")

    def m_state(self, args, caller):
        mig = self.path("/var/lib/vesper/migrate/user.tsv")
        user = None
        if os.path.exists(mig):
            with open(mig) as fh:
                user = fh.readline().split("\t")[0] or None
        return {"pending": os.path.exists(self.pending()), "migrated_user": user}

    def m_create_user(self, args, caller):
        self._guard()
        user, full, pw = str(args.get("user", "")), str(args.get("fullname", "")), str(args.get("password", ""))
        if not USER_RE.match(user) or len(pw) < 4 or ":" in full or "\n" in full:
            raise ServiceError("invalid account details")
        r1 = self.run(["useradd", "-m", "-s", "/bin/bash", "-c", full, "-G", GROUPS, user])
        if self.dryrun:
            return {"user": user, "exec": [r1, {"dryrun": True, "argv": ["chpasswd"]}]}
        import subprocess
        p = subprocess.run(["chpasswd"], input="%s:%s\n" % (user, pw), text=True, capture_output=True)
        if p.returncode != 0:
            raise ServiceError("chpasswd failed")
        return {"user": user}

    def m_set_hostname(self, args, caller):
        self._guard()
        name = str(args.get("hostname", ""))
        if not re.match(r"^[a-zA-Z0-9-]{1,63}$", name):
            raise ServiceError("invalid hostname")
        return self.run(["hostnamectl", "set-hostname", name])

    def m_finish(self, args, caller):
        self._guard()
        if not self.dryrun:
            os.unlink(self.pending())
        return {"finished": True}


SERVICE = Setup
