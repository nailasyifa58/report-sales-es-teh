# Setelah render.js: menggabungkan kiko-putar-0..8.webp menjadi satu lembar animasi (perlu: pip install pillow)
from PIL import Image
import os
G=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../gambar/')
o=Image.new('RGBA',(364*9,440))
for i in range(9):
    p=f'{G}kiko-putar-{i}.webp';o.paste(Image.open(p).convert('RGBA').resize((364,440)),(364*i,0));os.remove(p)
o.save(G+'kiko-putar.webp',quality=86,method=6)
