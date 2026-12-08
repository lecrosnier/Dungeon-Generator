#!/usr/bin/env bash
# Génère src/render/fontData.ts : Montserrat (SIL OFL 1.1) figée à la graisse 800, limitée aux chiffres 0-9.
# Usage : scripts/subset-font.sh [Montserrat[wght].ttf]   (télécharge la police variable si aucun argument)
# Prérequis : fontTools (pyftsubset, fonttools). Pas de WOFF2 : brotli n'est pas requis.
set -euo pipefail
cd "$(dirname "$0")/.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
SRC="${1:-}"
if [ -z "$SRC" ]; then
  SRC="$WORK/Montserrat-VF.ttf"
  curl -sSL -o "$SRC" 'https://github.com/google/fonts/raw/main/ofl/montserrat/Montserrat%5Bwght%5D.ttf'
fi
export PYTHONPATH="${PYTHONPATH:-$HOME/.local/lib/python3.10/site-packages}"
PYFT="$(command -v pyftsubset || echo "$HOME/.local/bin/pyftsubset")"
python3 -m fontTools varLib.instancer "$SRC" wght=800 -o "$WORK/inst.ttf" >/dev/null
"$PYFT" "$WORK/inst.ttf" --text=0123456789 --layout-features= --no-hinting --name-IDs= \
  --output-file="$WORK/digits.ttf"
# Table name minimale (famille, style, nom complet, nom PostScript) : exigée par le lecteur TTF de jsPDF.
python3 - "$WORK/digits.ttf" <<'PY'
import sys
from fontTools.ttLib import TTFont
font = TTFont(sys.argv[1])
for name_id, value in ((1, 'Montserrat Digits'), (2, 'Regular'), (4, 'Montserrat Digits'), (6, 'MontserratDigits-ExtraBold')):
    font['name'].setName(value, name_id, 3, 1, 0x409)
font.save(sys.argv[1])
PY
B64="$(base64 -w0 "$WORK/digits.ttf")"
cat > src/render/fontData.ts <<TS
// Généré par scripts/subset-font.sh — ne pas modifier à la main.
// Montserrat ExtraBold (800), chiffres 0-9 uniquement. Licence : assets/fonts/Montserrat-OFL.txt (SIL OFL 1.1).
export const LABEL_FONT_FAMILY = 'Montserrat Digits';
export const LABEL_FONT_TTF_BASE64 = '$B64';
TS
wc -c src/render/fontData.ts
