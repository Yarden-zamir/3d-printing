#!/bin/sh
# sh variants_sheet.sh <grid> <out> <samples> : build, render in two halves, tile a quick contact sheet
sh run.sh variants.py $1 2>&1 | tail -30
B="uv run --no-project --python 3.13 --with bpy --with numpy variants_render.py"
$B $2 ABC $3 >out/r1.log 2>&1 & $B $2 DEn $3 >out/r2.log 2>&1 & wait; grep -hi "error" out/r1.log out/r2.log
cd $2; set --; for v in three front; do for f in A B C D E n; do set -- "$@" -i $f-$v.png; done; done
ffmpeg -nostdin -v error -y "$@" -filter_complex "[0][1][2]hstack=3[a];[3][4][5]hstack=3[b];[6][7][8]hstack=3[c];[9][10][11]hstack=3[d];[a][b][c][d]vstack=4,scale=2000:-1" all.png
