#!/usr/bin/env python3
"""Static check of the Tron 2.0 character animations against the retail data.

For each model of MODELBUTES.TXT, the script lists:
  - the animations and transitions of its animation file that the model does not have,
  - the death and recoil keys of its skeleton that name an animation the model does not have,
  - the smart object animation files (AddAnimsLTB<skeleton>) that do not exist.
The animations of a model are the ones of its LTB file, of its child models, and of the
AddAnims files of its skeleton.

The script reads the rez files in place. It writes nothing.

usage: anim_check.py <retail game dir> [model name regex]
"""
import os
import re
import struct
import sys

REZ_ORDER = ["Engine.REZ", "Game.rez", "Game2.rez", "GameDLL.rez", "Gamep3.rez", "Gamep4.rez", "gamep5.rez", "gamep6.rez"]


class Rez:
    def __init__(self, path):
        self.f = open(path, "rb")
        header = self.read(0, 168)
        version, root_pos, root_size = struct.unpack_from("<III", header, 127)
        if version != 1:
            raise ValueError(f"{path}: REZ format {version}")
        self.files = {}
        self.walk(root_pos, root_size, "")

    def read(self, pos, size):
        self.f.seek(pos)
        return self.f.read(size)

    @staticmethod
    def cstr(buf, off):
        end = buf.index(b"\0", off)
        return buf[off:end].decode("latin-1"), end + 1

    def walk(self, pos, size, prefix):
        buf = self.read(pos, size)
        off = 0
        while off < size:
            kind, p, s = struct.unpack_from("<III", buf, off)
            if kind == 1:
                name, off = self.cstr(buf, off + 16)
                self.walk(p, s, f"{prefix}{name}/")
            else:
                type_id, num_keys = struct.unpack_from("<II", buf, off + 20)
                ext = type_id.to_bytes(4, "little").rstrip(b"\0").decode("latin-1")[::-1]
                name, nxt = self.cstr(buf, off + 28)
                _, nxt = self.cstr(buf, nxt)
                off = nxt + num_keys * 4
                self.files[f"{prefix}{name}.{ext}".upper()] = (p, s)


class Data:
    def __init__(self, game_dir):
        self.index = {}
        for name in REZ_ORDER:
            path = next((os.path.join(game_dir, f) for f in os.listdir(game_dir) if f.lower() == name.lower()), None)
            if path:
                rez = Rez(path)
                for key, loc in rez.files.items():
                    self.index[key] = (rez, loc)

    def get(self, path):
        key = path.replace("\\", "/").lstrip("/").upper()
        if key not in self.index:
            return None
        rez, (pos, size) = self.index[key]
        return rez.read(pos, size)

    def text(self, path):
        data = self.get(path)
        return None if data is None else data.decode("latin-1").replace("\r", "")


def bute_sections(text):
    sections, cur = {}, None
    for line in text.split("\n"):
        line = re.sub(r"//.*", "", line).strip()
        m = re.match(r"\[(.+)\]$", line)
        if m:
            cur = sections.setdefault(m.group(1), {})
        elif cur is not None and "=" in line:
            key, _, value = line.partition("=")
            cur[key.strip().lower()] = value.strip().strip('"')
    return sections


def ltb_strings(data, suffix=None):
    """Length-prefixed strings of an LTB file."""
    out = set()
    for m in re.finditer(rb"[A-Za-z0-9_+\-\.\\/ ]{2,64}", data):
        start, s = m.start(), m.group(0)
        for cut in range(len(s)):
            if start + cut >= 2 and struct.unpack_from("<H", data, start + cut - 2)[0] == len(s) - cut:
                word = s[cut:].decode("latin-1")
                if suffix is None or word.lower().endswith(suffix):
                    out.add(word)
                break
    return out


class Models:
    def __init__(self, data):
        self.data = data
        self.cache = {}

    def animations(self, path, seen=None):
        """Strings of a model and of its child models, and the files that it could not find."""
        path = path.replace("\\", "/")
        if path.upper() in self.cache:
            return self.cache[path.upper()]
        seen = seen or set()
        seen.add(path.upper())
        raw = self.data.get(path)
        if raw is None:
            return set(), {path}
        names, missing = ltb_strings(raw), set()
        for child in ltb_strings(raw, ".ltb"):
            child_path = os.path.join(os.path.dirname(path), child.replace("\\", "/"))
            if child_path.upper() in seen:
                continue
            child_names, child_missing = self.animations(child_path, seen)
            names |= child_names
            missing |= child_missing
        self.cache[path.upper()] = (names, missing)
        return names, missing


