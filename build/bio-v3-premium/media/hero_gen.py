"""Procedural, seamless-loop hero videos for boughtitonline.com collections.

Every motion is periodic with period T so the clip loops with no seam.
No text, logos or third-party artwork: original vector motion only.
Usage: python3 hero_gen.py <slug> <outdir>
"""
import math
import os
import random
import subprocess
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1280, 720
FPS = 24
T = 8.0
N = int(FPS * T)
TAU = math.pi * 2


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


YY, XX = np.mgrid[0:H, 0:W].astype(np.float32)
XN = XX / W
YN = YY / H


def gradient_bg(c1, c2, c3, t, drift=0.08):
    """Animated three-stop diagonal gradient plus two moving radial glows."""
    a = np.array(hexrgb(c1), np.float32)
    b = np.array(hexrgb(c2), np.float32)
    c = np.array(hexrgb(c3), np.float32)
    ph = TAU * t / T
    k = np.clip(0.55 * YN + 0.45 * XN + drift * math.sin(ph), 0, 1)[..., None]
    base = np.where(k < 0.5, a + (b - a) * (k / 0.5), b + (c - b) * ((k - 0.5) / 0.5))
    for (cx, cy, r, amp, col, off) in ((0.25, 0.35, 0.45, 0.55, c, 0.0), (0.78, 0.7, 0.5, 0.45, b, 1.7)):
        x = cx + 0.08 * math.cos(ph + off)
        y = cy + 0.06 * math.sin(ph * 1 + off)
        d = ((XN - x) ** 2 * (W / H) ** 2 + (YN - y) ** 2) / (r * r)
        g = np.exp(-d * 2.2)[..., None] * amp
        base = base + (col - base) * g * 0.6
    return base


def vignette_grain(arr, t, strength=0.55):
    d = ((XN - 0.5) ** 2 + (YN - 0.5) ** 2)
    v = (1 - strength * np.clip(d * 1.9, 0, 1))[..., None]
    arr = arr * v
    rng = np.random.default_rng(int(t * FPS) % N)
    arr = arr + rng.normal(0, 3.2, (H, W, 1)).astype(np.float32)
    return arr


def light_sweep(arr, t, color=(255, 255, 255), amp=0.10):
    p = (t / T) * 1.6 - 0.3
    band = np.exp(-((XN + YN * 0.45 - p * 1.45) ** 2) / 0.004)[..., None]
    return arr + (np.array(color, np.float32) - arr) * band * amp


