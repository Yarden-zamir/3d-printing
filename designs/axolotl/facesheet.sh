sh run.sh model.py .2 faces | cut -c1-120
uv run --no-project --python 3.13 --with bpy --with numpy faces.py out/faces >out/faces.log 2>&1; grep -i "error" out/faces.log
cd out/faces; set --; for v in front three; do for f in v1 wide baby doll; do set -- "$@" -i $f-$v.png; done; done
ffmpeg -nostdin -v error -y "$@" -filter_complex "[0][1][2][3]hstack=4[a];[4][5][6][7]hstack=4[b];[a][b]vstack,scale=1920:-1" all.png
