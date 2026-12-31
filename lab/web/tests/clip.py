import json
import struct

h = json.load(open("parameters.json", encoding="utf8"))["height"]
p = [(0, 0, 0), (8, 0, 0), (0, 2, 0), (0, 0, h)]
with open("clip.stl", "wb") as f:
    faces = [(0, 2, 1), (0, 1, 3), (1, 2, 3), (2, 0, 3)]
    f.write(bytes(80) + struct.pack("<I", len(faces)))
    for t in faces:
        f.write(struct.pack("<12fH", 0, 0, 0, *[v for i in t for v in p[i]], 0))
json.dump({"parts": [{"id": "clip", "name": "clip", "file": "clip.stl"}], "joints": []}, open("assembly.json", "w", encoding="utf8"))
