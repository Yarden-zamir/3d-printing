#!/bin/sh
# Renders the finals and builds the comparison pictures. sh variants_compare.sh
O=out/pictures/faces-v3; R=out/faces-v3/renders; mkdir -p $O $R
B="uv run --no-project --python 3.13 --with bpy --with numpy variants_render.py $R"
$B ABC 110 >out/r1.log 2>&1 & $B DEn 110 >out/r2.log 2>&1 & wait; grep -hi "error" out/r1.log out/r2.log
FONT="C\:/Windows/Fonts/seguisb.ttf"
for f in A B C D E n; do
  l=$f; [ $f = n ] && l=now
  T="drawtext=fontfile='$FONT':text='$l':fontsize=110:fontcolor=0x1d3a33:x=45:y=30"
  ffmpeg -nostdin -v error -y -i $R/$f-three.png -vf "crop=1500:1130:100:40,$T" $R/$f-c3.png
  ffmpeg -nostdin -v error -y -i $R/$f-front.png -vf "crop=1500:860:50:190" $R/$f-c1.png
  ffmpeg -nostdin -v error -y -i $R/$f-c3.png -i $R/$f-c1.png -filter_complex "vstack,pad=iw+16:ih+16:8:8:white" $R/$f-cell.png
  [ $f = n ] || cp $R/$f-three.png $O/$f.png
done
cd $R
ffmpeg -nostdin -v error -y -i A-cell.png -i B-cell.png -i C-cell.png -i D-cell.png -i E-cell.png -i n-cell.png -filter_complex "hstack=6,scale=4800:-1" ../../pictures/faces-v3/compare.png
ffmpeg -nostdin -v error -y -i A-cell.png -i B-cell.png -i C-cell.png -i D-cell.png -i E-cell.png -i n-cell.png -filter_complex "[0][1]hstack[a];[2][3]hstack[b];[4][5]hstack[c];[a][b][c]vstack=3,scale=1600:-1" ../../pictures/faces-v3/compare-phone.png
