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


def adb(*args):
    return subprocess.run(["adb"] + list(args), capture_output=True).stdout.decode("utf-8", "replace")


def adb_bytes(*args):
    return subprocess.run(["adb"] + list(args), capture_output=True).stdout


def log(msg):
    print(msg, flush=True)


def shot(name):
    path = os.path.join(OUT, name + ".png")
    with open(path, "wb") as f:
        f.write(adb_bytes("exec-out", "screencap", "-p"))
    log("shot " + path)


def nodes():
    # uiautomator refuses to dump while a dialog is animating, and then the
    # file on the device is the previous screen. Delete it first so a failed
    # dump can never be mistaken for the current one.
    for attempt in range(3):
        adb("shell", "rm", "-f", "/sdcard/ui.xml")
        out = adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
        if "dumped to" in out:
            break
        time.sleep(1)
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
        w, h = x2 - x1, y2 - y1
        if w < 8 or h < 8:
            continue
        out.append(
            {
                "text": text,
                "cx": (x1 + x2) // 2,
                "cy": (y1 + y2) // 2,
                "top": y1,
                "h": h,
                "area": w * h,
            }
        )
    return out


def dump(name):
    path = os.path.join(OUT, name + ".xml")
    with open(path, "w") as f:
        f.write(adb("exec-out", "cat", "/sdcard/ui.xml"))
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


