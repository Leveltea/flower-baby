import zlib, struct, os, sys

DEFINE_CODES = {2, 22, 32, 83, 6, 20, 21, 35, 36, 39, 46, 84, 7, 34, 11, 37, 10, 48, 75}

def parse_tags(buf, start=0):
    p = start; out = []
    while p + 2 <= len(buf):
        tcl = struct.unpack_from("<H", buf, p)[0]; p += 2
        tc = tcl >> 6; tl = tcl & 0x3F
        if tl == 0x3F: tl = struct.unpack_from("<I", buf, p)[0]; p += 4
        td = buf[p:p+tl]; p += tl
        out.append((tc, td))
        if tc == 0: break
    return out

def read_rect(buf, offset=0):
    bits = "".join(f"{x:08b}" for x in buf[offset:offset+24])
    nb = int(bits[:5], 2)
    def s(o):
        v = int(bits[o:o+nb], 2)
        return v - (1 << nb) if v >= (1 << (nb-1)) else v
    return (s(5), s(5+nb), s(5+2*nb), s(5+3*nb))

def skip_matrix(b, o):
    bitpos = o * 8
    def rb(n):
        nonlocal bitpos
        v = 0
        for _ in range(n):
            v = (v << 1) | ((b[bitpos >> 3] >> (7 - (bitpos & 7))) & 1)
            bitpos += 1
        return v
    if rb(1): nb = rb(5); rb(nb * 2)
    if rb(1): nb = rb(5); rb(nb * 2)
    nb = rb(5); rb(nb * 2)
    return (bitpos + 7) // 8

def skip_cxform_alpha(b, o):
    bitpos = o * 8
    def rb(n):
        nonlocal bitpos
        v = 0
        for _ in range(n):
            v = (v << 1) | ((b[bitpos >> 3] >> (7 - (bitpos & 7))) & 1)
            bitpos += 1
        return v
    ha = rb(1); hm = rb(1); nb = rb(4)
    if hm: rb(nb * 4)
    if ha: rb(nb * 4)
    return (bitpos + 7) // 8

def skip_filters(b, o):
    cnt = b[o]; o += 1
    for _ in range(cnt):
        fid = b[o]; o += 1
        if fid == 0: o += 23
        elif fid == 1: o += 9
        elif fid == 2: o += 15
        elif fid == 3: o += 27
        elif fid == 4:
            nc = b[o]; o += 1 + nc * 5 + 19
        elif fid == 5:
            mx = b[o]; my = b[o+1]; o += 2 + 8 + mx * my * 4 + 4 + 1
        elif fid == 6: o += 80
        elif fid == 7:
            nc = b[o]; o += 1 + nc * 5 + 19
    return o

def parse_button2_records(td):
    # cid(2), flags(1), actionOffset(2), then BUTTONRECORDs
    o = 5
    recs = []
    while o < len(td) and td[o] != 0:
        flags = td[o]; o += 1
        cid = struct.unpack_from("<H", td, o)[0]; o += 2
        depth = struct.unpack_from("<H", td, o)[0]; o += 2
        o = skip_matrix(td, o)
        o = skip_cxform_alpha(td, o)
        if flags & 0x10: # HasFilterList
            o = skip_filters(td, o)
        if flags & 0x20: # HasBlendMode
            o += 1
        recs.append((flags, cid, depth))
    return recs

def find_bitmap_refs_in_shape(tc, td):
    # Parse FillStyleArray to find bitmap fill character IDs (0x40..0x43)
    def skip_r(b, o):
        nb = b[o] >> 3
        return o + (5 + 4 * nb + 7) // 8
    o = 2
    o = skip_r(td, o)
    if tc == 83:
        o = skip_r(td, o)
        o += 1
    if o >= len(td): return []
    fc = td[o]; o += 1
    if fc == 0xFF and tc != 2:
        fc = struct.unpack_from("<H", td, o)[0]; o += 2
    refs = []
    has_alpha = tc in (32, 83)
    for _ in range(fc):
        if o >= len(td): break
        ft = td[o]; o += 1
        if ft == 0x00:
            o += 4 if has_alpha else 3
        elif ft in (0x10, 0x12, 0x13):
            o = skip_matrix(td, o)
            if o >= len(td): break
            ng = td[o] & 0x0F; o += 1
            o += ng * (5 if has_alpha else 4)
            if ft == 0x13: o += 2
        elif ft in (0x40, 0x41, 0x42, 0x43):
            if o + 2 <= len(td):
                bid = struct.unpack_from("<H", td, o)[0]
                if bid != 0xFFFF: refs.append(bid)
                o += 2
                o = skip_matrix(td, o)
        else:
            break
    return refs

