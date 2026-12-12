"""Capability policy for vespercore-bus.

policy.json:
  services: { name: { owner: user, methods: { method: capability } } }
  grants:   { "uid:0" | "user:x" | "group:x" | "*": [capability patterns] }

A caller's capabilities come only from the policy and its kernel-verified
peer credentials (SO_PEERCRED). A service cannot widen what a method needs.
"""
import fnmatch
import grp
import json
import pwd


class Policy:
    def __init__(self, data):
        self.services = data.get("services", {})
        self.grants = data.get("grants", {})

    @classmethod
    def load(cls, path):
        with open(path) as fh:
            return cls(json.load(fh))

    @staticmethod
    def identity(uid, gid):
        """Return (username, set(groups)) for a uid/gid pair."""
        try:
            name = pwd.getpwuid(uid).pw_name
        except KeyError:
            name = str(uid)
        groups = set()
        try:
            groups.add(grp.getgrgid(gid).gr_name)
        except KeyError:
            pass
        for g in grp.getgrall():
            if name in g.gr_mem:
                groups.add(g.gr_name)
        return name, groups

    def caps_for(self, uid, user, groups):
        caps = list(self.grants.get("*", []))
        caps += self.grants.get("uid:%d" % uid, [])
        caps += self.grants.get("user:%s" % user, [])
        for g in sorted(groups):
            caps += self.grants.get("group:%s" % g, [])
        return sorted(set(caps))

    @staticmethod
    def allows(caps, needed):
        return any(fnmatch.fnmatchcase(needed, pat) for pat in caps)

    def required(self, service, method):
        svc = self.services.get(service)
        if svc is None:
            return None
        return svc.get("methods", {}).get(method)

    def owner_uid(self, service):
        svc = self.services.get(service)
        if svc is None:
            return None
        owner = svc.get("owner", "root")
        if isinstance(owner, int) or owner.isdigit():
            return int(owner)
        try:
            return pwd.getpwnam(owner).pw_uid
        except KeyError:
            return None
