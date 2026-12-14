#!/usr/bin/env python3
"""VesperCore games service (Comet): library scan, launch plans, play time, input validation."""
import os, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "overlay", "usr", "lib", "vespercore"))
from vespercore.services import games as G  # noqa: E402
from vespercore.service import ServiceError  # noqa: E402


class GamesTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp(prefix="games-test-")
        self.home = os.path.join(self.tmp, "home")
        for rel in ("Games/nes/Sky Racer (USA).nes", "Games/switch/Island.nsp", "Games/ps4/Neon Drift/eboot.bin",
                    "Games/x360/Turbo.iso", "Games/nes/readme.txt", "Games/ps4/Neon Drift/other.bin"):
            p = os.path.join(self.home, rel); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, "w").write("x")
        os.environ["VESPERCORE_GAMES_HOME"] = self.home
        self.svc = G.Games(); self.svc.root = self.tmp
        self.me = {"uid": 4242}

    def test_scan_and_plans(self):
        lib = self.svc.m_library({}, self.me)
        titles = sorted((g["platform"], g["title"]) for g in lib)
        self.assertEqual(titles, [("nes", "Sky Racer"), ("ps4", "Neon Drift"), ("switch", "Island"), ("x360", "Turbo")])
        nes = next(g for g in lib if g["platform"] == "nes")
        plan = self.svc.m_launch_plan({"id": nes["id"]}, self.me)
        self.assertEqual(plan["argv"][:4], ["retroarch", "-f", "-L", G.CORES + "/nestopia_libretro.so"])
        sw = next(g for g in lib if g["platform"] == "switch")
        self.assertIn("io.github.ryubing.Ryujinx", self.svc.m_launch_plan({"id": sw["id"]}, self.me)["argv"])
        with self.assertRaises(ServiceError):
            self.svc.m_launch_plan({"id": "nothere"}, self.me)

    def test_play_time(self):
        gid = self.svc.m_library({}, self.me)[0]["id"]
        self.svc.m_record_play({"id": gid, "seconds": 120, "title": "T"}, self.me)
        self.svc.m_record_play({"id": gid, "seconds": 60}, self.me)
        st = self.svc.m_stats({}, self.me)
        self.assertEqual((st["totalSeconds"], st["sessions"], st["games"]), (180, 2, 1))
        self.assertEqual(self.svc.m_stats({}, {"uid": 7})["totalSeconds"], 0)   # per-user
        for bad in ({"id": gid, "seconds": -1}, {"id": "../x", "seconds": 1}, {"id": gid, "seconds": "9"}):
            with self.assertRaises(ServiceError):
                self.svc.m_record_play(bad, self.me)

    def test_no_firmware_or_keys_downloads(self):
        for k, e in G.EMULATORS.items():
            src = e.get("download", "")
            self.assertTrue(src == "" or src.startswith("https://github.com/xenia-canary/"), k)


if __name__ == "__main__":
    unittest.main()
