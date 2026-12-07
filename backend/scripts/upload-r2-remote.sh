#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
AUDIO_DIR="r2-audio-build/audio"
if [ ! -d "$AUDIO_DIR" ]; then
  echo "Run .venv-tts/bin/python scripts/generate_vieneu_audio.py first."
  exit 1
fi
find "$AUDIO_DIR" -type f -name "*.mp3" | sort | while read -r f; do
  key="${f#r2-audio-build/}"
  echo "Uploading $key -> fc-ron-media/$key ..."
  npx wrangler r2 object put "fc-ron-media/$key" --remote --file="$f"
done
echo "Done uploading all audio files to remote Cloudflare R2."
