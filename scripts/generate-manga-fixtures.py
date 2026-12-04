"""Generates 100% self-owned synthetic manga PNG folder and CBZ archive fixtures."""
import os
import struct
import zipfile
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANGA_DIR = os.path.join(ROOT, "fixtures", "manga", "sample-chapter-dir")
CBZ_PATH = os.path.join(ROOT, "fixtures", "manga", "sample-chapter.cbz")
os.makedirs(MANGA_DIR, exist_ok=True)


def make_png(width: int, height: int, rgb: bytes) -> bytes:
    def chunk(ctype: bytes, data: bytes) -> bytes:
        c = ctype + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    raw = bytearray()
    stride = width * 3
    for y in range(height):
        raw.append(0)
        raw.extend(rgb[y * stride : (y + 1) * stride])

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", ihdr)
        + chunk(b"IDAT", zlib.compress(bytes(raw), 6))
        + chunk(b"IEND", b"")
    )


def render_page(page_num: int, width: int = 320, height: int = 460) -> bytes:
    buf = bytearray(width * height * 3)
    # Distinct panel tint per page
    accent_r = (40 + page_num * 22) % 240
    accent_g = (110 + page_num * 17) % 230
    accent_b = (180 - page_num * 12) % 240
    for y in range(height):
        for x in range(width):
            border = x < 16 or x >= width - 16 or y < 16 or y >= height - 16
            gutter = abs(y - height // 2) < 8 or (y > height // 2 and abs(x - width // 2) < 6)
            bar = 30 <= y <= 50 and 30 <= x <= 30 + page_num * 24
            if border:
                r, g, b = 22, 26, 34
            elif gutter:
                r, g, b = 240, 238, 232
            elif bar:
                r, g, b = 229, 160, 55
            else:
                r, g, b = accent_r, accent_g, accent_b
            idx = (y * width + x) * 3
            buf[idx : idx + 3] = bytes((r, g, b))
    return make_png(width, height, bytes(buf))


if __name__ == "__main__":
    # Intentionally use unpadded names (page_1.png .. page_10.png) to exercise natural sort!
    with zipfile.ZipFile(CBZ_PATH, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for i in range(1, 11):
            name = f"page_{i}.png"
            png_bytes = render_page(i)
            with open(os.path.join(MANGA_DIR, name), "wb") as f:
                f.write(png_bytes)
            zf.writestr(name, png_bytes)
    print("Generated synthetic manga fixtures:", MANGA_DIR, "and", CBZ_PATH)
