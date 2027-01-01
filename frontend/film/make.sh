#!/bin/sh
# Makes the website's film (wide for computers, tall for phones) from film.html.
# Needs Playwright and ffmpeg. Usage: sh film/make.sh <empty work folder>
set -e
cd "$(dirname "$0")/.."
for shape in wide tall; do
  node film/render.cjs $shape "$1/$shape" 0 2 & node film/render.cjs $shape "$1/$shape" 1 2 & wait
  # the glow is a slow dark gradient: a little noise keeps it from breaking into bands
  ffmpeg -v error -y -framerate 30 -i "$1/$shape/%05d.jpg" -vf "noise=alls=2:allf=t" -c:v libx264 -preset slow \
    -crf 25 -x264-params aq-mode=3 -pix_fmt yuv420p -movflags +faststart -an "src/features/landing/media/film-$shape.mp4"
  cp "$1/$shape/00072.jpg" "src/features/landing/media/film-$shape.jpg"
done
