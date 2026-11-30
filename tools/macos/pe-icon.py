# Usage: pe-icon.py <file.exe> <out.ico>
# Writes the largest RT_ICON image of a 32-bit Windows executable as a one-image .ico file.
import struct
import sys

data = open(sys.argv[1], 'rb').read()
pe = struct.unpack_from('<I', data, 0x3c)[0]
num_sections = struct.unpack_from('<H', data, pe + 6)[0]
opt_size = struct.unpack_from('<H', data, pe + 20)[0]
opt = pe + 24
data_dirs = opt + (96 if struct.unpack_from('<H', data, opt)[0] == 0x10b else 112)
rsrc_rva = struct.unpack_from('<I', data, data_dirs + 2 * 8)[0]
sections = [struct.unpack_from('<IIII', data, opt + opt_size + 40 * i + 8) for i in range(num_sections)]


def file_offset(rva):
    for virt_size, virt_addr, raw_size, raw_addr in sections:
        if virt_addr <= rva < virt_addr + max(virt_size, raw_size):
            return raw_addr + rva - virt_addr
    raise SystemExit('pe-icon: RVA 0x%x is in no section' % rva)


rsrc = file_offset(rsrc_rva)


def entries(offset):
    named, ids = struct.unpack_from('<HH', data, offset + 12)
    return [struct.unpack_from('<II', data, offset + 16 + 8 * i) for i in range(named + ids)]


RT_ICON = 3
best = None
for type_id, type_off in entries(rsrc):
    if type_id != RT_ICON:
        continue
    for _, name_off in entries(rsrc + (type_off & 0x7fffffff)):
        for _, lang_off in entries(rsrc + (name_off & 0x7fffffff)):
            rva, size = struct.unpack_from('<II', data, rsrc + lang_off)
            image = data[file_offset(rva):file_offset(rva) + size]
            width, height2, _, bpp = struct.unpack_from('<iiHH', image, 4)
            key = (width, bpp)
            if best is None or key > best[0]:
                best = (key, width, height2 // 2, bpp, image)

if best is None:
    raise SystemExit('pe-icon: %s has no icon' % sys.argv[1])
_, width, height, bpp, image = best
header = struct.pack('<HHH', 0, 1, 1)
entry = struct.pack('<BBBBHHII', width & 255, height & 255, 0, 0, 1, bpp, len(image), 6 + 16)
open(sys.argv[2], 'wb').write(header + entry + image)
