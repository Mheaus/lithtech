#!/usr/bin/env python3
"""Print the game code addresses on the guest stack of a Rosetta core dump.

Under Rosetta the kernel writes an aarch64 core of the translator, which gdb
cannot read. The x86 registers live in the arm64 registers: x4 holds the guest
rsp. This script reads x4 of the faulting thread and prints, from the top of
the stack, every value that points into one of the game binaries, as
"<file> <offset>". Resolve the offsets with addr2line. Return addresses are
mixed with function pointers, so read the list as a heuristic backtrace.

Usage: rosetta-core-frames.py <core> [max_lines]
"""
import array
import bisect
import mmap
import struct
import sys

GAME_FILES = ('/Lithtech', '.so', '.lto', '.fxd')
SYSTEM_DIRS = ('/usr/', '/lib')


def main():
    core = open(sys.argv[1], 'rb')
    max_lines = int(sys.argv[2]) if len(sys.argv) > 2 else 40
    data = mmap.mmap(core.fileno(), 0, access=mmap.ACCESS_READ)
    phoff, = struct.unpack_from('<Q', data, 0x20)
    phentsize, phnum = struct.unpack_from('<HH', data, 0x36)
    loads, notes = [], []
    for i in range(phnum):
        ptype, _, off, vaddr, _, filesz, _, _ = struct.unpack_from('<IIQQQQQQ', data, phoff + i * phentsize)
        if ptype == 1:
            loads.append((vaddr, off, filesz))
        elif ptype == 4:
            notes.append((off, filesz))

    files, regs = [], None
    for off, size in notes:
        pos = off
        while pos < off + size:
            namesz, descsz, ntype = struct.unpack_from('<III', data, pos)
            pos += 12 + ((namesz + 3) & ~3)
            desc = data[pos:pos + descsz]
            pos += (descsz + 3) & ~3
            if ntype == 1 and regs is None and struct.unpack_from('<h', desc, 12)[0] != 0:
                regs = struct.unpack_from('<31Q', desc, 112)
            elif ntype == 0x46494C45:
                count, page = struct.unpack_from('<QQ', desc, 0)
                entries = [struct.unpack_from('<QQQ', desc, 16 + 24 * j) for j in range(count)]
                names = desc[16 + 24 * count:].split(b'\0')
                for (start, end, _), name in zip(entries, names):
                    files.append((start, end, name.decode()))
    if regs is None:
        sys.exit('no thread with a signal in the core')

    files.sort()
    starts = [f[0] for f in files]
    base = {}
    for start, _, name in files:
        base[name] = min(base.get(name, start), start)

    def owner(addr):
        i = bisect.bisect_right(starts, addr) - 1
        if i >= 0 and files[i][0] <= addr < files[i][1]:
            return files[i][2]
        return None

    rsp = regs[4]
    print('guest rsp 0x%x  rdi 0x%x  rsi 0x%x' % (rsp, regs[7], regs[6]))
    for vaddr, off, filesz in loads:
        if vaddr <= rsp < vaddr + filesz:
            words = array.array('Q')
            words.frombytes(data[off + rsp - vaddr:off + filesz])
            shown = 0
            for value in words:
                name = owner(value)
                if name and name.endswith(GAME_FILES) and not name.startswith(SYSTEM_DIRS):
                    print('%s 0x%x' % (name, value - base[name]))
                    shown += 1
                    if shown >= max_lines:
                        break
            return
    sys.exit('guest rsp is outside the core segments')


main()
