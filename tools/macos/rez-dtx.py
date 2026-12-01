# Usage: rez-dtx.py <file.rez> <path in the rez> <out.tga>
# Writes the first mipmap of a 32-bit DTX texture from a LithTech rez file as a TGA image.
import struct
import sys

rez_path, wanted, out_path = sys.argv[1], sys.argv[2].upper().replace('\\', '/'), sys.argv[3]
rez = open(rez_path, 'rb')


def read(pos, size):
    rez.seek(pos)
    return rez.read(size)


def cstr(buf, off):
    end = buf.index(b'\0', off)
    return buf[off:end].decode('latin-1'), end + 1


def type_name(value):
    return struct.pack('<I', value).decode('latin-1').replace('\0', '')[::-1]


def find(pos, size, prefix):
    buf = read(pos, size)
    off = 0
    while off < size:
        kind, data_pos, data_size = struct.unpack_from('<III', buf, off)
        if kind == 1:
            name, _ = cstr(buf, off + 16)
            found = find(data_pos, data_size, prefix + name + '/')
            if found:
                return found
            off = cstr(buf, off + 16)[1]
        else:
            res_type, num_keys = struct.unpack_from('<II', buf, off + 20)
            name, after = cstr(buf, off + 28)
            _, after = cstr(buf, after)
            off = after + num_keys * 4
            if (prefix + name + '.' + type_name(res_type)).upper() == wanted:
                return read(data_pos, data_size)
    return None


root_pos, root_size = struct.unpack_from('<II', read(131, 8))
dtx = find(root_pos, root_size, '')
if dtx is None:
    raise SystemExit('rez-dtx: %s is not in %s' % (sys.argv[2], rez_path))

# DTX header: 164 bytes. Byte 26 is the pixel format; 3 is 32-bit BGRA.
width, height = struct.unpack_from('<HH', dtx, 8)
if dtx[26] != 3:
    raise SystemExit('rez-dtx: %s is not a 32-bit DTX (format %d)' % (sys.argv[2], dtx[26]))
pixels = dtx[164:164 + width * height * 4]
tga = struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, width, height, 32, 0x28)
open(out_path, 'wb').write(tga + pixels)