class Layer:
    """RGBA drawing layer with a cheap downscaled glow pass."""

    def __init__(self):
        self.im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
        self.d = ImageDraw.Draw(self.im, 'RGBA')

    def composite(self, arr, glow=8, glow_amt=1.0):
        rgba = np.asarray(self.im, np.float32)
        if glow:
            small = self.im.resize((W // 4, H // 4), Image.BILINEAR).filter(ImageFilter.GaussianBlur(glow / 4))
            g = np.asarray(small.resize((W, H), Image.BILINEAR), np.float32)
            ga = (g[..., 3:4] / 255.0) * glow_amt
            arr = arr + g[..., :3] * ga * 0.9
        a = rgba[..., 3:4] / 255.0
        return arr * (1 - a) + rgba[..., :3] * a


def wrap(v):
    return v - math.floor(v)


def seeded(seed, n, fn):
    r = random.Random(seed)
    return [fn(r) for _ in range(n)]


# ---------------- motifs ----------------

def m_home(t, arr):
    # Parcels flying in depth toward the viewer, gold + cyan, plus orbit ring.
    L = Layer()
    parts = seeded(11, 26, lambda r: (r.random(), r.random() * TAU, r.uniform(0.15, 1.0), r.choice(['#FFD24A', '#29E7FF', '#FF4FD8'])))
    for ph0, ang, rad, col in parts:
        z = wrap(ph0 + t / T)
        s = 6 + z ** 2 * 120
        x = W / 2 + math.cos(ang) * rad * z * W * 0.55
        y = H / 2 + math.sin(ang) * rad * z * H * 0.55
        rot = ang + z * 3
        c = hexrgb(col)
        a = int(255 * min(1, z * 3) * (1 - max(0, z - 0.85) / 0.15))
        pts = [(x + s * math.cos(rot + k * TAU / 4), y + s * 0.8 * math.sin(rot + k * TAU / 4)) for k in range(4)]
        L.d.polygon(pts, fill=c + (int(a * 0.35),), outline=c + (a,), width=2)
        L.d.line([pts[0], pts[2]], fill=c + (int(a * 0.8),), width=2)
    for k in range(3):
        r = 180 + k * 70 + 12 * math.sin(TAU * t / T + k)
        L.d.ellipse([W / 2 - r * 1.8, H / 2 - r * 0.42, W / 2 + r * 1.8, H / 2 + r * 0.42], outline=(41, 231, 255, 70), width=2)
    return L.composite(arr, glow=14, glow_amt=1.1)


def m_apparel(t, arr):
    L = Layer()
    cols = ['#FF3CAC', '#784BA0', '#2B86C5', '#FFD1F2']
    for i in range(7):
        c = hexrgb(cols[i % 4])
        pts = []
        for x in range(-20, W + 40, 20):
            y = H * (0.18 + i * 0.11) + 60 * math.sin(x / 170 + TAU * t / T + i * 0.9) + 25 * math.sin(x / 61 - TAU * 2 * t / T + i)
            pts.append((x, y))
        poly = pts + [(p[0], p[1] + 46) for p in reversed(pts)]
        L.d.polygon(poly, fill=c + (70,))
        L.d.line(pts, fill=c + (200,), width=3)
    return L.composite(arr, glow=10)


def m_mugs(t, arr):
    L = Layer()
    for k in range(5):
        ph = wrap(k / 5 + t / T)
        r = 40 + ph * 420
        a = int(150 * (1 - ph))
        L.d.ellipse([W / 2 - r, H * 0.78 - r * 0.28, W / 2 + r, H * 0.78 + r * 0.28], outline=(255, 214, 160, a), width=3)
    for s in range(6):
        x0 = W * (0.3 + s * 0.08)
        pts = []
        for j in range(60):
            v = j / 59
            ph = wrap(v - t / T + s * 0.17)
            y = H * 0.75 - v * H * 0.75
            x = x0 + 40 * math.sin(TAU * (v * 1.6 + t / T + s * 0.3)) * (0.3 + v)
            pts.append((x, y, ph))
        for j in range(len(pts) - 1):
            a = int(170 * math.sin(math.pi * pts[j][2]) * (1 - j / 60))
            L.d.line([pts[j][:2], pts[j + 1][:2]], fill=(255, 240, 225, max(a, 0)), width=6)
    return L.composite(arr, glow=16, glow_amt=1.2)


def m_nurses(t, arr):
    L = Layer()
    base = H * 0.55
    head = wrap(t / T) * (W + 400) - 200
    pts = []
    for x in range(0, W, 4):
        u = ((x / 260.0) % 1.0)
        if 0.40 < u < 0.44:
            y = base - 150 * math.sin((u - 0.40) / 0.04 * math.pi)
        elif 0.44 < u < 0.47:
            y = base + 70 * math.sin((u - 0.44) / 0.03 * math.pi)
        elif 0.60 < u < 0.70:
            y = base - 28 * math.sin((u - 0.60) / 0.10 * math.pi)
        else:
            y = base
        pts.append((x, y))
    for i in range(len(pts) - 1):
        dx = head - pts[i][0]
        a = int(255 * math.exp(-max(dx, 0) / 380)) if dx >= 0 else 0
        if a > 4:
            L.d.line([pts[i], pts[i + 1]], fill=(120, 255, 230, a), width=4)
    for k in range(3):
        ph = wrap(k / 3 + t / T)
        r = 30 + ph * 260
        L.d.ellipse([W * 0.82 - r, H * 0.3 - r, W * 0.82 + r, H * 0.3 + r], outline=(255, 255, 255, int(120 * (1 - ph))), width=3)
    cx, cy, s = W * 0.82, H * 0.3, 26 + 4 * math.sin(TAU * 2 * t / T)
    L.d.rectangle([cx - s / 3, cy - s, cx + s / 3, cy + s], fill=(255, 255, 255, 220))
    L.d.rectangle([cx - s, cy - s / 3, cx + s, cy + s / 3], fill=(255, 255, 255, 220))
    return L.composite(arr, glow=12, glow_amt=1.3)


def m_teachers(t, arr):
    L = Layer()
    rng = random.Random(5)
    shapes = []
    for i in range(14):
        shapes.append((rng.random() * W, rng.random() * H, rng.choice(['star', 'circle', 'tri', 'wave', 'plus']), rng.uniform(18, 48), rng.random()))
    for x, y, kind, s, ph in shapes:
        a = int(110 + 90 * math.sin(TAU * (t / T + ph)))
        c = (240, 245, 235, a)
        yy = y + 10 * math.sin(TAU * (t / T + ph))
        if kind == 'star':
            pts = [(x + s * (1 if k % 2 == 0 else 0.45) * math.cos(-math.pi / 2 + k * math.pi / 5), yy + s * (1 if k % 2 == 0 else 0.45) * math.sin(-math.pi / 2 + k * math.pi / 5)) for k in range(10)]
            L.d.polygon(pts, outline=c, width=3)
        elif kind == 'circle':
            L.d.ellipse([x - s, yy - s, x + s, yy + s], outline=c, width=3)
        elif kind == 'tri':
            L.d.polygon([(x, yy - s), (x + s, yy + s), (x - s, yy + s)], outline=c, width=3)
        elif kind == 'plus':
            L.d.line([(x - s, yy), (x + s, yy)], fill=c, width=4)
            L.d.line([(x, yy - s), (x, yy + s)], fill=c, width=4)
        else:
            L.d.line([(x + k * 6 - 3 * s, yy + 12 * math.sin(k / 2 + TAU * t / T)) for k in range(int(s))], fill=c, width=3)
    for p in seeded(9, 90, lambda r: (r.random(), r.random(), r.uniform(0.5, 2.5))):
        x = p[0] * W
        y = wrap(p[1] + t / T) * H
        L.d.ellipse([x - p[2], y - p[2], x + p[2], y + p[2]], fill=(255, 255, 255, 90))
    return L.composite(arr, glow=6, glow_amt=0.8)


def m_dad(t, arr):
    L = Layer()
    cx, cy = W * 0.5, H * 0.5
    rot = TAU * t / T / 6
    for k in range(24):
        a0 = rot + k * TAU / 24
        a1 = a0 + TAU / 48
        L.d.polygon([(cx, cy), (cx + 1600 * math.cos(a0), cy + 1600 * math.sin(a0)), (cx + 1600 * math.cos(a1), cy + 1600 * math.sin(a1))], fill=(255, 230, 0, 46 if k % 2 else 18))
    step = 26
    for gy in range(0, H + step, step):
        for gx in range(0, W + step, step):
            d = math.hypot(gx - cx, gy - cy) / 700
            r = 6 * (0.5 + 0.5 * math.sin(TAU * (d - t / T)))
            if r > 0.6:
                L.d.ellipse([gx - r, gy - r, gx + r, gy + r], fill=(255, 60, 60, 120))
    s = 150 + 18 * math.sin(TAU * 2 * t / T)
    pts = [(cx + (s if k % 2 == 0 else s * 0.55) * math.cos(k * TAU / 22 + rot), cy + (s if k % 2 == 0 else s * 0.55) * math.sin(k * TAU / 22 + rot)) for k in range(22)]
    L.d.polygon(pts, fill=(255, 225, 40, 235), outline=(20, 20, 20, 255), width=6)
    return L.composite(arr, glow=8)


def heart(d, x, y, s, fill):
    pts = []
    for k in range(40):
        a = k / 40 * TAU
        hx = 16 * math.sin(a) ** 3
        hy = -(13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))
        pts.append((x + hx * s / 16, y + hy * s / 16))
    d.polygon(pts, fill=fill)


def m_grand(t, arr):
    L = Layer()
    for x0, y0, s, ph, c in seeded(21, 34, lambda r: (r.random(), r.random(), r.uniform(10, 46), r.random(), r.choice([(255, 170, 190), (255, 214, 150), (255, 240, 225)]))):
        y = (1 - wrap(y0 + t / T)) * (H + 120) - 60
        x = x0 * W + 30 * math.sin(TAU * (t / T + ph))
        a = int(70 + 80 * math.sin(TAU * (t / T + ph)) ** 2)
        if s > 30:
            heart(L.d, x, y, s, c + (a,))
        else:
            L.d.ellipse([x - s, y - s, x + s, y + s], fill=c + (int(a * 0.6),))
    return L.composite(arr, glow=22, glow_amt=1.4)


def m_outdoors(t, arr):
    L = Layer()
    for sx, sy, ph in seeded(3, 120, lambda r: (r.random(), r.random() * 0.5, r.random())):
        a = int(120 + 120 * math.sin(TAU * (2 * t / T + ph)) ** 2)
        L.d.point((sx * W, sy * H), fill=(255, 255, 255, a))
    layers = [(0.55, (40, 60, 92), 0.25, 1), (0.66, (28, 42, 66), 0.5, 2), (0.78, (16, 24, 38), 1.0, 3)]
    for base, col, amp, sp in layers:
        pts = [(0, H)]
        for x in range(0, W + 20, 20):
            u = x / W * TAU + TAU * sp * t / T
            y = H * base - H * 0.12 * amp * (math.sin(u * 1.3) * 0.6 + math.sin(u * 3.1 + 1) * 0.3 + abs(math.sin(u * 0.7)) * 0.5)
            pts.append((x, y))
        pts.append((W, H))
        L.d.polygon(pts, fill=col + (255,))
    for fx, fy, ph in seeded(8, 40, lambda r: (r.random(), r.uniform(0.55, 0.95), r.random())):
        x = fx * W + 25 * math.sin(TAU * (t / T + ph))
        y = fy * H + 18 * math.cos(TAU * (t / T + ph))
        a = int(255 * math.sin(TAU * (t / T + ph)) ** 2)
        L.d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=(255, 230, 120, a))
    return L.composite(arr, glow=10, glow_amt=1.2)


