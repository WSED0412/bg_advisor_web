#!/usr/bin/env python3
"""BG Advisor Bridge: lets the bg_advisor web page review every Battlegrounds game as it ends.

A small program for Windows and macOS (Python 3.9+, standard library only) that takes the place of
the Hearthstone Deck Tracker plugin (HDT stopped loading plugins on 2026-11-30). It speaks the
plugin's protocol, so the web page works with either:

  - serves the recent Power.log files on 127.0.0.1 (ports 47613-47617) to the web page only, and
    only with the token it hands the page in the address it opens (#/bridge/<port>/<token>)
  - notices a Battlegrounds game ending in Power.log and opens the page if none is open
  - keeps every Power.log with a Battlegrounds game, and every report the page sends, in
    Documents/BG Advisor (the same folders as the plugin, so its backups carry over)
  - turns on the [Power] log in Hearthstone's log.config (a deck tracker used to)
  - lifts the 10 MB log size limit in client.config, in Hearthstone's install folder

    python bg_advisor_bridge.py                 run (opens the page once to pair)
    python bg_advisor_bridge.py --reset-token   make a new token (pages must be opened again)

HTTP API (same as the plugin's BridgeServer.cs):

  GET /status?browser=b  {"name","version","port","gameEnds","logDir","logDirOk","browser",
                          "backupDir","logBackups","reports"}; without the token only
                          {"name","version","port","auth":"required"}
  GET /logs[?all=1]      [{"source","size","modified"}]  Power.log of the recent sessions
  GET /log?source=...    the raw text of one of those files (from Logs, or else the backup)
  GET /reports[?deleted=1], GET /report?key=..., POST /report?key=..., DELETE /report?key=...
"""

from __future__ import annotations

import argparse
import base64
import gzip
import hmac
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import threading
import time
import webbrowser
import zlib
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from urllib.request import Request, urlopen

NAME = "bg_advisor_bridge"
VERSION = "0.5.1"
SITE_ORIGIN = "https://wsed0412.github.io"
SITE_URL = "https://wsed0412.github.io/bg_advisor_web/"
PORTS = range(47613, 47618)
RECENT_SESSIONS = 3
MAX_REPORT_BYTES = 32 * 1024 * 1024

TOKEN_RE = re.compile(r"^[A-Za-z0-9_-]{43}$")
KEY_RE = re.compile(r"^[A-Za-z0-9_]{1,200}$")
SESSION_RE = re.compile(r"^Hearthstone_[0-9_]+$")
BG_MARKER = b"GameType=GT_BATTLEGROUNDS"
KNOWN_BROWSERS = {"brave", "firefox", "edge", "chrome", "vivaldi"}


# ---------------------------------------------------------------- where things are

def documents_dir() -> Path:
    """The user's Documents folder (on Windows also when it was moved, e.g. to OneDrive)."""
    if sys.platform == "win32":
        try:
            import ctypes
            buf = ctypes.create_unicode_buffer(260)
            if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, buf) == 0 and buf.value:  # CSIDL_PERSONAL
                return Path(buf.value)
        except Exception:
            pass
    return Path.home() / "Documents"


def settings_dir() -> Path:
    """Where the token and the remembered browser are kept."""
    if sys.platform == "win32":
        return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "BG Advisor"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "BG Advisor"
    return Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config") / "bg-advisor"


def hdt_settings_dir() -> Path | None:
    """Where the HDT plugin kept its token and browser (read once, so paired pages keep working)."""
    if sys.platform != "win32":
        return None
    return Path(os.environ.get("APPDATA") or Path.home() / "AppData" / "Roaming") / "HearthstoneDeckTracker"