def swipe_down():
    w, h = SCREEN
    adb("shell", "input", "swipe", str(w // 2), str(int(h * 0.30)), str(w // 2), str(int(h * 0.72)), "300")


def scroll_to_top(times=4):
    for _ in range(times):
        swipe_down()
        time.sleep(0.7)
    time.sleep(0.6)


def tap_steady(needle, wait=1.6, label=None):
    """Taps the element carrying this text. Re-reads the screen first, and
    scrolls the target up when it sits low, because the floating AI button
    covers the bottom right corner of every page."""
    label = label or needle
    node = find(needle)
    if not node:
        return False
    for attempt in range(4):
        if node["cy"] < int(SCREEN[1] * 0.80):
            break
        log("'%s' sits under the floating button, scrolling it up" % label)
        swipe_up()
        time.sleep(0.9)
        found = find(needle)
        if not found:
            return False
        node = found
    time.sleep(0.4)
    again = find(needle)
    if again:
        node = again
    adb("shell", "input", "tap", str(node["cx"]), str(node["cy"]))
    log("tap '%s' at %d,%d" % (label, node["cx"], node["cy"]))
    time.sleep(wait)
    return True


def tap_text(needle, scrolls=5, wait=1.6, label=None):
    """Taps the smallest visible element carrying this text, scrolling down
    first and then back up, so a control is found wherever it sits."""
    label = label or needle
    if tap_steady(needle, wait=wait, label=label):
        return True
    for direction, scroll in (("down", swipe_up), ("up", swipe_down)):
        for attempt in range(scrolls):
            log("'%s' not on screen, scrolling %s" % (label, direction))
            scroll()
            time.sleep(0.8)
            if tap_steady(needle, wait=wait, label=label):
                return True
    log("MISS '%s' not found" % label)
    return False


def tap_xy(x, y, wait=1.6, label=""):
    adb("shell", "input", "tap", str(x), str(y))
    log("tap %s at %d,%d" % (label, x, y))
    time.sleep(wait)


def focus_field(label_text, wait=3):
    """Tap a field through its label, then just below the label if the
    keyboard did not come up (the label text is small and the field sits under
    it)."""
    node = find(label_text)
    if not node:
        log("MISS field label '%s'" % label_text)
        return False
    adb("shell", "input", "tap", str(node["cx"]), str(node["cy"]))
    log("tap label '%s' at %d,%d" % (label_text, node["cx"], node["cy"]))
    time.sleep(wait)
    if ime_shown():
        return True
    y = node["top"] + node["h"] + int(node["h"] * 1.4)
    adb("shell", "input", "tap", str(node["cx"]), str(y))
    log("tap field under '%s' at %d,%d" % (label_text, node["cx"], y))
    time.sleep(wait)
    return ime_shown()


def ime_shown():
    return "mInputShown=true" in adb("shell", "dumpsys", "input_method")


def keyboard_state(tag):
    ime = adb("shell", "dumpsys", "input_method")
    shown = re.findall(r"mInputShown=(\w+)", ime)
    request = re.findall(r"mShowRequested=(\w+)", ime)
    log("keyboard[%s] inputShown=%s showRequested=%s" % (tag, shown[:2], request[:2]))


def wait_for(needle, seconds=120):
    end = time.time() + seconds
    while time.time() < end:
        if find(needle):
            return True
        time.sleep(2)
    return False


def hide_keyboard():
    adb("shell", "input", "keyevent", "4")
    time.sleep(1.2)


def main():
    adb("shell", "wm", "size", "1080x2400")
    adb("shell", "wm", "density", "420")
    time.sleep(1)
    sizes = [(int(a), int(b)) for a, b in re.findall(r"(\d+)x(\d+)", adb("shell", "wm", "size"))]
    if sizes:
        SCREEN[0], SCREEN[1] = max(sizes)
    log("screen %dx%d" % (SCREEN[0], SCREEN[1]))
    log("imes: " + adb("shell", "ime", "list", "-s").replace("\n", " "))

    adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
    adb("logcat", "-c")

    # The app loads the live site, so the emulator needs DNS before it starts.
    for _ in range(30):
        if "0% packet loss" in adb("shell", "ping", "-c", "1", "-W", "2", "adamabdelrahhman.github.io"):
            log("network is up")
            break
        time.sleep(2)

    for attempt in range(1, 4):
        adb("shell", "am", "force-stop", PKG)
        time.sleep(1)
        adb(
            "shell", "am", "start", "-W", "-n", PKG + "/.MainActivity",
            "--ez", "studydesk_viewport_probe", "true",
        )
        if wait_for("without an account", 75):
            break
        log("no sign-in screen on attempt %d" % attempt)
        shot("00-attempt%d" % attempt)
        dump("00-attempt%d" % attempt)
    else:
        log("the app never reached the sign-in screen")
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

    for attempt in range(1, 4):
        if not tap_text("add private lesson", wait=2):
            shot("03b-no-add-button")
            dump("03b-no-add-button")
            return 3
        if wait_for("start time", 15):
            break
        log("the private lesson dialog did not open on attempt %d" % attempt)
        hide_keyboard()
        scroll_to_top()
    else:
        shot("04b-dialog-missing")
        dump("04b-dialog-missing")
        return 4
    shot("04-private-dialog")
    dump("04-private-dialog")

    if not wait_for("start time", 20):
        log("the private lesson dialog did not open")
        shot("04b-dialog-missing")
        dump("04b-dialog-missing")
        return 4

    # Focus the subject field the way a finger would.
    focus_field("subject")
    keyboard_state("subject")
    shot("05-private-keyboard-subject")
    dump("05-private-keyboard-subject")

    adb("shell", "input", "text", "Physics")
    time.sleep(1)
    keyboard_state("subject-typed")
    shot("06-private-typed")
    dump("06-private-typed")

    focus_field("length")
    keyboard_state("length")
    shot("07-private-keyboard-length")
    dump("07-private-keyboard-length")

    hide_keyboard()
    shot("08-keyboard-hidden")
    tap_text("cancel", wait=2)
    scroll_to_top()
    shot("09-private-closed")
    dump("09-private-closed")

    tap_text("import schedule", wait=2)
    shot("10-import-dialog")
    dump("10-import-dialog")

    # The import dialog is a tall sheet: the paste box sits under the file
    # drop zone, so scroll inside it until the box is on screen, then tap it.
    if not (find("drop a file here") or find("import schedule")):
        log("the import dialog is not open")
        shot("10b-import-dialog-missing")
        dump("10b-import-dialog-missing")
        return 5
    for attempt in range(4):
        box = find("date,start,end")
        if box:
            tap_xy(box["cx"], box["cy"], wait=2.5, label="import paste box")
            if ime_shown():
                break
        log("paste box not on screen yet, scrolling the dialog")
        swipe_up()
        time.sleep(1.2)
    else:
        for share in (0.55, 0.62, 0.68):
            tap_xy(SCREEN[0] // 2, int(SCREEN[1] * share), wait=2.5, label="import paste box %.2f" % share)
            if ime_shown():
                break
    keyboard_state("import")
    shot("11-import-keyboard")
    dump("11-import-keyboard")

    adb("shell", "input", "text", "2026-12-20,15:30,16:10,Physics,Test%slesson,heavy" % " ")
    time.sleep(1)
    shot("12-import-typed")
    dump("12-import-typed")

    hide_keyboard()
    shot("13-import-keyboard-hidden")

    lg = adb("logcat", "-d")
    with open(os.path.join(OUT, "logcat.txt"), "w") as f:
        f.write(lg)
    log("== probe lines ==")
    for line in lg.splitlines():
        if "SDPROBE" in line or "StudyDeskInsets" in line:
            log(line)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception:
        import traceback

        traceback.print_exc()
        try:
            shot("99-crash")
            lg = adb("logcat", "-d")
            with open(os.path.join(OUT, "logcat.txt"), "w") as f:
                f.write(lg)
        except Exception:
            pass
        sys.exit(1)