def make_tag(code, payload):
    if len(payload) < 63: return struct.pack("<H", (code << 6) | len(payload)) + payload
    return struct.pack("<HI", (code << 6) | 0x3F, len(payload)) + payload

def pack_rect(xmin, xmax, ymin, ymax):
    vals = [xmin, xmax, ymin, ymax]
    nb = max(max(v.bit_length() + 1 for v in vals), 2)
    bits = f"{nb:05b}" + "".join(f"{(v if v >= 0 else (1<<nb)+v):0{nb}b}" for v in vals)
    while len(bits) % 8 != 0: bits += "0"
    return bytes(int(bits[i:i+8], 2) for i in range(0, len(bits), 8))

def pack_translate_matrix(tx, ty):
    nb = max(tx.bit_length() + 1, ty.bit_length() + 1, 2)
    bits = "00" + f"{nb:05b}" + "".join(f"{(v if v >= 0 else (1<<nb)+v):0{nb}b}" for v in (tx, ty))
    while len(bits) % 8 != 0: bits += "0"
    return bytes(int(bits[i:i+8], 2) for i in range(0, len(bits), 8))

def extract_cid(swf_path, root_cid, out_path, up_only=False):
    d = open(swf_path, "rb").read()
    ver = d[3]
    b = zlib.decompress(d[8:]) if d[:3] == b"CWS" else d[8:]
    pos = (5 + 4 * (b[0] >> 3) + 7) // 8 + 4
    all_tags = parse_tags(b, pos)
    def_tags = {}
    jpeg_tables = None
    for tc, td in all_tags:
        if tc == 8: jpeg_tables = (tc, td)
        elif tc in DEFINE_CODES and len(td) >= 2:
            def_tags[struct.unpack_from("<H", td, 0)[0]] = (tc, td)

    ordered = []
    seen = set()
    bounds = [10**9, -10**9, 10**9, -10**9]

    def visit(cid):
        if cid in seen or cid not in def_tags: return
        seen.add(cid)
        tc, td = def_tags[cid]
        if tc in (2, 22, 32, 83):
            r = read_rect(td, 2)
            bounds[0] = min(bounds[0], r[0]); bounds[1] = max(bounds[1], r[1])
            bounds[2] = min(bounds[2], r[2]); bounds[3] = max(bounds[3], r[3])
            for bid in find_bitmap_refs_in_shape(tc, td):
                visit(bid)
        elif tc == 39:
            for stc, std in parse_tags(td, 4):
                if stc in (26, 70) and (std[0] & 0x02):
                    off = 3 if stc == 26 else 4
                    visit(struct.unpack_from("<H", std, off)[0])
        elif tc == 34:
            for flags, bcid, _ in parse_button2_records(td):
                if up_only and not (flags & 0x01): continue
                visit(bcid)
        ordered.append((tc, td))

    visit(root_cid)
    if bounds[0] > bounds[1]:
        bounds = [-600, 600, -600, 600]
    w = bounds[1] - bounds[0]; h = bounds[3] - bounds[2]
    pad = 80
    tw = w + pad * 2; th = h + pad * 2
    tx = int(pad - bounds[0]); ty = int(pad - bounds[2])
    out_tags = make_tag(69, b"\x00\x00\x00\x00")
    if jpeg_tables: out_tags += make_tag(*jpeg_tables)
    for tc, td in ordered:
        out_tags += make_tag(tc, td)
    out_tags += make_tag(26, struct.pack("<BHH", 0x06, 1, root_cid) + pack_translate_matrix(tx, ty))
    out_tags += make_tag(1, b"") + make_tag(0, b"")
    swf_body = pack_rect(0, tw, 0, th) + struct.pack("<HH", 24 << 8, 1) + out_tags
    swf = b"FWS" + bytes([max(ver, 9)]) + struct.pack("<I", 8 + len(swf_body)) + swf_body
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    open(out_path, "wb").write(swf)
    print(f"Extracted cid={root_cid} -> {out_path} ({len(ordered)} tags, {tw/20:.1f}x{th/20:.1f}px, {len(swf)}B)")

if __name__ == "__main__":
    extract_cid(sys.argv[1], int(sys.argv[2]), sys.argv[3])
