"""Einfaches zipalign: unkomprimierte Einträge auf 4 Byte ausrichten (.so auf 4096)."""
import struct, sys, zipfile

def align(src, dst):
    zin = zipfile.ZipFile(src)
    out = open(dst, 'wb')
    central = []
    for info in zin.infolist():
        data = zin.open(info).read() if False else None
        raw = read_raw(src, info)
        name = info.filename.encode('utf-8')
        extra = b''
        offset = out.tell()
        if info.compress_type == zipfile.ZIP_STORED:
            a = 4096 if info.filename.endswith('.so') else 4
            pad = (a - (offset + 30 + len(name)) % a) % a
            extra = b'\0' * pad
        dt = info.date_time
        dosdate = ((dt[0] - 1980) << 9) | (dt[1] << 5) | dt[2]
        dostime = (dt[3] << 11) | (dt[4] << 5) | (dt[5] // 2)
        flags = info.flag_bits & ~0x08
        out.write(struct.pack('<IHHHHHIIIHH', 0x04034b50, 20, flags, info.compress_type, dostime, dosdate,
                              info.CRC, info.compress_size, info.file_size, len(name), len(extra)))
        out.write(name); out.write(extra); out.write(raw)
        central.append((info, name, offset, flags, dostime, dosdate))
    cd_start = out.tell()
    for info, name, offset, flags, dostime, dosdate in central:
        out.write(struct.pack('<IHHHHHHIIIHHHHHII', 0x02014b50, 20, 20, flags, info.compress_type, dostime, dosdate,
                              info.CRC, info.compress_size, info.file_size, len(name), 0, 0, 0, 0, 0, offset))
        out.write(name)
    cd_end = out.tell()
    out.write(struct.pack('<IHHHHIIH', 0x06054b50, 0, 0, len(central), len(central), cd_end - cd_start, cd_start, 0))
    out.close()

def read_raw(path, info):
    with open(path, 'rb') as f:
        f.seek(info.header_offset)
        h = f.read(30)
        n, e = struct.unpack('<HH', h[26:30])
        f.seek(info.header_offset + 30 + n + e)
        return f.read(info.compress_size)

if __name__ == '__main__':
    align(sys.argv[1], sys.argv[2])
