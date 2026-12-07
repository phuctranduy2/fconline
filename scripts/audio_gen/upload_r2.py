"""
Quét thư mục `scripts/audio_gen/output_audio/` và upload toàn bộ file `.mp3` lên Cloudflare R2
theo đường dẫn `audio/...`, gắn sẵn header `Cache-Control: public, max-age=31536000`.

Chạy:
  python scripts/audio_gen/upload_r2.py --local
  python scripts/audio_gen/upload_r2.py --remote
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
OUT_ROOT = SCRIPT_DIR / "output_audio"
CACHE_CONTROL = "public, max-age=31536000"


def upload_file(bucket: str, r2_key: str, local_path: Path, remote: bool) -> None:
    cmd = [
        "npx",
        "wrangler",
        "r2",
        "object",
        "put",
        f"{bucket}/{r2_key}",
        "--remote" if remote else "--local",
        f"--file={local_path}",
        f"--cache-control={CACHE_CONTROL}",
        "--content-type=audio/mpeg",
    ]
    subprocess.run(
        cmd,
        cwd=str(BACKEND_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        check=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Upload output_audio/ lên Cloudflare R2")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--local", action="store_true", help="Upload lên R2 local dev (mặc định)")
    mode.add_argument("--remote", action="store_true", help="Upload lên Cloudflare R2 production")
    parser.add_argument("--bucket", default="fc-ron-media", help="Tên R2 bucket (mặc định: fc-ron-media)")
    args = parser.parse_args()

    if not OUT_ROOT.exists():
        raise SystemExit(f"Chưa thấy thư mục {OUT_ROOT}. Hãy chạy generate_commentary.py trước.")

    mp3_files = sorted(OUT_ROOT.rglob("*.mp3"))
    if not mp3_files:
        raise SystemExit(f"Không có file .mp3 nào trong {OUT_ROOT}.")

    remote = bool(args.remote)
    mode_label = "REMOTE Cloudflare R2" if remote else "LOCAL Wrangler R2"
    print(f"Uploading {len(mp3_files)} MP3 files -> {args.bucket} ({mode_label})...")

    for idx, fpath in enumerate(mp3_files, 1):
        rel = fpath.relative_to(OUT_ROOT).as_posix()
        r2_key = f"audio/{rel}"
        try:
            upload_file(args.bucket, r2_key, fpath, remote=remote)
        except subprocess.CalledProcessError as e:
            err = e.stderr.decode("utf-8", errors="replace") if e.stderr else str(e)
            print(f"Lỗi upload {r2_key}: {err}", file=sys.stderr)
            raise
        if idx % 10 == 0 or idx == len(mp3_files):
            print(f"  Uploaded {idx}/{len(mp3_files)} -> /{r2_key}")

    print("R2_UPLOAD_COMPLETE")


if __name__ == "__main__":
    main()
