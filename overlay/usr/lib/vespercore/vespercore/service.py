"""Base class for a VesperCore service process.

Each service is its own process under its own sandboxed systemd unit. It
connects to the bus, registers its name (the bus checks the unit's uid
against the policy), then answers invokes. If the bus goes away the process
exits non-zero and systemd restarts it; there is no retry loop in here.
"""
import asyncio
import json
import os
import subprocess
import sys
import traceback

from . import DRYRUN, SOCKET


class ServiceError(Exception):
    pass


class Service:
    name = "base"

    def __init__(self, sock=SOCKET):
        self.sock = sock
        self.dryrun = DRYRUN
        self.root = os.environ.get("VESPERCORE_ROOT", "/")

    def path(self, p):
        return os.path.join(self.root, p.lstrip("/"))

    def run(self, argv, check=True):
        """Run a command, or only record it in dry-run mode."""
        if self.dryrun:
            return {"dryrun": True, "argv": argv}
        p = subprocess.run(argv, capture_output=True, text=True)
        if check and p.returncode != 0:
            raise ServiceError("%s failed: %s" % (argv[0], (p.stderr or p.stdout).strip()[-400:]))
        return {"rc": p.returncode, "out": p.stdout.strip()}

    async def dispatch(self, msg):
        fn = getattr(self, "m_" + msg.get("method", ""), None)
        if fn is None:
            return {"ok": False, "error": "not-implemented"}
        try:
            res = await asyncio.to_thread(fn, msg.get("args") or {}, msg.get("caller") or {})
            return {"ok": True, "result": res}
        except ServiceError as e:
            return {"ok": False, "error": str(e)}
        except Exception:  # report, stay up: one bad request must not kill the service
            traceback.print_exc()
            return {"ok": False, "error": "internal-error"}

    async def main_async(self):
        reader, writer = await asyncio.open_unix_connection(self.sock, limit=1 << 20)
        writer.write((json.dumps({"op": "register", "service": self.name}) + "\n").encode())
        await writer.drain()
        ack = json.loads(await reader.readline())
        if not ack.get("ok"):
            print("vespercore-%s: register refused: %s" % (self.name, ack.get("error")), file=sys.stderr)
            return 2
        lock = asyncio.Lock()

        async def handle(msg):
            res = await self.dispatch(msg)
            res.update({"op": "result", "id": msg["id"]})
            async with lock:
                writer.write((json.dumps(res) + "\n").encode())
                await writer.drain()

        while True:
            line = await reader.readline()
            if not line:
                print("vespercore-%s: bus closed" % self.name, file=sys.stderr)
                return 1
            msg = json.loads(line)
            if msg.get("op") == "invoke":
                asyncio.ensure_future(handle(msg))

    def main(self):
        return asyncio.run(self.main_async())
