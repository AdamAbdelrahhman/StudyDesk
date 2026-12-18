#!/usr/bin/env python3
"""Drives the installed StudyDesk app on an emulator and records what the
on-screen keyboard does to the private lesson form and the import dialog.

Every step takes a screenshot and dumps the UI tree, so the run leaves evidence
behind: does the focused field stay above the keyboard, and is Save visible.

Usage: android-keyboard-proof.py <package-name> <output-dir>
"""

import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET

PKG = sys.argv[1]
OUT = sys.argv[2]
os.makedirs(OUT, exist_ok=True)

SCREEN = [1080, 2400]


def sh(args, binary=False):
    r = subprocess.run(args, capture_output=True)
    if binary:
        return r.stdout
    return r.stdout.decode("utf-8", "replace")


def adb(*args):
    return sh(["adb"] + list(args))


def log(msg):
    print(msg, flush=True)


def shot(name):
    path = os.path.join(OUT, name + ".png")
    with open(path, "wb") as f:
        f.write(adb("exec-out", "screencap", "-p"))
    log("shot " + path)


def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    raw = adb("exec-out", "cat", "/sdcard/ui.xml")
    if not raw.strip():
        return []
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        return []
    out = []
    for n in root.iter("node"):
        text = " ".join(x for x in [(n.get("text") or ""), (n.get("content-desc") or "")] if x).strip()
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds") or "")
        if not m:
            continue
        x1, y1, x2, y2 = (int(v) for v in m.groups())
        out.append(
            {
                "text": text,
                "cx": (x1 + x2) // 2,
                "cy": (y1 + y2) // 2,
                "area": max(1, (x2 - x1) * (y2 - y1)),
            }
        )
    return out


def dump(name):
    path = os.path.join(OUT, name + ".xml")
    raw = adb("exec-out", "cat", "/sdcard/ui.xml")
    with open(path, "w") as f:
        f.write(raw)
    log("dump " + path)


def find(needle):
    needle = needle.lower()
    hits = [n for n in nodes() if needle in n["text"].lower()]
    if not hits:
        return None
    hits.sort(key=lambda n: n["area"])
    return hits[0]


def swipe_up():
    w, h = SCREEN
    adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.72)), str(w // 2), str(int(h * 0.30)), "300")


def tap_text(needle, scrolls=6, wait=1.6, label=None):
    label = label or needle
    for attempt in range(scrolls + 1):
        node = find(needle)
        if node:
            adb("shell", "input", "tap", str(node["cx"]), str(node["cy"]))
            log("tap '%s' at %d,%d" % (label, node["cx"], node["cy"]))
            time.sleep(wait)
            return True
        if attempt < scrolls:
            log("'%s' not on screen, scrolling" % label)
            swipe_up()
            time.sleep(0.8)
    log("MISS '%s' not found" % label)
    return False


def tap_xy(x, y, wait=1.6, label=""):
    adb("shell", "input", "tap", str(x), str(y))
    log("tap %s at %d,%d" % (label, x, y))
    time.sleep(wait)


def keyboard_state(tag):
    ime = adb("shell", "dumpsys", "input_method")
    shown = re.findall(r"mInputShown=(\w+)", ime)
    request = re.findall(r"mShowRequested=(\w+)", ime)
    log("keyboard[%s] inputShown=%s showRequested=%s" % (tag, shown[:2], request[:2]))
    focused = adb("shell", "dumpsys", "window")
    m = re.search(r"mCurrentFocus=(\S+)", focused)
    log("keyboard[%s] focus=%s" % (tag, m.group(1) if m else "?"))


def wait_for(needle, seconds=90):
    end = time.time() + seconds
    while time.time() < end:
        if find(needle):
            return True
        time.sleep(2)
    return False


def main():
    size = adb("shell", "wm", "size")
    m = re.search(r"(\d+)x(\d+)", size)
    if m:
        SCREEN[0], SCREEN[1] = int(m.group(1)), int(m.group(2))
    log("screen %dx%d" % (SCREEN[0], SCREEN[1]))
    log("imes: " + adb("shell", "ime", "list", "-s").replace("\n", " "))

    adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
    adb("logcat", "-c")
    adb("shell", "am", "force-stop", PKG)
    time.sleep(1)
    adb(
        "shell", "am", "start", "-W", "-n", PKG + "/.MainActivity",
        "--ez", "studydesk_viewport_probe", "true",
    )

    if not wait_for("without an account", 120):
        log("login screen never showed the guest button; dumping what is there")
        shot("00-no-guest-button")
        dump("00-no-guest-button")
        return 2
    time.sleep(2)
    shot("01-launch")
    dump("01-launch")

    tap_text("without an account", wait=4)
    shot("02-app-shell")
    dump("02-app-shell")

    tap_text("calendar", wait=2.5)
    shot("03-calendar")
    dump("03-calendar")

    if not tap_text("add private lesson", wait=2):
        shot("03b-no-add-button")
        dump("03b-no-add-button")
        return 3
    shot("04-private-dialog")
    dump("04-private-dialog")

    # Focus the subject field through its label, the way a finger would.
    tap_text("subject", wait=2.5)
    keyboard_state("subject")
    shot("05-private-keyboard-subject")
    dump("05-private-keyboard-subject")

    adb("shell", "input", "text", "Physics")
    time.sleep(1)
    keyboard_state("subject-typed")
    shot("06-private-typed")
    dump("06-private-typed")

    tap_text("length", wait=2.5)
    keyboard_state("length")
    shot("07-private-keyboard-length")
    dump("07-private-keyboard-length")

    tap_text("cancel", wait=2)
    shot("08-private-closed")

    tap_text("import schedule", wait=2)
    shot("09-import-dialog")
    dump("09-import-dialog")

    node = find("date,start,end")
    if node:
        tap_xy(node["cx"], node["cy"], wait=2.5, label="import textarea")
    else:
        tap_xy(SCREEN[0] // 2, int(SCREEN[1] * 0.60), wait=2.5, label="import textarea (fallback)")
    keyboard_state("import")
    shot("10-import-keyboard")
    dump("10-import-keyboard")

    adb("shell", "input", "text", "2026-12-20,15:30,16:10,Physics,Test%slesson,heavy" % " ")
    time.sleep(1)
    shot("11-import-typed")
    dump("11-import-typed")

    log("== web console probe lines ==")
    lg = adb("logcat", "-d")
    with open(os.path.join(OUT, "logcat.txt"), "w") as f:
        f.write(lg)
    for line in lg.splitlines():
        if "SDPROBE" in line or "StudyDeskInsets" in line:
            log(line)
    return 0


if __name__ == "__main__":
    sys.exit(main())
