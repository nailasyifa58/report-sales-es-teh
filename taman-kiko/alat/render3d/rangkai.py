# Setelah render.js: menggabungkan kiko-putar-0..8.webp menjadi lembar animasi 25 tahap (perlu: pip install pillow)
from PIL import Image
import os, math
G=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../gambar/')
p=[f'{G}kiko-putar-{i}.webp' for i in range(9)];f=[Image.open(x).convert('RGBA').resize((364,440)) for x in p]
o=Image.new('RGBA',(364*25,440))
for i in range(25):o.paste(f[round(4-4*math.cos(math.pi*i/24))],(364*i,0))
o.save(G+'kiko-putar.webp',quality=80,method=6)
for x in p:os.remove(x)
