#!/usr/bin/env python3
"""Drive a silent macOS game run from a step script, for animation tests.

The game runs with ALSOFT_DRIVERS=null and LT_NO_RAISE=1, so it makes no sound and does not take the focus.
LT_RUNDIR sets the run dir (default: build-macos/rundir of this repository).
LT_TESTOUT sets the directory of the logs and frames (default: /tmp/anim-test).
TS sets the time scale (default 4). DUMP_EVERY sets the frame dump period in frames (default 10).

usage: anim_drive.py <world | load:<save>> <logname> <steps.txt> [timeout in seconds]
Steps (one per line):
  wait <regex> [seconds]   wait for a new log line that matches
  sleep <seconds>
  cmd <level command>      appended to the command file (sent at the next flush)
  flush                    write the pending commands
  key <input line>         appended to the input file, written at once
  shot <name>              copy the last dumped frame to shots/<name>.png (needs ImageMagick)
  grab <regex>             wait for a log line that matches and keep its group 1 as $Z for the next steps
"""
import os, re, shutil, signal, subprocess, sys, time

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RUN = os.environ.get("LT_RUNDIR", os.path.join(REPO, "build-macos", "rundir"))
OUT = os.environ.get("LT_TESTOUT", "/tmp/anim-test")
world, logname, steps = sys.argv[1], sys.argv[2], sys.argv[3]
total = float(sys.argv[4]) if len(sys.argv) > 4 else 300
os.makedirs(f"{OUT}/shots", exist_ok=True)
for f in ("animcmd.txt", "animinput.txt"):
    try: os.remove(f"{RUN}/{f}")
    except FileNotFoundError: pass
frame = f"{OUT}/frame-{logname}.ppm"
env = dict(os.environ, ALSOFT_DRIVERS="null", LT_NO_RAISE="1", LT_CONSOLE_STDERR="1",
           LT_DEBUG_ANIM="1", LT_DEBUG_DIALOGUE="1", LT_DEBUG_COMMANDS="1",
           LT_DEBUG_CMDFILE="animcmd.txt", LT_DEBUG_INPUTFILE="animinput.txt",
           LT_GL_DUMP=frame, LT_GL_DUMP_EVERY=os.environ.get("DUMP_EVERY", "10"))
ts = os.environ.get("TS", "4")
log = open(f"{OUT}/{logname}.log", "wb")
args = ["./Lithtech", "-rez", "GameDLL.rez", "-rez", "Gamep3.rez", "-rez", "Gamep4.rez", "-rez", "gamep5.rez",
        "-rez", "gamep6.rez", "+TimeScale", ts]
if world.startswith("load:"):
    args += ["+load", world[5:]]
else:
    args += ["+runworld", "worlds/retailsingleplayer/" + world]
p = subprocess.Popen(args, cwd=RUN, env=env, stdout=log, stderr=subprocess.STDOUT)
start = time.time()
pos = 0
pending = []
vars_ = {}

def newlines():
    global pos
    with open(f"{OUT}/{logname}.log", "rb") as f:
        f.seek(pos)
        data = f.read()
    cut = data.rfind(b"\n") + 1
    pos += cut
    return data[:cut].decode("latin-1").splitlines()

def stop(code):
    try:
        p.send_signal(signal.SIGTERM)
        p.wait(5)
    except Exception:
        p.kill()
    sys.exit(code)

try:
    for raw in open(steps):
        line = raw.rstrip("\n")
        if not line.strip() or line.startswith("#"):
            continue
        for k, v in vars_.items():
            line = line.replace("$" + k, v)
        op, _, arg = line.partition(" ")
        if time.time() - start > total or p.poll() is not None:
            print("stopped early at:", line); stop(1)
        if op == "wait":
            m = re.match(r"(.*?)(?:\s+(\d+(?:\.\d+)?))?$", arg)
            rx, limit = re.compile(m.group(1)), float(m.group(2) or 120)
            t0 = time.time(); ok = False
            while time.time() - t0 < limit and p.poll() is None:
                if any(rx.search(l) for l in newlines()):
                    ok = True; break
                time.sleep(0.2)
            print(("ok   " if ok else "TIMEOUT ") + line, f"t={time.time()-start:.0f}")
        elif op == "grab":
            rx = re.compile(arg)
            t0 = time.time(); ok = False
            while time.time() - t0 < 120 and p.poll() is None and not ok:
                for l in newlines():
                    m = rx.search(l)
                    if m:
                        vars_["Z"] = m.group(1); ok = True; break
                time.sleep(0.2)
            print(("ok   " if ok else "TIMEOUT ") + line, vars_.get("Z"), f"t={time.time()-start:.0f}")
        elif op == "sleep":
            time.sleep(float(arg))
        elif op == "cmd":
            pending.append(arg)
        elif op == "flush":
            with open(f"{RUN}/animcmd.tmp", "w") as f:
                f.write("\n".join(pending) + "\n")
            os.rename(f"{RUN}/animcmd.tmp", f"{RUN}/animcmd.txt")
            pending = []
        elif op == "key":
            with open(f"{RUN}/animinput.txt", "a") as f:
                f.write(arg + "\n")
        elif op == "shot":
            time.sleep(0.5)
            if os.path.exists(frame):
                subprocess.run(["magick", frame, f"{OUT}/shots/{arg}.png"], check=False)
                print("shot", arg)
    stop(0)
finally:
    if p.poll() is None:
        p.kill()