def m_sarcastic(t, arr):
    L = Layer()
    rng = random.Random(int(t * FPS) // 3)
    for _ in range(10):
        y = rng.random() * H
        h = rng.uniform(4, 40)
        c = rng.choice([(57, 255, 20), (255, 0, 160), (0, 220, 255)])
        L.d.rectangle([0, y, W, y + h], fill=c + (rng.randint(20, 60),))
    for y in range(0, H, 4):
        L.d.line([(0, y), (W, y)], fill=(0, 0, 0, 40))
    cx = W / 2 + 12 * math.sin(TAU * 3 * t / T)
    for off, c in ((-6, (255, 0, 120)), (6, (0, 240, 255)), (0, (240, 255, 240))):
        r = 170
        L.d.ellipse([cx + off - r, H / 2 - r, cx + off + r, H / 2 + r], outline=c + (200,), width=8)
        L.d.arc([cx + off - 95, H / 2 - 40, cx + off + 95, H / 2 + 80], 25, 120, fill=c + (220,), width=8)
        L.d.line([(cx + off - 75, H / 2 - 50), (cx + off - 25, H / 2 - 40)], fill=c + (220,), width=8)
        L.d.line([(cx + off + 25, H / 2 - 50), (cx + off + 75, H / 2 - 50)], fill=c + (220,), width=8)
    return L.composite(arr, glow=8)


def m_faith(t, arr):
    L = Layer()
    sx, sy = W * 0.5, -H * 0.15
    for k in range(16):
        a = math.pi / 2 + (k - 7.5) * 0.11 + 0.03 * math.sin(TAU * t / T + k)
        w = 0.035 + 0.015 * math.sin(TAU * t / T * 1 + k * 1.3)
        alpha = int(40 + 30 * math.sin(TAU * (t / T + k / 16)))
        L.d.polygon([(sx, sy), (sx + 1600 * math.cos(a - w), sy + 1600 * math.sin(a - w)), (sx + 1600 * math.cos(a + w), sy + 1600 * math.sin(a + w))], fill=(255, 244, 210, max(alpha, 0)))
    for x0, y0, s, ph in seeded(4, 60, lambda r: (r.random(), r.random(), r.uniform(1.5, 4), r.random())):
        y = (1 - wrap(y0 + 0.5 * t / T * 2)) * H
        x = x0 * W + 20 * math.sin(TAU * (t / T + ph))
        L.d.ellipse([x - s, y - s, x + s, y + s], fill=(255, 250, 230, 160))
    return L.composite(arr, glow=24, glow_amt=1.3)


def m_birthday(t, arr):
    L = Layer()
    cols = [(255, 80, 120), (255, 210, 60), (70, 220, 255), (160, 110, 255), (90, 255, 160)]
    for x0, y0, s, sp, c, rot0 in seeded(13, 140, lambda r: (r.random(), r.random(), r.uniform(5, 11), r.choice([1, 2]), r.choice(cols), r.random() * TAU)):
        y = wrap(y0 + sp * t / T) * (H + 40) - 20
        x = x0 * W + 18 * math.sin(TAU * (sp * t / T + x0))
        rot = rot0 + TAU * sp * t / T
        pts = [(x + s * math.cos(rot + k * TAU / 4 + (0.4 if k % 2 else 0)), y + s * 0.5 * math.sin(rot + k * TAU / 4)) for k in range(4)]
        L.d.polygon(pts, fill=c + (230,))
    for x0, y0, c in seeded(17, 7, lambda r: (r.uniform(0.08, 0.92), r.random(), r.choice(cols))):
        y = (1 - wrap(y0 + t / T)) * (H + 300) - 150
        x = x0 * W + 25 * math.sin(TAU * (t / T + x0))
        L.d.line([(x, y + 60), (x + 10 * math.sin(TAU * t / T), y + 170)], fill=(255, 255, 255, 120), width=2)
        L.d.ellipse([x - 42, y - 55, x + 42, y + 60], fill=c + (220,))
        L.d.ellipse([x - 22, y - 38, x - 8, y - 10], fill=(255, 255, 255, 120))
    return L.composite(arr, glow=8)


def paw(d, x, y, s, rot, fill):
    def rp(dx, dy):
        return (x + dx * math.cos(rot) - dy * math.sin(rot), y + dx * math.sin(rot) + dy * math.cos(rot))
    cx, cy = rp(0, s * 0.35)
    d.ellipse([cx - s * 0.55, cy - s * 0.45, cx + s * 0.55, cy + s * 0.45], fill=fill)
    for dx, dy in ((-0.55, -0.35), (-0.2, -0.75), (0.2, -0.75), (0.55, -0.35)):
        px, py = rp(dx * s, dy * s)
        d.ellipse([px - s * 0.2, py - s * 0.26, px + s * 0.2, py + s * 0.26], fill=fill)


def m_moms(t, arr):
    L = Layer()
    n = 16
    for i in range(n):
        u = i / n
        ph = wrap(u - t / T)
        x = -60 + u * (W + 120)
        y = H * 0.62 + (40 if i % 2 else -40) + 60 * math.sin(u * TAU)
        a = int(220 * math.sin(math.pi * ph))
        paw(L.d, x, y, 26, 0.4 * math.sin(u * TAU) + math.pi / 2, (255, 255, 255, max(a, 0)))
    for x0, y0, s, ph in seeded(6, 18, lambda r: (r.random(), r.random(), r.uniform(12, 30), r.random())):
        y = (1 - wrap(y0 + t / T)) * (H * 0.55)
        heart(L.d, x0 * W, y, s, (255, 150, 200, int(140 * math.sin(math.pi * wrap(y0 + t / T)))))
    return L.composite(arr, glow=14, glow_amt=1.1)


def m_best(t, arr):
    L = Layer()
    cx, cy = W / 2, H * 0.52
    for k in range(36):
        a = k * TAU / 36 + TAU * t / T / 8
        ln = 700 + 160 * math.sin(TAU * (t / T) + k)
        L.d.line([(cx, cy), (cx + ln * math.cos(a), cy + ln * math.sin(a))], fill=(255, 210, 80, 34), width=10)
    for x0, y0, s, ph in seeded(2, 50, lambda r: (r.random(), r.random(), r.uniform(4, 14), r.random())):
        a = math.sin(TAU * (t / T + ph)) ** 8
        x, y = x0 * W, y0 * H
        c = (255, 236, 160, int(255 * a))
        L.d.line([(x - s * 2, y), (x + s * 2, y)], fill=c, width=2)
        L.d.line([(x, y - s * 2), (x, y + s * 2)], fill=c, width=2)
    s = 120 + 6 * math.sin(TAU * t / T)
    pts = [(cx + (s if k % 2 == 0 else s * 0.42) * math.cos(-math.pi / 2 + k * math.pi / 5), cy + (s if k % 2 == 0 else s * 0.42) * math.sin(-math.pi / 2 + k * math.pi / 5)) for k in range(10)]
    L.d.polygon(pts, fill=(255, 205, 50, 235), outline=(255, 246, 200, 255), width=4)
    return L.composite(arr, glow=18, glow_amt=1.3)


def m_new(t, arr):
    L = Layer()
    cx, cy = W / 2, H / 2
    for k in range(4):
        ph = wrap(k / 4 + t / T)
        r = 20 + ph * 700
        L.d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(140, 245, 255, int(170 * (1 - ph))), width=3)
    for ang, sp, s in seeded(12, 70, lambda r: (r.random() * TAU, r.random(), r.uniform(2, 6))):
        ph = wrap(sp + t / T)
        d = ph * 760
        x, y = cx + d * math.cos(ang), cy + d * math.sin(ang)
        a = int(255 * (1 - ph))
        L.d.line([(x, y), (x - 26 * math.cos(ang) * ph, y - 26 * math.sin(ang) * ph)], fill=(255, 255, 255, a), width=int(s))
    return L.composite(arr, glow=12, glow_amt=1.3)


