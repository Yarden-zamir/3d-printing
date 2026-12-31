#!/bin/sh
# Joins the six shots with short fades and two captions.
F=out/film; X=0.4; FONT="C\:/Windows/Fonts/seguisb.ttf"
cap() { echo "drawtext=fontfile='$FONT':text='$1':fontsize=46:fontcolor=0x24433b:x=$4:y=$5:alpha='if(lt(t,$2),0,if(lt(t,$2+.5),(t-$2)/.5,if(lt(t,$3-.5),1,if(lt(t,$3),($3-t)/.5,0))))'"; }
ffmpeg -nostdin -v error -y $(for s in face turn walk curl press end; do echo "-framerate 30 -i $F/$s/%04d.jpg"; done) -filter_complex "
[0][1]xfade=transition=fade:duration=$X:offset=4.0[a];[a][2]xfade=transition=fade:duration=$X:offset=9.6[b];[b][3]xfade=transition=fade:duration=$X:offset=15.2[c];[c][4]xfade=transition=fade:duration=$X:offset=19.2[d];[d][5]xfade=transition=fade:duration=$X:offset=25.2[e];
[e]$(cap 'Body prints already linked, no supports' 5.0 9.2 '(w-text_w)/2' 70),$(cap 'Eyes, smile and gills' 19.9 24.8 1370 800),$(cap 'press in from below' 19.9 24.8 1370 860),scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[v]" -map "[v]" -r 30 -c:v libx264 -preset slow -crf 17 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -an out/pictures/axolotl-film.mp4
