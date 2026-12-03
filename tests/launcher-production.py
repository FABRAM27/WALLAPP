"""Exercise the extracted launcher's GUI path under Mono and an isolated X server."""

import argparse
from contextlib import contextmanager
import ctypes
import os
from pathlib import Path
import re
import select
import shutil
import socket
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import ProxyHandler, build_opener

ORIGIN = "http://127.0.0.1:48721/"
WWW = build_opener(ProxyHandler({}))


@contextmanager
def running(args, **options):
    with subprocess.Popen(args, **options) as process:
        try:
            yield process
        finally:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=4)
                except subprocess.TimeoutExpired:
                    process.kill()


@contextmanager
def virtual_display(xvfb):
    read_fd, write_fd = os.pipe()
    with os.fdopen(read_fd) as output, os.fdopen(write_fd, "w") as writer:
        args = [xvfb, "-displayfd", str(write_fd), "-screen", "0", "1024x768x24", "-nolisten", "tcp", "-ac"]
        with running(args, pass_fds=(write_fd,)):
            writer.close()
            if not select.select([read_fd], [], [], 6)[0]:
                raise RuntimeError("Xvfb did not open a display.")
            number = output.readline().strip()
            if not number.isdecimal():
                raise RuntimeError("Xvfb did not report a display number.")
            yield ":" + number


def close_window(display_name, window):
    class ClientMessage(ctypes.Structure):
        _fields_ = [
            ("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int),
            ("display", ctypes.c_void_p), ("window", ctypes.c_ulong), ("message_type", ctypes.c_ulong),
            ("format", ctypes.c_int), ("data", ctypes.c_long * 5),
        ]

    class Event(ctypes.Union):
        _fields_ = [("message", ClientMessage), ("pad", ctypes.c_long * 24)]

    x11 = ctypes.CDLL("libX11.so.6")
    x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
    x11.XOpenDisplay.restype = ctypes.c_void_p
    x11.XCloseDisplay.argtypes = [ctypes.c_void_p]
    x11.XFlush.argtypes = [ctypes.c_void_p]
    x11.XInternAtom.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
    x11.XInternAtom.restype = ctypes.c_ulong
    x11.XSendEvent.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_long, ctypes.POINTER(Event)]
    display = x11.XOpenDisplay(display_name.encode())
    if not display:
        raise RuntimeError("Could not open isolated display.")
    try:
        event = Event()
        event.message.type = 33  # X11 ClientMessage
        event.message.window = window
        event.message.message_type = x11.XInternAtom(display, b"WM_PROTOCOLS", 0)
        event.message.format = 32
        event.message.data[0] = x11.XInternAtom(display, b"WM_DELETE_WINDOW", 0)
        if not x11.XSendEvent(display, window, 0, 0, ctypes.byref(event)):
            raise RuntimeError("Could not close Wallapp's address window.")
        x11.XFlush(display)
    finally:
        x11.XCloseDisplay(display)


def address_window(display):
    windows = subprocess.check_output(["xwininfo", "-display", display, "-root", "-tree"], text=True)
    match = re.search(r'(0x[0-9a-f]+) "Wallapp"', windows)
    return int(match[1], 16) if match else None


def wait_for(check, description):
    for _ in range(65):
        value = check()
        if value:
            return value
        time.sleep(0.1)
    raise RuntimeError(description)


def read(path):
    with WWW.open(ORIGIN + path, timeout=1) as response:
        return response.read()


def exercise(args, work, display):
    executable = args.package / "Start Wallapp.exe"
    opener_call = work / "browser-url"
    client_path = work / "bin"
    client_path.mkdir()
    if args.scenario == "browser-opens":
        opener = client_path / "xdg-open"
        opener.write_text('#!/bin/sh\nprintf "%s\\n" "$1" > "$WALLAPP_TEST_BROWSER_URL"\n')
        opener.chmod(0o700)
    launch_env = {**os.environ, "PATH": str(client_path), "DISPLAY": display, "XDG_DATA_HOME": str(work),
                  "WALLAPP_TEST_BROWSER_URL": str(opener_call)}
    with running([args.mono, executable], env=launch_env) as launcher:
        if args.scenario == "browser-opens":
            opened_url = wait_for(lambda: opener_call.read_text().strip() if opener_call.exists() else "",
                                  "The launcher did not invoke the browser.")
            assert opened_url == ORIGIN
            assert address_window(display) is None
        else:
            window = wait_for(lambda: address_window(display), "Fallback window did not appear.")
            assert read("wallapp-instance") == ("Wallapp-local-" + args.version).encode()
            close_window(display, window)
            wait_for(lambda: not address_window(display), "Fallback window did not close.")
        assert launcher.poll() is None
        assert read("wallapp-instance") == ("Wallapp-local-" + args.version).encode()
        assert read("") == (args.package / "app/index.html").read_bytes()
        assert read("ui.js") == (args.package / "app/ui.js").read_bytes()
        print("PASS", args.version, args.scenario, ORIGIN)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", type=Path, help="Directory extracted from Wallapp-Windows.zip")
    parser.add_argument("--version", required=True)
    parser.add_argument("--scenario", required=True, choices=("browser-opens", "browser-unavailable"))
    parser.add_argument("--xvfb", default=shutil.which("Xvfb"))
    parser.add_argument("--mono", default=shutil.which("mono"), help="Path to the Mono binary")
    args = parser.parse_args()
    args.package = args.package.resolve()
    if not args.mono or not args.xvfb or not shutil.which("xwininfo"):
        parser.error("Install Mono and Xvfb with xwininfo in the Linux development environment.")
    with socket.socket() as client:
        if client.connect_ex(("127.0.0.1", 48721)) == 0:
            parser.error("The production port is busy. Use an isolated development environment.")
    with TemporaryDirectory(prefix="wallapp-launcher-qa-") as work, virtual_display(args.xvfb) as display:
        exercise(args, Path(work), display)


if __name__ == "__main__":
    main()