def m_under25(t, arr):
    L = Layer()
    for x0, y0, s, sp, rot0 in seeded(14, 36, lambda r: (r.random(), r.random(), r.uniform(18, 40), r.choice([1, 2]), r.random() * TAU)):
        y = wrap(y0 + sp * t / T) * (H + 120) - 60
        x = x0 * W
        squash = abs(math.cos(rot0 + TAU * sp * t / T))
        L.d.ellipse([x - s * squash, y - s, x + s * squash, y + s], fill=(255, 205, 60, 230), outline=(255, 240, 170, 255), width=3)
        if squash > 0.5:
            L.d.ellipse([x - s * squash * 0.6, y - s * 0.6, x + s * squash * 0.6, y + s * 0.6], outline=(200, 140, 20, 200), width=3)
    for x0, y0, ph in seeded(15, 8, lambda r: (r.random(), r.random(), r.random())):
        x = x0 * W
        y = y0 * H + 20 * math.sin(TAU * (t / T + ph))
        rot = 0.3 * math.sin(TAU * (t / T + ph))
        w, h = 120, 64
        pts = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2 + 30, 0), (w / 2, h / 2), (-w / 2, h / 2)]
        pts = [(x + px * math.cos(rot) - py * math.sin(rot), y + px * math.sin(rot) + py * math.cos(rot)) for px, py in pts]
        L.d.polygon(pts, fill=(60, 230, 140, 90), outline=(170, 255, 200, 200), width=3)
    return L.composite(arr, glow=10)


