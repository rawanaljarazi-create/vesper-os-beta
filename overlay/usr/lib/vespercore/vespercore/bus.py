"""vespercore-bus — the one IPC bus between VesperCore services and clients.

Wire format: newline-delimited JSON over a Unix stream socket.
  client  -> bus : {"op":"call","id":1,"service":"snapshots","method":"list","args":{}}
  client  -> bus : {"op":"list"} | {"op":"whoami"}
  service -> bus : {"op":"register","service":"snapshots"}
  bus -> service : {"op":"invoke","id":7,"method":"list","args":{},"caller":{...}}
  service -> bus : {"op":"result","id":7,"ok":true,"result":...}
"""
import asyncio
import itertools
import json
import os
import socket
import struct
import sys

from . import POLICY, SOCKET
from .policy import Policy

MAX_LINE = 1 << 20


def peercred(writer):
    sock = writer.get_extra_info("socket")
    raw = sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, struct.calcsize("3i"))
    pid, uid, gid = struct.unpack("3i", raw)
    return pid, uid, gid


class Bus:
    def __init__(self, policy, sock_path, timeout=30.0):
        self.policy = policy
        self.sock_path = sock_path
        self.timeout = timeout
        self.services = {}   # name -> writer
        self.pending = {}    # bus id -> future
        self.ids = itertools.count(1)

    async def send(self, writer, obj):
        writer.write((json.dumps(obj) + "\n").encode())
        await writer.drain()

    async def handle(self, reader, writer):
        pid, uid, gid = peercred(writer)
        user, groups = Policy.identity(uid, gid)
        caps = self.policy.caps_for(uid, user, groups)
        caller = {"pid": pid, "uid": uid, "user": user, "caps": caps}
        registered = None
        try:
            while True:
                line = await reader.readline()
                if not line:
                    break
                if len(line) > MAX_LINE:
                    break
                try:
                    msg = json.loads(line)
                except ValueError:
                    await self.send(writer, {"ok": False, "error": "bad-json"})
                    continue
                op = msg.get("op")
                if op == "register":
                    name = msg.get("service", "")
                    want = self.policy.owner_uid(name)
                    if want is None or want != uid:
                        await self.send(writer, {"op": "registered", "ok": False, "error": "not-owner"})
                        continue
                    if name in self.services:
                        await self.send(writer, {"op": "registered", "ok": False, "error": "taken"})
                        continue
                    self.services[name] = writer
                    registered = name
                    await self.send(writer, {"op": "registered", "ok": True, "service": name})
                elif op == "result" and registered:
                    fut = self.pending.pop(msg.get("id"), None)
                    if fut and not fut.done():
                        fut.set_result(msg)
                elif op == "list":
                    out = {n: {"online": n in self.services,
                               "methods": sorted(s.get("methods", {}))}
                           for n, s in self.policy.services.items()}
                    await self.send(writer, {"id": msg.get("id"), "ok": True, "result": out})
                elif op == "whoami":
                    await self.send(writer, {"id": msg.get("id"), "ok": True, "result": caller})
                elif op == "call":
                    asyncio.ensure_future(self.route(writer, msg, caller))
                else:
                    await self.send(writer, {"id": msg.get("id"), "ok": False, "error": "bad-op"})
        except (ConnectionError, asyncio.IncompleteReadError):
            pass
        finally:
            if registered and self.services.get(registered) is writer:
                del self.services[registered]
                # fail any in-flight calls to the dead service, nobody else is affected
                for fid, fut in list(self.pending.items()):
                    if getattr(fut, "service", None) == registered and not fut.done():
                        fut.set_result({"ok": False, "error": "service-crashed"})
            writer.close()

    async def route(self, writer, msg, caller):
        cid = msg.get("id")
        svc, method = msg.get("service", ""), msg.get("method", "")
        need = self.policy.required(svc, method)
        if need is None:
            return await self.send(writer, {"id": cid, "ok": False, "error": "no-such-method"})
        if not Policy.allows(caller["caps"], need):
            return await self.send(writer, {"id": cid, "ok": False, "error": "denied", "needs": need})
        target = self.services.get(svc)
        if target is None:
            return await self.send(writer, {"id": cid, "ok": False, "error": "unavailable"})
        bid = next(self.ids)
        fut = asyncio.get_running_loop().create_future()
        fut.service = svc
        self.pending[bid] = fut
        try:
            await self.send(target, {"op": "invoke", "id": bid, "method": method,
                                     "args": msg.get("args") or {},
                                     "caller": {k: caller[k] for k in ("uid", "user", "caps")}})
            res = await asyncio.wait_for(fut, self.timeout)
        except (asyncio.TimeoutError, ConnectionError):
            self.pending.pop(bid, None)
            res = {"ok": False, "error": "timeout"}
        res = {k: v for k, v in res.items() if k in ("ok", "result", "error")}
        res["id"] = cid
        try:
            await self.send(writer, res)
        except ConnectionError:
            pass

    async def serve(self):
        d = os.path.dirname(self.sock_path)
        if d:
            os.makedirs(d, exist_ok=True)
        if os.path.exists(self.sock_path):
            os.unlink(self.sock_path)
        server = await asyncio.start_unix_server(self.handle, path=self.sock_path, limit=MAX_LINE)
        os.chmod(self.sock_path, 0o666)  # access is decided per call by the policy, not by file mode
        notify_ready()
        async with server:
            await server.serve_forever()


def notify_ready():
    addr = os.environ.get("NOTIFY_SOCKET")
    if not addr:
        return
    if addr.startswith("@"):
        addr = "\0" + addr[1:]
    with socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM) as s:
        s.connect(addr)
        s.sendall(b"READY=1")


def main(argv=None):
    argv = argv if argv is not None else sys.argv[1:]
    sock = argv[0] if argv else SOCKET
    bus = Bus(Policy.load(POLICY), sock)
    try:
        asyncio.run(bus.serve())
    except KeyboardInterrupt:
        pass
    return 0