def animation_file_names(text):
    names, section = set(), None
    for line in text.split("\n"):
        line = re.sub(r"//.*", "", line).strip()
        if line.startswith("["):
            section = line.lower()
            continue
        if section in ("[animations]", "[transitions]"):
            m = re.match(r"([A-Za-z0-9_+\-]+)\s+\S+\s*\{", line)
            if m and m.group(1) != "Base":
                names.add(m.group(1))
    return names


SCRIPT_ANIM = re.compile(rb"(?:anim\s*=\s*|cineract(?:loop)?\s+)([A-Za-z0-9_+\-]+)", re.I)


def check_worlds(game_dir):
    data = Data(game_dir)
    models = Models(data)
    known = set()
    for key in data.index:
        if key.endswith(".LTB") and (key.startswith("CHARS/") or key.startswith("PROPS/")):
            known |= {n.lower() for n in models.animations(key)[0]}
    problems = 0
    for key in sorted(k for k in data.index if k.startswith("WORLDS/RETAILSINGLEPLAYER/") and k.endswith(".DAT")):
        raw = data.get(key)
        names = sorted({m.group(1).decode("latin-1") for m in SCRIPT_ANIM.finditer(raw)})
        gone = [n for n in names if n.lower() not in known]
        print(f"{key}: {len(names)} scripted animations" + (f", in no model: {' '.join(gone)}" if gone else ""))
        problems += len(gone)
    print(f"{problems} problems")


def main():
    if sys.argv[1] == "--worlds":
        check_worlds(sys.argv[2])
        return
    game_dir = sys.argv[1]
    only = re.compile(sys.argv[2], re.I) if len(sys.argv) > 2 else None
    data = Data(game_dir)
    models = Models(data)
    butes = bute_sections(data.text("attributes/modelbutes.txt"))
    goals = bute_sections(data.text("attributes/aigoals.txt"))

    add_anims = {}
    for section in goals.values():
        for key, value in section.items():
            m = re.match(r"addanimsltb\d*$", key)
            if m and ";" in value:
                skel, _, path = value.partition(";")
                add_anims.setdefault(skel.strip(), set()).add(path.strip().lstrip("\\"))

    problems = 0
    for skel, paths in sorted(add_anims.items()):
        for path in sorted(paths):
            if data.get(path) is None:
                print(f"skeleton {skel}: AddAnims file {path} does not exist")
                problems += 1

    for section_name, model in butes.items():
        if not re.match(r"Model\d+$", section_name) or "modelfile" not in model:
            continue
        name = model.get("name", section_name)
        if only and not only.search(name):
            continue
        skel = model.get("skeleton", "0")
        names, missing_files = models.animations(model["modelfile"])
        for path in add_anims.get(skel, ()):
            names |= models.animations(path)[0]
        lower = {n.lower() for n in names}
        report = []
        for path in sorted(missing_files):
            report.append(f"model file {path} does not exist")
        anim_file = model.get("animation", "Attributes\\AnimationsHuman.txt").replace("\\\\", "\\")
        text = data.text(anim_file)
        if text is None:
            report.append(f"animation file {anim_file} does not exist")
        else:
            gone = sorted(n for n in animation_file_names(text) if n.lower() not in lower)
            if gone:
                report.append(f"{os.path.basename(anim_file)}: {len(gone)} animations not in the model: {' '.join(gone)}")
        skeleton = butes.get(f"Skeleton{skel}", {})
        keys = sorted(k for k, v in skeleton.items() if re.search(r"(death|recoil)ani\d*$", k) and v and v.lower() not in lower)
        if keys:
            report.append("skeleton keys not in the model: " + " ".join(f"{k}={skeleton[k]}" for k in keys))
        if report:
            problems += len(report)
            print(f"{name} ({model['modelfile']}, skeleton {skel})")
            for line in report:
                print("  " + line)
    print(f"{problems} problems")


if __name__ == "__main__":
    main()
