"""Small synchronous client for vespercore-bus."""
import itertools
import json
import socket

from . import SOCKET


class BusError(Exception):
    pass


class Client:
    def __init__(self, path=SOCKET, timeout=60):
        self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.sock.settimeout(timeout)
        self.sock.connect(path)
        self.file = self.sock.makefile("rwb")
        self.ids = itertools.count(1)

    def _req(self, obj):
        obj["id"] = next(self.ids)
        self.file.write((json.dumps(obj) + "\n").encode())
        self.file.flush()
        line = self.file.readline()
        if not line:
            raise BusError("bus closed the connection")
        res = json.loads(line)
        if not res.get("ok"):
            raise BusError(res.get("error", "error") + (" (needs %s)" % res["needs"] if "needs" in res else ""))
        return res.get("result")

    def call(self, service, method, **args):
        return self._req({"op": "call", "service": service, "method": method, "args": args})

    def list(self):
        return self._req({"op": "list"})

    def whoami(self):
        return self._req({"op": "whoami"})

    def close(self):
        self.file.close()
        self.sock.close()
