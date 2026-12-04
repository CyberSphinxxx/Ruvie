"""Generate original Ruvie Graphite & Amber geometric app icons (PNG + ICO)."""
import math
import os
import struct
import zlib

OUT_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "src-tauri", "icons")
os.makedirs(OUT_DIR, exist_ok=True)


def make_png(width: int, height: int, rgba: bytes) -> bytes:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 4
    for y in range(height):
        raw.append(0)
        raw.extend(rgba[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 9))
        + chunk(b"IEND", b"")
    )


def render_icon(size: int) -> bytes:
    buf = bytearray(size * size * 4)
    cx = (size - 1) / 2.0
    cy = (size - 1) / 2.0
    r_outer = size * 0.46
    corner_r = size * 0.22
    half = size * 0.45

    for y in range(size):
        for x in range(size):
            dx = abs(x - cx)
            dy = abs(y - cy)
            # Rounded square SDF
            qx = max(dx - (half - corner_r), 0.0)
            qy = max(dy - (half - corner_r), 0.0)
            dist_sq = math.hypot(qx, qy) - corner_r

            if dist_sq > 1.0:
                r, g, b, a = 0, 0, 0, 0
            else:
                alpha = max(0.0, min(1.0, 0.5 - dist_sq))
                # Graphite studio gradient background
                t = y / max(size - 1, 1)
                bg_r = int(20 + t * 10)
                bg_g = int(24 + t * 10)
                bg_b = int(32 + t * 12)
                r, g, b = bg_r, bg_g, bg_b

                # Subtle warm amber border ring
                if dist_sq > -size * 0.055:
                    r, g, b = 229, 160, 55

                # Inner film-aperture ring
                rad = math.hypot(x - cx, y - cy)
                if abs(rad - size * 0.27) < size * 0.032:
                    r, g, b = 229, 160, 55

                # Center play triangle pointing right (warm amber / ivory)
                px = (x - cx) / (size * 0.17)
                py = (y - cy) / (size * 0.17)
                if px >= -0.45 and px <= 0.75:
                    max_y = (0.75 - px) * 0.62
                    if abs(py) <= max_y:
                        r, g, b = 243, 244, 246

                a = int(alpha * 255)
            idx = (y * size + x) * 4
            buf[idx : idx + 4] = bytes((r, g, b, a))
    return bytes(buf)


def make_ico(png_entries: list[tuple[int, bytes]]) -> bytes:
    header = struct.pack("<HHH", 0, 1, len(png_entries))
    offset = 6 + 16 * len(png_entries)
    dirs = bytearray()
    blobs = bytearray()
    for size, data in png_entries:
        dim = 0 if size >= 256 else size
        dirs.extend(struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(data), offset))
        blobs.extend(data)
        offset += len(data)
    return header + bytes(dirs) + bytes(blobs)


if __name__ == "__main__":
    p32 = make_png(32, 32, render_icon(32))
    p128 = make_png(128, 128, render_icon(128))
    p256 = make_png(256, 256, render_icon(256))
    with open(os.path.join(OUT_DIR, "32x32.png"), "wb") as f:
        f.write(p32)
    with open(os.path.join(OUT_DIR, "128x128.png"), "wb") as f:
        f.write(p128)
    with open(os.path.join(OUT_DIR, "128x128@2x.png"), "wb") as f:
        f.write(p256)
    with open(os.path.join(OUT_DIR, "icon.png"), "wb") as f:
        f.write(p256)
    with open(os.path.join(OUT_DIR, "icon.ico"), "wb") as f:
        f.write(make_ico([(32, p32), (128, p128), (256, p256)]))
    print("Generated original Ruvie icons in", OUT_DIR)