def m_merch(t, arr):
    L = Layer()
    hz = H * 0.58
    sun_r = 170
    for k in range(sun_r * 2):
        y = hz - sun_r * 1.25 + k
        dy = y - (hz - sun_r * 0.25)
        if abs(dy) < sun_r and not (k > sun_r * 0.9 and (k // 14) % 2 == 0):
            hw = math.sqrt(sun_r ** 2 - dy ** 2)
            u = k / (sun_r * 2)
            c = (255, int(220 - 160 * u), int(80 + 120 * u), 230)
            L.d.line([(W / 2 - hw, y), (W / 2 + hw, y)], fill=c)
    L.d.rectangle([0, hz, W, H], fill=(10, 4, 30, 255))
    for k in range(18):
        z = wrap(k / 18 + t / T)
        y = hz + (H - hz) * z ** 2.2
        L.d.line([(0, y), (W, y)], fill=(255, 60, 220, int(220 * z)), width=2)
    for k in range(-14, 15):
        L.d.line([(W / 2 + k * 30, hz), (W / 2 + k * 260, H)], fill=(0, 240, 255, 150), width=2)
    return L.composite(arr, glow=14, glow_amt=1.2)


def m_music(t, arr):
    L = Layer()
    n = 48
    bw = W / n
    for i in range(n):
        v = 0.5 + 0.5 * math.sin(TAU * (2 * t / T) + i * 0.45) * math.sin(TAU * (t / T) + i * 0.13)
        h = 40 + v * H * 0.55
        c = (int(80 + 175 * i / n), 90, 255 - int(120 * i / n), 220)
        L.d.rounded_rectangle([i * bw + 3, H * 0.86 - h, (i + 1) * bw - 3, H * 0.86], radius=6, fill=c)
    return L.composite(arr, glow=14, glow_amt=1.2)


CATS = {
    'home': (('#05070A', '#141A3A', '#3A1A55'), m_home),
    'apparel': (('#12051F', '#3A0E4A', '#0B2B4F'), m_apparel),
    'mugs-drinkware': (('#1A0D05', '#4A2410', '#7A3E12'), m_mugs),
    'nurses': (('#021A1F', '#06424A', '#0E2A44'), m_nurses),
    'teachers': (('#0E2418', '#17402A', '#0B1E14'), m_teachers),
    'funny-dad': (('#1A0A00', '#C2410C', '#7F1D1D'), m_dad),
    'grandparents': (('#2A0F17', '#5A2236', '#7A4A1E'), m_grand),
    'outdoors': (('#0B1430', '#3B2B5A', '#C2643A'), m_outdoors),
    'funny-sarcastic': (('#050505', '#0B1F0B', '#1F0B1A'), m_sarcastic),
    'faith': (('#0E1A33', '#3B5B8C', '#C9A85A'), m_faith),
    'birthday-retirement': (('#1A0B2E', '#3A1060', '#0E3A5A'), m_birthday),
    'moms-dog-lovers-more': (('#2A0E2A', '#6A2A5A', '#1E5A6A'), m_moms),
    'best-sellers': (('#0A0700', '#3A2A05', '#120D02'), m_best),
    'new-arrivals': (('#020B18', '#05324A', '#1A0A3A'), m_new),
    'under-25': (('#03140B', '#0B3A22', '#1F3A08'), m_under25),
    'merch': (('#0A0220', '#2A0A4A', '#4A0A3A'), m_merch),
    'instrumentals': (('#06020F', '#1A0A3A', '#0A2A4A'), m_music),
}


def render(slug, outdir):
    (c1, c2, c3), motif = CATS[slug]
    os.makedirs(outdir, exist_ok=True)
    mp4 = os.path.join(outdir, f'bio-hero-{slug}.mp4')
    poster = os.path.join(outdir, f'bio-hero-{slug}.jpg')
    cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
           '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-pix_fmt', 'yuv420p', '-profile:v', 'high',
           '-movflags', '+faststart', '-an', mp4]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in range(N):
        t = f / FPS
        arr = gradient_bg(c1, c2, c3, t)
        arr = motif(t, arr)
        arr = light_sweep(arr, t)
        arr = vignette_grain(arr, t)
        frame = np.clip(arr, 0, 255).astype(np.uint8)
        p.stdin.write(frame.tobytes())
        if f == N // 3:
            Image.fromarray(frame).save(poster, quality=82, optimize=True, progressive=True)
    p.stdin.close()
    p.wait()
    print(slug, os.path.getsize(mp4), os.path.getsize(poster))


if __name__ == '__main__':
    render(sys.argv[1], sys.argv[2])
