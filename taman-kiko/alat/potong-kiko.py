# Memotong lembar karakter Kiko (2 baris x 5) menjadi sprite game. Perlu: pip install pillow numpy opencv-python-headless
# Pakai: python3 potong-kiko.py lembar.jpg folder-gambar      (menggantikan sprite Kiko dari render3d)
import sys, numpy as np, cv2
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
S = 4
im = cv2.imread(src).astype(np.float32)[:, :, ::-1]
H, W = im.shape[:2]
bg = np.median(im[:40].reshape(-1, 3), 0)
big = cv2.resize(cv2.bilateralFilter(im, 5, 9, 2), (W*S, H*S), interpolation=cv2.INTER_LANCZOS4).clip(0, 255)
warm = big[:, :, 0] - big[:, :, 2]                       # latar & bayangan kebiruan (<0), Kiko hangat (>0)
luar = (warm < 14).astype(np.uint8)
n, lab = cv2.connectedComponents(luar, connectivity=4)
area = np.bincount(lab.ravel()); luar = lab == lab[2, 2]
for k in np.where(area > 1500)[0]:                       # celah latar yang terkurung, mis. di antara tangan dan badan
    m = lab == k
    if k and np.where(m)[0].max() < H*S*.53 and np.abs(np.median(big[m], 0) - bg).max() < 14: luar |= m
pudar = (warm < 46) & (big.min(2) > 140)                  # sisa latar terang di sela rambut
for _ in range(5): luar |= pudar & (cv2.dilate(luar.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0)
isi = (~luar).astype(np.uint8)
n, lab, st, _ = cv2.connectedComponentsWithStats(isi)
kotak = sorted([i for i in range(1, n) if st[i, 4] > 20000*S], key=lambda i: (st[i, 1] > H*S*.5, st[i, 0]))
assert len(kotak) == 10, len(kotak)

def ambil(i, pad=24):
    x, y, w, h = st[i, :4]; y0, y1, x0, x1 = max(0, y-pad), y+h+pad, max(0, x-pad), x+w+pad
    m = (lab[y0:y1, x0:x1] == i).astype(np.uint8); rgb = big[y0:y1, x0:x1].copy()
    a = cv2.GaussianBlur(cv2.erode(m, np.ones((3, 3), np.uint8), iterations=2).astype(np.float32), (0, 0), 1.6)
    # warna tepi diganti warna bagian dalam terdekat supaya tidak ada garis biru
    inti = cv2.erode(m, np.ones((3, 3), np.uint8), iterations=5)
    _, L = cv2.distanceTransformWithLabels(1-inti, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    peta = np.zeros((L.max()+1, 3), np.float32); peta[L[inti > 0]] = rgb[inti > 0]
    rgb = np.where(inti[..., None] > 0, rgb, peta[L])
    # volume: bentuk digembungkan dari siluet lalu disinari dari kiri atas
    d = cv2.distanceTransform(m, cv2.DIST_L2, 5); R = min(m.shape)*.3
    z = np.sqrt(np.clip(1-(1-np.minimum(d/R, 1))**2, 0, 1)); z = cv2.GaussianBlur(z, (0, 0), R*.13)
    gx, gy = cv2.Sobel(z, cv2.CV_32F, 1, 0)*R/8, cv2.Sobel(z, cv2.CV_32F, 0, 1)*R/8
    nz = 1/np.sqrt(gx*gx+gy*gy+1); lam = (-gx*nz*-.42 + -gy*nz*-.62 + nz*.66)
    f = np.clip(.80+.34*lam, .74, 1.13)[..., None]
    rgb = np.clip(rgb*1.05*f + 16*np.clip(lam-.86, 0, 1)[..., None]*4, 0, 255)
    y, x = np.where(m); s = slice(y.min()-4, y.max()+5), slice(x.min()-4, x.max()+5)
    return rgb[s], a[s], z[s]

def taruh(g, w, h, box, bayang):
    rgb, a, z = g; x0, y0, x1, y1 = box; k = min((x1-x0)/a.shape[1], (y1-y0)/a.shape[0])
    nw, nh = round(a.shape[1]*k), round(a.shape[0]*k); f = lambda q: cv2.resize(q, (nw, nh), interpolation=cv2.INTER_AREA)
    A = f(a); C = f(rgb*a[..., None])/np.maximum(A, 1e-3)[..., None]
    C = np.clip(C+.55*(C-cv2.GaussianBlur(C, (0, 0), 1.5)), 0, 255)
    px, py = (x0+x1-nw)//2, y1-nh if bayang else (y0+y1-nh)//2
    o = np.zeros((h, w, 4), np.float32)
    if bayang:
        yy, xx = np.mgrid[:h, :w]; q = ((xx-w/2)/(nw*.5))**2+((yy-(y1-9))/17)**2
        o[..., :3] = (28, 62, 110); o[..., 3] = .42*np.clip(1-q, 0, 1)**1.1
    s = o[py:py+nh, px:px+nw]; aa = A[..., None]; al = aa+s[..., 3:]*(1-aa)
    s[..., :3] = (C*aa+s[..., :3]*s[..., 3:]*(1-aa))/np.maximum(al, 1e-3); s[..., 3:] = al
    return o, (px, py, nw, nh, f(z))

def simpan(o, nama, mutu=90):
    q = o.copy(); q[..., 3] *= 255; Image.fromarray(q.clip(0, 255).astype(np.uint8), 'RGBA').save(f'{out}/{nama}.webp', quality=mutu, method=6)

for i, nama in [(0, 'kiko-duduk'), (3, 'kiko-tidur')]:
    simpan(taruh(ambil(kotak[i]), 430, 520, (22, 12, 408, 508), True)[0], nama)
for i, nama in enumerate(['kaget', 'marah', 'sedih', 'senang', 'takut', 'tidur']):
    simpan(taruh(ambil(kotak[4+i]), 400, 400, (14, 14, 386, 386), False)[0], 'muka-'+nama)
# menoleh: bagian yang lebih menonjol bergeser lebih jauh
o, (px, py, nw, nh, z) = taruh(ambil(kotak[1]), 364, 440, (14, 14, 350, 428), True)
D = np.zeros((440, 364), np.float32); D[py:py+nh, px:px+nw] = z
D = cv2.GaussianBlur(D, (0, 0), 7); D *= np.clip((415-np.mgrid[:440, :364][0])/150, 0, 1)
yy, xx = np.mgrid[:440, :364].astype(np.float32); pre = o.copy(); pre[..., :3] *= pre[..., 3:]
strip = np.zeros((440, 364*25, 4), np.float32)
for i in range(25):                                      # melambat halus di kedua ujung
    t = float(-np.cos(np.pi*i/24)); naik = np.clip((400-yy)/330, 0, 1)
    f = cv2.remap(pre, xx-t*(13*D+5*naik), yy, cv2.INTER_CUBIC).clip(0, 255)
    f[..., 3] = f[..., 3].clip(0, 1); f[..., :3] /= np.maximum(f[..., 3:], 1e-3); strip[:, i*364:(i+1)*364] = f
simpan(strip, 'kiko-putar', 80)
