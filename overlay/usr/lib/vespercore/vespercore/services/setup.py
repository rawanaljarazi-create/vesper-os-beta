"""setup — privileged steps for the first-boot OOBE (vesper-oobe).

Only answers while /var/lib/vesper/oobe-pending exists, and only the
vesper-oobe user is granted setup.* in the policy.
"""
import os
import re
import shutil
import subprocess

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

    def m_nmcli(self, args, caller):
        """Wi-Fi scan / connect for the first-boot setup, run as root.

        The setup page runs as vesper-oobe, which NetworkManager's polkit rules do not let
        join networks. Only the two nmcli forms the setup uses are accepted.
        """
        self._guard()
        argv = [str(a) for a in (args.get("argv") or [])]
        scan = argv[:5] == ["-t", "-f", "SSID,SIGNAL,SECURITY", "dev", "wifi"] and argv[5:] in ([], ["list"], ["list", "--rescan", "yes"])
        connect = argv[:3] == ["dev", "wifi", "connect"] and len(argv) in (4, 6) and (len(argv) == 4 or argv[4] == "password")
        if not (scan or connect) or any("\x00" in a for a in argv):
            raise ServiceError("unsupported nmcli command")
        if not shutil.which("nmcli"):
            raise ServiceError("nmcli is not installed")
        try:
            p = subprocess.run(["nmcli"] + argv, capture_output=True, text=True, timeout=90)
        except subprocess.TimeoutExpired:
            raise ServiceError("nmcli timed out")
        return {"rc": p.returncode, "out": p.stdout, "err": p.stderr}

    def m_set_hostname(self, args, caller):
        self._guard()
        name = str(args.get("hostname", ""))
        if not re.match(r"^[a-zA-Z0-9-]{1,63}$", name):
            raise ServiceError("invalid hostname")
        return self.run(["hostnamectl", "set-hostname", name])

    def _comet_user(self):
        # the account the setup just made: the first normal user in /etc/passwd
        try:
            for line in open(self.path("/etc/passwd")):
                f = line.split(":")
                if len(f) > 6 and 1000 <= int(f[2]) < 60000 and not f[6].strip().endswith("nologin"):
                    return f[0]
        except (OSError, ValueError):
            pass
        return None

    def _comet_autologin(self):
        # Comet is a console: after the setup, start straight into it as the new account.
        if not os.path.exists(self.path("/etc/comet-release")):
            return None
        user, conf = self._comet_user(), self.path("/etc/gdm3/custom.conf")
        if not user or not os.path.exists(conf):
            return None
        keys = ("AutomaticLoginEnable", "AutomaticLogin", "DefaultSession")
        out, done = [], False
        for line in open(conf).read().splitlines():
            if line.split("=")[0].strip().lstrip("#").strip() in keys and not line.lstrip().startswith("#"):
                continue
            out.append(line)
            if line.strip() == "[daemon]" and not done:
                out += ["AutomaticLoginEnable=true", "AutomaticLogin=" + user, "DefaultSession=vesper-console.desktop"]
                done = True
        if not done:
            out = ["[daemon]", "AutomaticLoginEnable=true", "AutomaticLogin=" + user,
                   "DefaultSession=vesper-console.desktop", ""] + out
        if not self.dryrun:
            with open(conf, "w") as fh:     # in place: keeps the file's owner and mode
                fh.write("\n".join(out) + "\n")
        # GDM starts the session saved for the user (AccountsService), which beats DefaultSession: set it
        # to the console, or the auto-login lands on the GNOME desktop
        acc = self.path("/var/lib/AccountsService/users/" + user)
        if not self.dryrun:
            os.makedirs(os.path.dirname(acc), exist_ok=True)
            with open(acc, "w") as fh:
                fh.write("[User]\nSession=vesper-console\nXSession=vesper-console\nSystemAccount=false\n")
            os.chmod(acc, 0o600)
        return user

    def m_finish(self, args, caller):
        self._guard()
        auto = self._comet_autologin()
        if not self.dryrun:
            os.unlink(self.pending())
        return {"finished": True, "autologin": auto}


SERVICE = Setup