def _windows_install_dirs() -> list[str]:
    found: list[str] = []
    try:
        import winreg
    except ImportError:
        return found
    keys = [r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\Hearthstone",
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Hearthstone"]
    for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
        for key in keys:
            try:
                with winreg.OpenKey(hive, key) as k:
                    loc, _ = winreg.QueryValueEx(k, "InstallLocation")
            except OSError:
                continue
            if loc and loc not in found:
                found.append(loc)
    return found


def candidate_log_dirs() -> list[Path]:
    """Folders that may be Hearthstone's Logs, most likely first."""
    if sys.platform == "win32":
        dirs = [Path(d) / "Logs" for d in _windows_install_dirs()]
        dirs += [Path(r"C:\Program Files (x86)\Hearthstone\Logs"), Path(r"C:\Program Files\Hearthstone\Logs")]
    elif sys.platform == "darwin":
        dirs = [Path("/Applications/Hearthstone/Logs"), Path.home() / "Applications" / "Hearthstone" / "Logs"]
    else:
        dirs = []
    out: list[Path] = []
    for d in dirs:
        if d not in out:
            out.append(d)
    return out


def find_log_dir(explicit: str | None) -> Path | None:
    if explicit:
        return Path(explicit)
    cands = candidate_log_dirs()
    for d in cands:
        if d.is_dir():
            return d
    return cands[0] if cands else None


def log_config_path() -> Path | None:
    if sys.platform == "win32":
        base = os.environ.get("LOCALAPPDATA") or str(Path.home() / "AppData" / "Local")
        return Path(base) / "Blizzard" / "Hearthstone" / "log.config"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Preferences" / "Blizzard" / "Hearthstone" / "log.config"
    return None


POWER_SETTINGS = {"LogLevel": "1", "FilePrinting": "true", "ConsolePrinting": "false",
                  "ScreenPrinting": "false", "Verbose": "true"}


# Hearthstone stops writing a log at 10,000 KB unless client.config (next to the game) says
# otherwise; one Battlegrounds game is 28-80 MB. -1: no limit (HDT set the same).
LOG_SIZE_SETTINGS = {"FileSizeLimit.Int": "-1"}


def with_section(text: str, section: str, settings: dict[str, str]) -> str:
    """INI text with the settings in [section]; other sections and keys kept."""
    out: list[str] = []
    inside = seen = False
    done: set[str] = set()

    def finish() -> None:
        blanks = []
        while out and not out[-1].strip():
            blanks.append(out.pop())
        out.extend(f"{k}={v}" for k, v in settings.items() if k not in done)
        out.extend(blanks)

    for line in text.splitlines():
        s = line.strip()
        if s.startswith("[") and s.endswith("]"):
            if inside:
                finish()
            inside = s[1:-1].strip().lower() == section.lower()
            seen = seen or inside
        elif inside and "=" in s:
            key = s.split("=", 1)[0].strip().lower()
            for k, v in settings.items():
                if key == k.lower():
                    line = f"{k}={v}"
                    done.add(k)
                    break
        out.append(line)
    if inside:
        finish()
    if not seen:
        if out and out[-1].strip():
            out.append("")
        out.append(f"[{section}]")
        out.extend(f"{k}={v}" for k, v in settings.items())
    return "\n".join(out) + "\n"


def with_power_log(text: str) -> str:
    """log.config text with [Power] set as POWER_SETTINGS says; other sections and keys kept."""
    return with_section(text, "Power", POWER_SETTINGS)


def _ensure_section(path: Path, section: str, settings: dict[str, str]) -> bool:
    old = path.read_text(encoding="utf-8-sig", errors="replace") if path.exists() else ""
    new = with_section(old, section, settings)
    if new.rstrip() == old.rstrip():
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    bak = path.with_name(path.name + ".bak")
    if path.exists() and not bak.exists():
        bak.write_text(old, encoding="utf-8")
    path.write_text(new, encoding="utf-8")
    return True


def ensure_power_log(path: Path | None) -> bool:
    """Turn on Power.log in log.config; True when the file was changed (restart Hearthstone)."""
    return path is not None and _ensure_section(path, "Power", POWER_SETTINGS)


def client_config_path(log_dir: Path | None) -> Path | None:
    """client.config in the folder that holds Logs, or None when the game is not there."""
    if log_dir is None:
        return None
    game = log_dir.parent
    if not any((game / name).exists() for name in ("Hearthstone.exe", "Hearthstone.app")):
        return None
    return game / "client.config"


def ensure_log_size(path: Path | None) -> bool:
    """Lift the log size limit in client.config; True when the file was changed (restart Hearthstone)."""
    return path is not None and _ensure_section(path, "Log", LOG_SIZE_SETTINGS)


# ---------------------------------------------------------------- backup (Documents/BG Advisor)

class Backup:
    """logs/<session>.Power.log.gz, logs/<session>.nobg, reports/<key>.json, reports/deleted/<key>.json"""

    def __init__(self, root: Path, log=print) -> None:
        self.root = root
        self.logs = root / "logs"
        self.reports = root / "reports"
        self.deleted = self.reports / "deleted"
        self._lock = threading.Lock()
        self._log = log

    def log_backup(self, session: str) -> Path | None:
        if not SESSION_RE.match(session or ""):
            return None
        f = self.logs / f"{session}.Power.log.gz"
        return f if f.is_file() else None

    def log_sessions(self) -> list[str]:
        if not self.logs.is_dir():
            return []
        suffix = ".Power.log.gz"
        return [f.name[:-len(suffix)] for f in self.logs.glob("Hearthstone_*" + suffix)
                if SESSION_RE.match(f.name[:-len(suffix)])]

    @staticmethod
    def original_size(gz: Path) -> int:
        with open(gz, "rb") as fh:
            fh.seek(0, 2)
            if fh.tell() < 4:
                return 0
            fh.seek(-4, 2)
            return int.from_bytes(fh.read(4), "little")

    def backup_logs(self, log_dir: Path | None) -> None:
        """Copy every session's Power.log that changed since its backup and holds a Battlegrounds game."""
        if log_dir is None or not log_dir.is_dir():
            return
        with self._lock:
            self.logs.mkdir(parents=True, exist_ok=True)
            for d in sorted(log_dir.glob("Hearthstone_*")):
                if not d.is_dir() or not SESSION_RE.match(d.name):
                    continue
                src = d / "Power.log"
                if not src.is_file():
                    continue
                stamp = src.stat().st_mtime_ns
                dst = self.logs / f"{d.name}.Power.log.gz"
                nobg = self.logs / f"{d.name}.nobg"
                if dst.exists() and dst.stat().st_mtime_ns == stamp:
                    continue
                if nobg.exists() and nobg.stat().st_mtime_ns == stamp:
                    continue
                try:
                    self._copy_if_bg(src, dst, nobg, stamp)
                except OSError as e:
                    self._log(f"backup of {d.name} failed: {e}")

    def _copy_if_bg(self, src: Path, dst: Path, nobg: Path, stamp: int) -> None:
        tmp = dst.with_name(dst.name + ".tmp")
        bg = False
        tail = b""
        with open(src, "rb") as fh, gzip.open(tmp, "wb") as gz:
            while True:
                buf = fh.read(1 << 16)
                if not buf:
                    break
                gz.write(buf)
                if not bg:
                    bg = BG_MARKER in tail + buf
                    tail = buf[-len(BG_MARKER):]
        if not bg:
            tmp.unlink()
            nobg.write_bytes(b"")
            os.utime(nobg, ns=(stamp, stamp))
            return
        os.replace(tmp, dst)
        os.utime(dst, ns=(stamp, stamp))
        if nobg.exists():
            nobg.unlink()
        self._log(f"backed up {src.parent.name}")

    @staticmethod
    def valid_key(key: str | None) -> bool:
        return bool(key) and bool(KEY_RE.match(key))

    @staticmethod
    def _keys_in(d: Path) -> list[str]:
        if not d.is_dir():
            return []
        return [f.stem for f in d.glob("*.json") if KEY_RE.match(f.stem)]

    def report_keys(self) -> list[str]:
        return self._keys_in(self.reports)

    def deleted_report_keys(self) -> list[str]:
        return self._keys_in(self.deleted)

    def read_report(self, key: str | None) -> bytes | None:
        if not self.valid_key(key):
            return None
        p = self.reports / f"{key}.json"
        return p.read_bytes() if p.is_file() else None

    def save_report(self, key: str, data: bytes) -> None:
        if not self.valid_key(key):
            raise ValueError("bad key")
        with self._lock:
            self.reports.mkdir(parents=True, exist_ok=True)
            p = self.reports / f"{key}.json"
            tmp = p.with_name(p.name + ".tmp")
            tmp.write_bytes(data)
            os.replace(tmp, p)
            d = self.deleted / f"{key}.json"
            if d.exists():
                d.unlink()

    def delete_report(self, key: str | None) -> bool:
        if not self.valid_key(key):
            return False
        with self._lock:
            p = self.reports / f"{key}.json"
            if not p.is_file():
                return False
            self.deleted.mkdir(parents=True, exist_ok=True)
            os.replace(p, self.deleted / f"{key}.json")
            return True


# ---------------------------------------------------------------- noticing games that end

class GameWatch:
    """Reads what Hearthstone appends to its Power.log files; counts Battlegrounds games that end."""

    GAME_OVER = b"GameEntity tag=STATE value=COMPLETE"

    def __init__(self, log_dir_fn) -> None:
        self._log_dir = log_dir_fn
        self.offsets: dict[Path, int] = {}
        self.carry: dict[Path, bytes] = {}
        self.bg: dict[Path, bool] = {}
        # What is there already is not counted (the page reviews it on connecting), but it is read:
        # started during a game, the Bridge must know that game is Battlegrounds when it ends.
        for f in self.files():
            self.offsets[f] = 0
            self.bg[f] = False
            self._read(f)

    def _read(self, f: Path) -> int:
        """Read what was appended to f; returns how many Battlegrounds games ended in it."""
        try:
            size = f.stat().st_size
        except OSError:
            return 0
        start = self.offsets.get(f, 0)
        if size < start:  # a new file in place of the old one
            start, self.carry[f], self.bg[f] = 0, b"", False
        if size == start:
            return 0
        ended = 0
        try:
            with open(f, "rb") as fh:
                fh.seek(start)
                pending = self.carry.get(f, b"")
                left = size - start
                while left > 0:  # in blocks: a log can be 100 MB
                    block = fh.read(min(left, 1 << 22))
                    if not block:
                        break
                    left -= len(block)
                    data = pending + block
                    cut = data.rfind(b"\n") + 1
                    pending = data[cut:][-65536:]
                    ended += self._lines(f, data[:cut])
        except OSError:
            return ended
        self.offsets[f] = size
        self.carry[f] = pending
        return ended

    def _lines(self, f: Path, data: bytes) -> int:
        ended = 0
        for line in data.splitlines():
            if b"GameState." not in line:
                continue
            if b"CREATE_GAME" in line:
                self.bg[f] = False
            elif BG_MARKER in line:
                self.bg[f] = True
            elif self.GAME_OVER in line and self.bg.get(f):
                self.bg[f] = False
                ended += 1
        return ended

    def files(self) -> list[Path]:
        d = self._log_dir()
        if d is None or not d.is_dir():
            return []
        out = [s / "Power.log" for s in d.glob("Hearthstone_*") if (s / "Power.log").is_file()]
        if (d / "Power.log").is_file():
            out.append(d / "Power.log")
        return out

    def poll(self) -> int:
        """How many Battlegrounds games ended since the last call."""
        return sum(self._read(f) for f in self.files())


# ---------------------------------------------------------------- opening the page

_MAC_APPS = {"chrome": "Google Chrome", "firefox": "Firefox", "edge": "Microsoft Edge",
             "brave": "Brave Browser", "vivaldi": "Vivaldi"}
_WIN_EXES = {"chrome": "chrome.exe", "firefox": "firefox.exe", "edge": "msedge.exe",
             "brave": "brave.exe", "vivaldi": "vivaldi.exe"}


def _windows_browser_exe(browser: str) -> str | None:
    """The installed browser's program, from the registry (App Paths); never from the page."""
    exe = _WIN_EXES.get(browser)
    if not exe:
        return None
    try:
        import winreg
    except ImportError:
        return None
    for hive in (winreg.HKEY_CURRENT_USER, winreg.HKEY_LOCAL_MACHINE):
        try:
            with winreg.OpenKey(hive, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe}") as k:
                path, _ = winreg.QueryValueEx(k, "")
        except OSError:
            continue
        path = path.strip('"')
        if Path(path).name.lower() == exe and Path(path).is_file():
            return path
    return None


def open_page(url: str, browser: str | None) -> str:
    """Open url in the browser the page last ran in, else the default one; returns which."""
    if browser in KNOWN_BROWSERS:
        try:
            if sys.platform == "darwin":
                r = subprocess.run(["open", "-a", _MAC_APPS[browser], url], capture_output=True, timeout=15)
                if r.returncode == 0:
                    return browser
            elif sys.platform == "win32":
                exe = _windows_browser_exe(browser)
                if exe:
                    subprocess.Popen([exe, url], close_fds=True)
                    return browser
        except (OSError, subprocess.SubprocessError):
            pass
    webbrowser.open(url)
    return "default browser"


# ---------------------------------------------------------------- the bridge

def same_secret(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


def new_token() -> str:
    return base64.urlsafe_b64encode(secrets.token_bytes(32)).decode().rstrip("=")


def allowed_origin(origin: str | None) -> bool:
    if not origin:
        return False
    if origin == SITE_ORIGIN:
        return True
    try:
        u = urlsplit(origin)
        return u.scheme == "http" and u.hostname in ("127.0.0.1", "localhost")
    except ValueError:
        return False


class Bridge:
    def __init__(self, log_dir: Path | None, backup: Backup, settings: Path, log=print) -> None:
        self.log_dir = log_dir
        self.backup = backup
        self.settings = settings
        self.log = log
        self.token = self._load_or_create_token()
        self.browser = self._load_browser()
        self.game_ends = 0
        self.last_poll = 0.0
        self.port = 0
        self.auto_open = True  # open the page after a game when none is open
        self.httpd: ThreadingHTTPServer | None = None

    # -- token and browser kept between runs

    @property
    def token_file(self) -> Path:
        return self.settings / "token.txt"

    @property
    def browser_file(self) -> Path:
        return self.settings / "browser.txt"

    def _load_or_create_token(self) -> str:
        candidates = [self.token_file]
        hdt = hdt_settings_dir()
        if hdt:
            candidates.append(hdt / "BgAdvisorToken.txt")  # the HDT plugin's: paired pages keep working
        for f in candidates:
            try:
                kept = f.read_text(encoding="utf-8").strip()
            except OSError:
                continue
            if TOKEN_RE.match(kept):
                if f != self.token_file:
                    self._save(self.token_file, kept)
                return kept
        token = new_token()
        self._save(self.token_file, token)
        return token

    def reset_token(self) -> None:
        self.token = new_token()
        self._save(self.token_file, self.token)
        self.log("token reset")

    def _load_browser(self) -> str | None:
        for f in [self.browser_file] + ([hdt_settings_dir() / "BgAdvisor.txt"] if hdt_settings_dir() else []):
            try:
                b = f.read_text(encoding="utf-8").strip()
            except OSError:
                continue
            if b in KNOWN_BROWSERS:
                return b
        return None

    def _save(self, path: Path, text: str) -> None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            if path == self.token_file and os.name == "posix":
                os.chmod(path, 0o600)
        except OSError as e:
            self.log(f"could not save {path.name}: {e}")

    # -- serving

    def start(self) -> int:
        handler = type("Handler", (BridgeHandler,), {"bridge": self})
        for port in PORTS:
            try:
                self.httpd = QuietServer(("127.0.0.1", port), handler)
            except OSError:
                continue
            self.httpd.daemon_threads = True
            self.port = port
            threading.Thread(target=self.httpd.serve_forever, name="bridge-http", daemon=True).start()
            self.log(f"listening on 127.0.0.1:{port}")
            return port
        raise OSError(f"no free port in {PORTS.start}-{PORTS.stop - 1}")

    def stop(self) -> None:
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()

    def page_url(self) -> str:
        return f"{SITE_URL}#/bridge/{self.port}/{self.token}"

    def open_site(self) -> None:
        try:
            used = open_page(self.page_url(), self.browser)
            self.log(f"opened the review page in {used}")
        except Exception as e:  # noqa: BLE001 - never stop the bridge over a browser
            self.log(f"could not open the browser: {e}")

    def listing(self, all_sessions: bool = False) -> list[tuple[str, Path]]:
        """(source, file) of Power.log in the most recent sessions, oldest first. The source is the
        same whether the file is still in Logs or only in the backup (the game's id uses it)."""
        d = self.log_dir
        live = d is not None and d.is_dir()
        root = d.name if live else "Logs"
        sessions: dict[str, Path] = {}
        try:
            for name in self.backup.log_sessions():
                f = self.backup.log_backup(name)
                if f:
                    sessions[name] = f
        except OSError:
            pass
        if live:
            for s in d.glob("Hearthstone_*"):
                if (s / "Power.log").is_file():
                    sessions[s.name] = s / "Power.log"
        names = sorted(sessions)  # ordinal, like the plugin
        if not all_sessions:
            names = names[-RECENT_SESSIONS:]
        out = [(f"{root}/{n}/Power.log", sessions[n]) for n in names]
        if live and (d / "Power.log").is_file():  # older clients write Logs/Power.log
            out.append((f"{root}/Power.log", d / "Power.log"))
        return out

    def status(self, authorized: bool) -> dict:
        if not authorized:
            return {"name": NAME, "version": VERSION, "port": self.port, "auth": "required"}
        d = self.log_dir

        def count(fn) -> int:
            try:
                return len(fn())
            except OSError:
                return 0
        return {"name": NAME, "version": VERSION, "port": self.port, "gameEnds": self.game_ends,
                "logDir": str(d) if d else None, "logDirOk": bool(d and d.is_dir()),
                "browser": self.browser, "backupDir": str(self.backup.root),
                "logBackups": count(self.backup.log_sessions), "reports": count(self.backup.report_keys)}

    def page_browser(self, browser: str | None) -> None:
        if browser in KNOWN_BROWSERS and browser != self.browser:
            self.browser = browser
            self._save(self.browser_file, browser)
            self.log(f"browser: {browser}")

    # -- game ends

    def game_ended(self) -> None:
        self.game_ends += 1
        self.log(f"Battlegrounds game ended ({self.game_ends})")
        threading.Timer(6.0, lambda: self.backup.backup_logs(self.log_dir)).start()

        def maybe_open() -> None:
            if self.auto_open and time.time() - self.last_poll > 12:  # no page is open: open one
                self.open_site()
        threading.Timer(4.0, maybe_open).start()


class QuietServer(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address) -> None:
        exc = sys.exc_info()[1]
        if not isinstance(exc, (ConnectionError, TimeoutError)):  # a page that went away: normal
            super().handle_error(request, client_address)


class BridgeHandler(BaseHTTPRequestHandler):
    bridge: Bridge
    protocol_version = "HTTP/1.1"
    timeout = 15
    server_version = "BgAdvisorBridge/" + VERSION
    sys_version = ""

    def log_message(self, fmt, *args) -> None:  # quiet: the bridge logs what matters itself
        pass

    # -- helpers

    @property
    def origin(self) -> str | None:
        return self.headers.get("Origin")

    def _cors(self, preflight: bool = False) -> None:
        o = self.origin
        if not allowed_origin(o):
            return
        self.send_header("Access-Control-Allow-Origin", o)
        self.send_header("Vary", "Origin")
        if preflight:
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
            self.send_header("Access-Control-Allow-Private-Network", "true")
            self.send_header("Access-Control-Max-Age", "600")

    def _send(self, status: int, ctype: str | None, body: bytes, cors: bool = True,
              keep_alive: bool = True, preflight: bool = False) -> None:
        self.send_response(status)
        if ctype:
            self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if keep_alive:
            self.send_header("Connection", "keep-alive")
            self.send_header("Keep-Alive", "timeout=15")
        else:
            self.send_header("Connection", "close")
            self.close_connection = True
        if cors:
            self._cors(preflight)
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def _json(self, obj, status: int = 200) -> None:
        self._send(status, "application/json", json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def _refuse(self, status: int, text: str) -> None:
        self._send(status, "text/plain", text.encode(), cors=False, keep_alive=False)

    def _unauthorized(self, keep_alive: bool = True) -> None:
        self._send(401, "application/json", b'{"error":"token"}', keep_alive=keep_alive)

    def _authorized(self) -> bool:
        auth = self.headers.get("Authorization") or ""
        token = self.bridge.token
        if not token or not auth.startswith("Bearer "):
            return False
        return same_secret(auth[len("Bearer "):].strip(), token)

    def _query(self) -> tuple[str, dict[str, str]]:
        u = urlsplit(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query, keep_blank_values=True).items()}
        return u.path, q

    def _checks(self) -> bool:
        """Host and Origin checks shared by every method; False when refused (already answered)."""
        host = self.headers.get("Host")
        port = self.bridge.port
        if host not in (f"127.0.0.1:{port}", f"localhost:{port}"):
            self._refuse(403, "bad host")
            return False
        if self.origin and not allowed_origin(self.origin):
            self._refuse(403, "origin not allowed")
            return False
        return True

    def _content_length(self) -> int | None:
        try:
            n = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            return None
        return n if 0 <= n <= MAX_REPORT_BYTES else None

    # -- methods

    def do_OPTIONS(self) -> None:
        if self._checks():
            self._send(204, None, b"", preflight=True)

    def do_POST(self) -> None:
        self._write()

    def do_DELETE(self) -> None:
        self._write()

    def do_PUT(self) -> None:
        if self._checks():
            self._send(405, "text/plain", b"method not allowed", keep_alive=False)

    do_PATCH = do_PUT

    def _write(self) -> None:
        if not self._checks():
            return
        if not allowed_origin(self.origin):  # writes only from the web app, never without an Origin
            self._refuse(403, "origin required")
            return
        n = self._content_length()
        if not self._authorized():
            if n is None:
                self._unauthorized(keep_alive=False)
                return
            self.rfile.read(n)  # dropped, so the page still gets its 401 on this connection
            self._unauthorized()
            return
        if n is None:
            self._send(413, "text/plain", b"body too large", cors=False, keep_alive=False)
            return
        body = self.rfile.read(n)
        path, q = self._query()
        key = q.get("key")
        b = self.bridge.backup
        if path != "/report" or not b.valid_key(key):
            self._send(404, "text/plain", b"not found")
            return
        if self.command == "DELETE":
            self._json({"deleted": b.delete_report(key)})
            return
        if not body.startswith(b"{"):
            self._send(400, "text/plain", b"JSON object expected")
            return
        b.save_report(key, body)
        self._json({"saved": True})

    def do_GET(self) -> None:
        if not self._checks():
            return
        br = self.bridge
        path, q = self._query()
        authorized = self._authorized()
        if path == "/status" and not authorized:
            self._json(br.status(False))
            return
        if not authorized:
            self._unauthorized()
            return
        if path == "/status":
            br.last_poll = time.time()
            br.page_browser(q.get("browser"))
            self._json(br.status(True))
        elif path == "/logs":
            items = []
            for source, f in br.listing(q.get("all") == "1"):
                try:
                    st = f.stat()
                    size = Backup.original_size(f) if f.name.endswith(".gz") else st.st_size
                except OSError:
                    continue
                modified = datetime.fromtimestamp(st.st_mtime, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.%f0Z")
                items.append({"source": source, "size": size, "modified": modified})
            self._json(items)
        elif path == "/log":
            self._send_log(q.get("source"))
        elif path == "/reports":
            b = br.backup
            self._json(b.deleted_report_keys() if q.get("deleted") == "1" else b.report_keys())
        elif path == "/report":
            data = br.backup.read_report(q.get("key"))
            if data is None:
                self._send(404, "text/plain", b"no such report")
            else:
                self._send(200, "application/json; charset=utf-8", data)
        else:
            self._send(404, "text/plain", b"not found")

    def _send_log(self, source: str | None) -> None:
        hit = next((f for s, f in self.bridge.listing(True) if s == source), None)
        if hit is None:
            self._send(404, "text/plain", b"not a recent Power.log")
            return
        gz_ok = "gzip" in (self.headers.get("Accept-Encoding") or "").lower()
        from_backup = hit.name.endswith(".gz")
        try:
            fh = open(hit, "rb")
        except OSError:
            self._send(404, "text/plain", b"not a recent Power.log")
            return
        with fh:
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "keep-alive")
            self.send_header("Keep-Alive", "timeout=15")
            if gz_ok:
                self.send_header("Content-Encoding", "gzip")
            self._cors()
            self.end_headers()
            sent = 0

            def chunk(b: bytes) -> None:
                nonlocal sent
                if b:
                    self.wfile.write(f"{len(b):x}\r\n".encode() + b + b"\r\n")
                    sent += len(b)

            if from_backup and gz_ok:  # already gzip: as is
                src, z = fh, None
            elif from_backup:
                src, z = gzip.GzipFile(fileobj=fh), None
            else:
                src, z = fh, (zlib.compressobj(1, zlib.DEFLATED, 31) if gz_ok else None)
            while True:
                buf = src.read(1 << 16)
                if not buf:
                    break
                chunk(z.compress(buf) if z else buf)
            if z:
                chunk(z.flush())
            self.wfile.write(b"0\r\n\r\n")
            self.wfile.flush()
        self.bridge.log(f"sent {source}{' from the backup' if from_backup else ''} ({sent} bytes{', gzip' if gz_ok else ''})")


# ---------------------------------------------------------------- main

def running_bridge() -> int | None:
    """The port of a bridge already running on this computer, or None."""
    for port in PORTS:
        try:
            with urlopen(Request(f"http://127.0.0.1:{port}/status"), timeout=1) as r:
                if json.load(r).get("name") == NAME:
                    return port
        except (OSError, ValueError):
            continue
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="BG Advisor Bridge: hands Hearthstone's Power.log to the bg_advisor web page.")
    ap.add_argument("--log-dir", help="Hearthstone's Logs folder (default: found automatically)")
    ap.add_argument("--backup-dir", help="backup folder (default: Documents/BG Advisor)")
    ap.add_argument("--reset-token", action="store_true",
                    help="make a new token: pages paired before must be opened from here again")
    ap.add_argument("--no-browser", action="store_true", help="never open the browser by itself")
    ap.add_argument("--no-log-config", action="store_true", help="do not change Hearthstone's log.config and client.config")
    ap.add_argument("--interval", type=float, default=2.0, help="seconds between log checks")
    args = ap.parse_args(argv)

    settings = settings_dir()
    settings.mkdir(parents=True, exist_ok=True)
    log_file = settings / "bridge.log"

    def log(msg: str) -> None:
        line = f"[{time.strftime('%H:%M:%S')}] {msg}"
        print(line, flush=True)
        try:
            if log_file.exists() and log_file.stat().st_size > 1 << 20:
                shutil.move(str(log_file), str(log_file.with_suffix(".old.log")))
            with open(log_file, "a", encoding="utf-8") as f:
                f.write(line + "\n")
        except OSError:
            pass

    log_dir = find_log_dir(args.log_dir)
    backup = Backup(Path(args.backup_dir) if args.backup_dir else documents_dir() / "BG Advisor", log)
    bridge = Bridge(log_dir, backup, settings, log)
    bridge.auto_open = not args.no_browser
    if args.reset_token:
        bridge.reset_token()

    other = running_bridge()
    if other is not None:
        log(f"BG Advisor Bridge is already running (port {other}); opening the review page.")
        bridge.port = other
        if args.reset_token:
            log("restart the running one for the new token to apply.")
        elif not args.no_browser:
            bridge.open_site()
        return 0

    if not args.no_log_config:
        try:
            if ensure_power_log(log_config_path()):
                log(f"turned on Power.log in {log_config_path()}: restart Hearthstone if it is running.")
        except OSError as e:
            log(f"could not update Hearthstone's log.config ({e}); turn on its [Power] log by hand.")
        client = client_config_path(log_dir)
        try:
            if ensure_log_size(client):
                log(f"lifted the log size limit in {client}: restart Hearthstone if it is running.")
        except OSError as e:
            log(f"could not update {client} ({e}); games may be cut off at 10 MB. "
                "Run the Bridge once as administrator, or add these two lines to that file:")
            log("  [Log]")
            log("  FileSizeLimit.Int=-1")

    try:
        bridge.start()
    except OSError as e:
        log(f"could not start: {e}")
        return 1
    if log_dir is None or not log_dir.is_dir():
        log(f"Hearthstone's Logs folder was not found ({log_dir}); use --log-dir. Backups still work.")
    else:
        log(f"Hearthstone logs: {log_dir}")
    log(f"backup: {backup.root}")
    threading.Thread(target=backup.backup_logs, args=(log_dir,), daemon=True).start()

    watch = GameWatch(lambda: bridge.log_dir)
    if not args.no_browser:
        time.sleep(5)  # an open page reconnects by itself: open one only if none asked
        if time.time() - bridge.last_poll > 12:
            bridge.open_site()
    log("running: every Battlegrounds game is reviewed when it ends (Ctrl+C or close this window to stop)")
    try:
        while True:
            time.sleep(args.interval)
            try:
                n = watch.poll()
            except Exception as e:  # noqa: BLE001 - keep watching
                log(f"reading the logs failed: {e}")
                continue
            for _ in range(n):
                bridge.game_ended()
    except KeyboardInterrupt:
        log("stopped")
    finally:
        bridge.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
