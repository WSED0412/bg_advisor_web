"""Tests of bridge/bg_advisor_bridge.py (standard library only):  python -m unittest discover -s tests"""

from __future__ import annotations

import gzip
import http.client
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "bridge"))
import bg_advisor_bridge as bb  # noqa: E402

SITE = bb.SITE_ORIGIN
SESSION = "Hearthstone_2026_11_30_20_15_03"


def game(bg: bool = True, over: bool = True) -> str:
    kind = "GT_BATTLEGROUNDS" if bg else "GT_RANKED"
    lines = [
        "D 20:16:00.0000000 GameState.DebugPrintPower() - CREATE_GAME",
        f"D 20:16:00.0000000 GameState.DebugPrintGame() - GameType={kind}",
        "D 20:16:01.0000000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=TURN value=2",
    ]
    if over:
        lines.append("D 20:40:00.0000000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=STATE value=COMPLETE")
        lines.append("D 20:40:00.0000000 PowerTaskList.DebugPrintPower() -     TAG_CHANGE Entity=GameEntity tag=STATE value=COMPLETE")
    return "\n".join(lines) + "\n"


class BridgeTest(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        self.logs = root / "Logs"
        (self.logs / SESSION).mkdir(parents=True)
        self.power = self.logs / SESSION / "Power.log"
        self.power.write_text(game() * 50, encoding="utf-8")
        self.backup = bb.Backup(root / "BG Advisor", log=lambda m: None)
        self.bridge = bb.Bridge(self.logs, self.backup, root / "settings", log=lambda m: None)
        self.bridge.start()
        self.port = self.bridge.port

    def tearDown(self) -> None:
        self.bridge.stop()
        self.tmp.cleanup()

    def req(self, method: str, path: str, token: bool = True, origin: str | None = SITE,
            host: str | None = None, body: bytes | None = None, headers: dict | None = None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": host or f"127.0.0.1:{self.port}"}
        if origin:
            h["Origin"] = origin
        if token:
            h["Authorization"] = f"Bearer {self.bridge.token}"
        h.update(headers or {})
        c.request(method, path, body=body, headers=h)
        r = c.getresponse()
        data = r.read()
        c.close()
        return r, data

    def test_status_without_token_says_only_name_and_version(self):
        r, data = self.req("GET", "/status", token=False)
        self.assertEqual(r.status, 200)
        st = json.loads(data)
        self.assertEqual(st, {"name": "bg_advisor_bridge", "version": bb.VERSION, "port": self.port, "auth": "required"})
        self.assertEqual(r.getheader("Access-Control-Allow-Origin"), SITE)

    def test_status_with_token(self):
        r, data = self.req("GET", "/status?browser=firefox")
        st = json.loads(data)
        self.assertTrue(st["logDirOk"])
        self.assertEqual(st["gameEnds"], 0)
        self.assertEqual(st["browser"], "firefox")
        self.assertEqual(self.bridge.browser, "firefox")

    def test_version_new_enough_for_the_page(self):
        app = (Path(__file__).resolve().parent.parent / "web" / "js" / "app.js").read_text(encoding="utf-8")
        import re
        for name in ("BACKUP_VERSION", "TOKEN_VERSION", "DELETED_VERSION"):
            need = re.search(rf"const {name} = '([0-9.]+)'", app).group(1)
            self.assertGreaterEqual(tuple(map(int, bb.VERSION.split("."))), tuple(map(int, need.split("."))), name)
        rel = json.loads((Path(__file__).resolve().parent.parent / "web" / "plugin" / "version.json").read_text())
        self.assertGreaterEqual(tuple(map(int, bb.VERSION.split("."))), tuple(map(int, rel["min"].split("."))))

    def test_refusals(self):
        self.assertEqual(self.req("GET", "/logs", token=False)[0].status, 401)
        self.assertEqual(self.req("GET", "/status", host="evil.example:80")[0].status, 403)
        r, _ = self.req("GET", "/status", origin="https://evil.example")
        self.assertEqual(r.status, 403)
        self.assertIsNone(r.getheader("Access-Control-Allow-Origin"))
        self.assertEqual(self.req("POST", "/report?key=a", origin=None, body=b"{}")[0].status, 403)
        self.assertEqual(self.req("POST", "/report?key=a", token=False, body=b"{}")[0].status, 401)
        self.assertEqual(self.req("GET", "/log?source=../../secret")[0].status, 404)

    def test_preflight(self):
        r, _ = self.req("OPTIONS", "/report?key=a", token=False)
        self.assertEqual(r.status, 204)
        self.assertEqual(r.getheader("Access-Control-Allow-Private-Network"), "true")
        self.assertIn("Authorization", r.getheader("Access-Control-Allow-Headers"))

    def test_logs_and_log(self):
        r, data = self.req("GET", "/logs")
        items = json.loads(data)
        self.assertEqual([i["source"] for i in items], [f"Logs/{SESSION}/Power.log"])
        self.assertEqual(items[0]["size"], self.power.stat().st_size)
        src = items[0]["source"]
        r, plain = self.req("GET", f"/log?source={src}")
        self.assertEqual(plain, self.power.read_bytes())
        r, packed = self.req("GET", f"/log?source={src}", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(r.getheader("Content-Encoding"), "gzip")
        self.assertEqual(gzip.decompress(packed), self.power.read_bytes())

    def test_backup_keeps_battlegrounds_logs_only(self):
        other = self.logs / "Hearthstone_2026_11_29_10_00_00"
        other.mkdir()
        (other / "Power.log").write_text(game(bg=False), encoding="utf-8")
        self.backup.backup_logs(self.logs)
        self.assertEqual(self.backup.log_sessions(), [SESSION])
        self.assertTrue((self.backup.logs / "Hearthstone_2026_11_29_10_00_00.nobg").exists())
        gz = self.backup.log_backup(SESSION)
        self.assertEqual(bb.Backup.original_size(gz), self.power.stat().st_size)
        # A session gone from Logs is still served from the backup, under the same source.
        original = self.power.read_bytes()
        self.power.unlink()
        (self.logs / SESSION).rmdir()
        items = json.loads(self.req("GET", "/logs?all=1")[1])  # the other session is still in Logs
        self.assertEqual([i["source"] for i in items],
                         ["Logs/Hearthstone_2026_11_29_10_00_00/Power.log", f"Logs/{SESSION}/Power.log"])
        _, plain = self.req("GET", f"/log?source=Logs/{SESSION}/Power.log")
        self.assertEqual(plain, original)

    def test_reports(self):
        self.assertEqual(self.req("POST", "/report?key=k1", body=b'{"a":1}')[0].status, 200)
        self.assertEqual(json.loads(self.req("GET", "/reports")[1]), ["k1"])
        self.assertEqual(self.req("GET", "/report?key=k1")[1], b'{"a":1}')
        self.assertEqual(self.req("POST", "/report?key=k1", body=b"[]")[0].status, 400)
        self.assertEqual(self.req("POST", "/report?key=../x", body=b"{}")[0].status, 404)
        self.assertEqual(json.loads(self.req("DELETE", "/report?key=k1")[1]), {"deleted": True})
        self.assertEqual(json.loads(self.req("GET", "/reports?deleted=1")[1]), ["k1"])
        self.assertEqual(json.loads(self.req("GET", "/reports")[1]), [])

    def test_keep_alive_after_401_with_body(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        h = {"Host": f"127.0.0.1:{self.port}", "Origin": SITE}
        c.request("POST", "/report?key=a", body=b'{"x":1}', headers=h)
        self.assertEqual(c.getresponse().read() and 401, 401)
        c.request("GET", "/status", headers=h)
        self.assertEqual(c.getresponse().status, 200)
        c.close()

    def test_token_kept_between_runs(self):
        again = bb.Bridge(self.logs, self.backup, self.bridge.settings, log=lambda m: None)
        self.assertEqual(again.token, self.bridge.token)
        self.assertRegex(again.token, bb.TOKEN_RE)


class WatchTest(unittest.TestCase):
    def test_counts_battlegrounds_games_that_end(self):
        with tempfile.TemporaryDirectory() as tmp:
            logs = Path(tmp)
            s = logs / SESSION
            s.mkdir()
            f = s / "Power.log"
            f.write_text(game(), encoding="utf-8")  # there before: not counted
            w = bb.GameWatch(lambda: logs)
            self.assertEqual(w.poll(), 0)
            with open(f, "a", encoding="utf-8") as fh:
                fh.write(game(bg=False))           # not Battlegrounds
                fh.write(game(over=False))         # not over yet
            self.assertEqual(w.poll(), 0)
            with open(f, "a", encoding="utf-8") as fh:
                fh.write("D 20:40:00.0000000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=STATE val")
            self.assertEqual(w.poll(), 0)          # half a line: wait for the rest
            with open(f, "a", encoding="utf-8") as fh:
                fh.write("ue=COMPLETE\n")
            self.assertEqual(w.poll(), 1)
            # A new session folder (Hearthstone restarted).
            s2 = logs / "Hearthstone_2026_11_30_23_00_00"
            s2.mkdir()
            (s2 / "Power.log").write_text(game() + game(), encoding="utf-8")
            self.assertEqual(w.poll(), 2)


    def test_started_during_a_game(self):
        with tempfile.TemporaryDirectory() as tmp:
            logs = Path(tmp)
            s = logs / SESSION
            s.mkdir()
            f = s / "Power.log"
            f.write_text(game() + game(over=False), encoding="utf-8")  # a game is on when the Bridge starts
            w = bb.GameWatch(lambda: logs)
            self.assertEqual(w.poll(), 0)
            with open(f, "a", encoding="utf-8") as fh:
                fh.write("D 20:40:00.0000000 GameState.DebugPrintPower() - TAG_CHANGE Entity=GameEntity tag=STATE value=COMPLETE\n")
            self.assertEqual(w.poll(), 1)


class LogConfigTest(unittest.TestCase):
    def test_merge(self):
        old = "[Zone]\nLogLevel=1\n\n[Power]\nVerbose=false\nExtra=1\n\n[Arena]\nLogLevel=1\n"
        new = bb.with_power_log(old)
        self.assertIn("[Zone]\nLogLevel=1\n", new)
        self.assertIn("[Arena]\nLogLevel=1\n", new)
        power = new.split("[Power]\n")[1].split("\n\n")[0].splitlines()
        self.assertIn("Verbose=true", power)
        self.assertIn("Extra=1", power)
        self.assertIn("FilePrinting=true", power)
        self.assertEqual(bb.with_power_log(new), new)

    def test_write_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "x" / "log.config"
            self.assertTrue(bb.ensure_power_log(p))
            self.assertFalse(bb.ensure_power_log(p))

    def test_log_size(self):
        with tempfile.TemporaryDirectory() as tmp:
            logs = Path(tmp) / "Hearthstone" / "Logs"
            logs.mkdir(parents=True)
            self.assertIsNone(bb.client_config_path(None))
            self.assertIsNone(bb.client_config_path(logs))  # not the game's folder: write nothing
            (logs.parent / "Hearthstone.exe").touch()
            p = bb.client_config_path(logs)
            self.assertEqual(p, logs.parent / "client.config")
            old = "\ufeff[Log]\nFileSizeLimit.Int=10000\n\n[Aurora]\nEnv=x\n"
            p.write_text(old, encoding="utf-8")
            self.assertTrue(bb.ensure_log_size(p))
            self.assertEqual(p.read_text(encoding="utf-8"), "[Log]\nFileSizeLimit.Int=-1\n\n[Aurora]\nEnv=x\n")
            self.assertIn("FileSizeLimit.Int=10000", p.with_name("client.config.bak").read_text(encoding="utf-8"))
            self.assertFalse(bb.ensure_log_size(p))


if __name__ == "__main__":
    unittest.main()
