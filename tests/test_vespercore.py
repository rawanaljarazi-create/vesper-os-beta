#!/usr/bin/env python3
"""VesperCore bus + services: policy, routing, capability denial, owner check, crash isolation."""
import json, os, pwd, signal, subprocess, sys, tempfile, time, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
LIB = os.path.join(HERE, "..", "overlay", "usr", "lib", "vespercore")
sys.path.insert(0, LIB)
from vespercore.policy import Policy  # noqa: E402
from vespercore.client import Client, BusError  # noqa: E402

ME = pwd.getpwuid(os.getuid()).pw_name
REAL = json.load(open(os.path.join(HERE, "..", "overlay", "usr", "share", "vespercore", "policy.json")))


class PolicyTest(unittest.TestCase):
    def test_real_policy(self):
        p = Policy(REAL)
        anyone = p.caps_for(1000, "alex", {"alex"})
        self.assertTrue(Policy.allows(anyone, "snapshots.read"))
        self.assertFalse(Policy.allows(anyone, "snapshots.admin"))
        self.assertFalse(Policy.allows(anyone, "setup.write"))
        admin = p.caps_for(1000, "alex", {"alex", "sudo"})
        self.assertTrue(Policy.allows(admin, "snapshots.admin"))
        self.assertTrue(Policy.allows(p.caps_for(0, "root", set()), "anything.at.all"))
        oobe = p.caps_for(990, "vesper-oobe", {"vesper-oobe"})
        self.assertTrue(Policy.allows(oobe, "setup.write"))
        self.assertFalse(Policy.allows(oobe, "snapshots.write"))
        self.assertEqual(p.required("snapshots", "rollback"), "snapshots.admin")
        self.assertIsNone(p.required("snapshots", "rm_rf"))
        for name, svc in REAL["services"].items():
            for m in svc["methods"]:
                mod = __import__("vespercore.services." + name, fromlist=["SERVICE"])
                self.assertTrue(hasattr(mod.SERVICE, "m_" + m), "%s.%s not implemented" % (name, m))


class BusTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="vespercore-test-")
        cls.sock = os.path.join(cls.tmp, "bus.sock")
        cls.root = os.path.join(cls.tmp, "root")
        os.makedirs(os.path.join(cls.root, "var/lib/machines/deb1"))
        os.makedirs(os.path.join(cls.root, "etc/vesper"))
        pol = json.loads(json.dumps(REAL))
        for s in pol["services"].values():
            s["owner"] = ME
        pol["services"]["intruder"] = {"owner": "root", "methods": {"x": "intruder.read"}}
        # this test user: read everything, write settings + snapshots, no admin
        pol["grants"] = {"*": ["*.read"], "user:" + ME: ["settings.write", "snapshots.write"]}
        cls.policy = os.path.join(cls.tmp, "policy.json")
        json.dump(pol, open(cls.policy, "w"))
        env = dict(os.environ, VESPERCORE_POLICY=cls.policy, VESPERCORE_SOCKET=cls.sock,
                   VESPERCORE_DRYRUN="1", VESPERCORE_ROOT=cls.root, PYTHONPATH=LIB,
                   VESPER_SNAPSHOT_BACKEND="rsync")
        cls.env = env
        cls.bus = subprocess.Popen([sys.executable, "-c", "from vespercore.bus import main; main()"], env=env)
        for _ in range(50):
            if os.path.exists(cls.sock):
                break
            time.sleep(0.05)
        cls.svcs = {n: cls.spawn(n) for n in ("settings", "snapshots", "containers", "recovery")}
        time.sleep(0.6)

    @classmethod
    def spawn(cls, name):
        return subprocess.Popen([sys.executable, "-c", "import sys; from vespercore.services import load; sys.exit(load(%r)().main())" % name], env=cls.env)

    @classmethod
    def tearDownClass(cls):
        for p in list(cls.svcs.values()) + [cls.bus]:
            p.terminate()
            p.wait(5)

    def c(self):
        return Client(self.sock, timeout=10)

    def test_list_and_whoami(self):
        c = self.c()
        lst = c.list()
        for n in ("settings", "snapshots", "containers", "recovery"):
            self.assertTrue(lst[n]["online"], n)
        self.assertFalse(lst["backups"]["online"])
        me = c.whoami()
        self.assertEqual(me["uid"], os.getuid())
        c.close()

    def test_settings_roundtrip(self):
        c = self.c()
        c.call("settings", "set", key="update-channel", value="beta")
        self.assertEqual(c.call("settings", "get", key="update-channel"), "beta")
        self.assertEqual(open(os.path.join(self.root, "etc/vesper/update-channel")).read().strip(), "beta")
        with self.assertRaises(BusError):
            c.call("settings", "set", key="update-channel", value="nightly")   # validator
        with self.assertRaises(BusError):
            c.call("settings", "set", key="rm", value="-rf")                   # not whitelisted
        c.close()

    def test_capabilities(self):
        c = self.c()
        self.assertEqual(c.call("containers", "list"), ["deb1"])
        snap = c.call("snapshots", "create", label="test")
        self.assertTrue(snap["exec"]["dryrun"])
        with self.assertRaises(BusError) as e:
            c.call("snapshots", "rollback", name="x")
        self.assertIn("denied", str(e.exception))
        with self.assertRaises(BusError) as e:
            c.call("containers", "start", name="deb1")
        self.assertIn("denied", str(e.exception))
        with self.assertRaises(BusError) as e:
            c.call("snapshots", "nope")
        self.assertIn("no-such-method", str(e.exception))
        c.close()

    def test_owner_check(self):
        import socket
        s = socket.socket(socket.AF_UNIX); s.connect(self.sock)
        f = s.makefile("rwb")
        f.write(b'{"op":"register","service":"intruder"}\n'); f.flush()
        self.assertEqual(json.loads(f.readline())["error"], "not-owner")
        f.write(b'{"op":"register","service":"settings"}\n'); f.flush()
        self.assertEqual(json.loads(f.readline())["error"], "taken")
        s.close()

    def test_zz_crash_isolation(self):
        p = self.svcs["snapshots"]
        p.send_signal(signal.SIGKILL); p.wait(5)
        time.sleep(0.3)
        c = self.c()
        with self.assertRaises(BusError) as e:
            c.call("snapshots", "list")
        self.assertIn("unavailable", str(e.exception))
        self.assertEqual(c.call("settings", "get", key="update-channel"), "beta")  # others unaffected
        self.svcs["snapshots"] = self.spawn("snapshots")   # what systemd Restart=on-failure does
        time.sleep(0.6)
        self.assertEqual(c.call("snapshots", "list")["backend"], "rsync")
        c.close()


if __name__ == "__main__":
    unittest.main(verbosity=1)
