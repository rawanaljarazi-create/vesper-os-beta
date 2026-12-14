#!/usr/bin/env python3
"""Comet cover art: user overrides, art embedded in dumps, cache, name matching. Offline."""
import os, struct, sys, tempfile, unittest, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "overlay", "usr", "lib", "vesper"))
import comet_covers as C  # noqa: E402


def png(rgb=(200, 60, 90), w=4, h=6):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    def chunk(t, d):
        c = struct.pack(">I", len(d)) + t + d
        return c + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def put(p, data=b"x"):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "wb").write(data)
    return p


class CoverTest(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="covers-")
        C.CACHE = os.path.join(self.t, "cache")
        self.g = os.path.join(self.t, "Games")

    def game(self, plat, path, **kw):
        stem = kw.pop("stem", os.path.splitext(os.path.basename(path))[0])
        return dict(id="abc123", platform=plat, path=path, stem=stem, **kw)

    def test_override_by_name_and_cover_png(self):
        rom = put(os.path.join(self.g, "nes", "Sky Racer.nes"))
        self.assertIsNone(C.local_override(self.game("nes", rom)))
        art = put(os.path.join(self.g, "nes", "Sky Racer.png"), png())
        self.assertEqual(C.local_override(self.game("nes", rom)), art)
        # a bare cover.png in a shared system folder must not apply to every game
        put(os.path.join(self.g, "nes", "cover.png"), png())
        other = put(os.path.join(self.g, "nes", "Other.nes"))
        self.assertIsNone(C.local_override(self.game("nes", other)))
        # one game per folder: cover.jpg beside it is used
        rom2 = put(os.path.join(self.g, "gba", "Robo", "Robo.gba"))
        jpg = put(os.path.join(self.g, "gba", "Robo", "cover.jpg"), b"\xff\xd8\xff\xe0" + b"0" * 20)
        self.assertEqual(C.local_override(self.game("gba", rom2)), jpg)
        # not an image: ignored
        rom3 = put(os.path.join(self.g, "snes", "Fake", "Fake.sfc"))
        put(os.path.join(self.g, "snes", "Fake", "cover.png"), b"not an image")
        self.assertIsNone(C.local_override(self.game("snes", rom3)))

    def test_ps4_icon_and_folder_override(self):
        eb = put(os.path.join(self.g, "ps4", "Neon Drift", "eboot.bin"))
        g = self.game("ps4", eb, stem="Neon Drift")
        self.assertIsNone(C.embedded(g))
        put(os.path.join(self.g, "ps4", "Neon Drift", "sce_sys", "icon0.png"), png())
        self.assertEqual(C.embedded(g)[:4], b"\x89PNG")
        art = put(os.path.join(self.g, "ps4", "Neon Drift", "cover.png"), png())
        self.assertEqual(C.local_override(g), art)

    def test_nro_icon(self):
        icon = b"\xff\xd8\xff\xe0" + b"j" * 60
        body = bytearray(0x80)
        body[0x10:0x14] = b"NRO0"
        body[0x18:0x1c] = struct.pack("<I", 0x80)
        aset = b"ASET" + struct.pack("<I", 0) + struct.pack("<QQ", 0x38, len(icon)) + b"\0" * 32
        p = put(os.path.join(self.g, "switch", "Homebrew.nro"), bytes(body) + aset + icon)
        self.assertEqual(C.embedded(self.game("switch", p)), icon)

    def test_nsp_with_image_and_without(self):
        def pfs0(files):
            strs = b"".join(n.encode() + b"\0" for n, _ in files)
            ents, off, so = b"", 0, 0
            for n, d in files:
                ents += struct.pack("<QQI4x", off, len(d), so)
                off += len(d); so += len(n) + 1
            return b"PFS0" + struct.pack("<II4x", len(files), len(strs)) + ents + strs + b"".join(d for _, d in files)
        p = put(os.path.join(self.g, "switch", "A.nsp"), pfs0([("x.nca", b"enc"), ("cover.png", png())]))
        self.assertEqual(C.embedded(self.game("switch", p))[:4], b"\x89PNG")
        q = put(os.path.join(self.g, "switch", "B.nsp"), pfs0([("x.nca", b"enc")]))
        self.assertIsNone(C.embedded(self.game("switch", q)))

    def test_stfs_thumbnail(self):
        img = png()
        h = bytearray(0x1800)
        h[:4] = b"LIVE"
        h[0x1712:0x1716] = struct.pack(">I", len(img))
        h[0x171A:0x171A + len(img)] = img
        p = put(os.path.join(self.g, "x360", "pkg"), bytes(h))
        self.assertEqual(C.embedded(self.game("x360", p))[:4], b"\x89PNG")

    def test_name_matching(self):
        names = ["Super Mario Bros. (World)", "Super Mario Bros. (Japan, USA)", "Legend of Zelda, The (USA)", "Advance Wars (Europe)", "Advance Wars (USA)"]
        self.assertEqual(C.pick(names, "Advance Wars"), "Advance Wars (USA)")
        self.assertEqual(C.pick(names, "The Legend of Zelda"), "Legend of Zelda, The (USA)")
        self.assertEqual(C.pick(names, "Super Mario Bros. (World)"), "Super Mario Bros. (World)")
        self.assertIsNone(C.pick(names, "Not A Game"))
        self.assertEqual(C.libretro_name("Ben & Jerry: Rock/Roll?"), "Ben _ Jerry_ Rock_Roll_")

    def test_resolve_cache_and_negative_cache(self):
        rom = put(os.path.join(self.g, "nes", "Sky Racer.nes"))
        g = self.game("nes", rom)
        calls = []
        C.online = lambda game: (calls.append(1), png())[1]
        p = C.resolve(g)
        self.assertTrue(p.startswith(C.CACHE) and p.endswith(".png"))
        self.assertEqual(C.resolve(g, network=False), p)
        self.assertEqual(len(calls), 1)
        g2 = dict(g, id="nope")
        C.online = lambda game: None
        self.assertIsNone(C.resolve(g2))
        C.online = lambda game: (_ for _ in ()).throw(AssertionError("must use the negative cache"))
        self.assertIsNone(C.resolve(g2))


if __name__ == "__main__":
    unittest.main()
