#!/bin/bash
# Runs inside debian:trixie-20261104-slim. Apt is pinned to the 2026-11-20 Debian snapshot.
# Generates the synthetic MP3s, builds mpg123 natively (generic and default CPU), decodes them.
set -euo pipefail
cd "$(dirname "$0")"
cat > /etc/apt/sources.list.d/debian.sources <<SRC
Types: deb
URIs: http://snapshot.debian.org/archive/debian/20261120T000000Z
Suites: trixie
Components: main
Check-Valid-Until: no
Signed-By: /usr/share/keyrings/debian-archive-keyring.gpg
SRC
export DEBIAN_FRONTEND=noninteractive
apt-get -qq update && apt-get -qq install -y --no-install-recommends ffmpeg gcc libc6-dev make bzip2 >/dev/null
dpkg-query -W ffmpeg gcc libmp3lame0 > out/native-packages.txt

mkdir -p out/mp3 out/pcm
# Clips match the retail MP3 formats. Retail MP3 data has no Xing/Info/LAME frame, so none is written here.
# mono64: the 2051 mono 44.1 kHz 64 kbps sounds. stereo128: the music. stereo22k: the 13 MPEG-2 22.05 kHz sounds.
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc=0.4*sin(2*PI*(200+150*sin(2*PI*0.7*t))*t)+0.1*sin(2*PI*1800*t)*sin(2*PI*3*t)+0.05*(random(0)-0.5):s=44100:d=10" \
  -ac 1 -c:a libmp3lame -b:a 64k -write_xing 0 out/mp3/mono64.mp3
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc=0.3*sin(2*PI*220*t)+0.2*sin(2*PI*(440+20*sin(2*PI*5*t))*t)+0.05*(random(0)-0.5)|0.3*sin(2*PI*330*t)+0.2*sin(2*PI*(660+30*sin(2*PI*3*t))*t)+0.05*(random(1)-0.5):s=44100:d=120" \
  -ac 2 -c:a libmp3lame -b:a 128k -write_xing 0 out/mp3/stereo128.mp3
ffmpeg -loglevel error -y -f lavfi -i "aevalsrc=0.3*sin(2*PI*220*t)+0.05*(random(0)-0.5)|0.3*sin(2*PI*330*t)+0.05*(random(1)-0.5):s=22050:d=30" \
  -ac 2 -c:a libmp3lame -b:a 64k -write_xing 0 out/mp3/stereo22k.mp3
ls -l out/mp3

for cpu in generic auto; do
  rm -rf /tmp/mpg123 && mkdir -p /tmp/mpg123 && tar xjf out/src/mpg123-1.33.7.tar.bz2 -C /tmp/mpg123 --strip-components=1
  (cd /tmp/mpg123 && ./configure -q --prefix=/tmp/mpg123-$cpu --disable-shared --enable-static --disable-components --enable-libmpg123 \
     $( [ $cpu = generic ] && echo --with-cpu=generic ) >/dev/null && make -s -j8 >/dev/null 2>&1 && make -s install >/dev/null 2>&1)
  gcc -O2 -DWITH_MPG123 -DWITH_MINIMP3 -Iout/src -I/tmp/mpg123-$cpu/include decode.c /tmp/mpg123-$cpu/lib/libmpg123.a -lm -o out/decode-native-$cpu
done
for f in mono64 stereo128 stereo22k; do
  ./out/decode-native-generic mpg123 out/mp3/$f.mp3 out/pcm/$f.native-mpg123-generic.pcm 5
  ./out/decode-native-auto mpg123 out/mp3/$f.mp3 out/pcm/$f.native-mpg123-auto.pcm 5
  ./out/decode-native-generic minimp3 out/mp3/$f.mp3 out/pcm/$f.native-minimp3.pcm 5
done | tee out/native-results.txt
