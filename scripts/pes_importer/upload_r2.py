"""
Đẩy toàn bộ thư mục `output_audio/` (bao gồm cả `manifest.json` và tất cả `.mp3`) lên Cloudflare R2
bằng `npx wrangler r2 object put` dưới prefix `audio/...` với header:
  Cache-Control: public, max-age=31536000

Cách chạy:
  python3 scripts/pes_importer/upload_r2.py --local
  python3 scripts/pes_importer/upload_r2.py --remote
"""
from __future__ import annotations

import argparse
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
BACKEND_DIR = REPO_ROOT / "backend"
OUT_ROOT = REPO_ROOT / "output_audio"
CACHE_CONTROL = "public, max-age=31536000"


def content_type_for(path: Path) -> str:
    ext = path.suffix.lower()
    if ext == ".mp3":
        return "audio/mpeg"
    if ext == ".json":
        return "application/json; charset=utf-8"
    return "application/octet-stream"


def upload_file(bucket: str, r2_key: str, local_path: Path, remote: bool) -> str:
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
        f"--content-type={content_type_for(local_path)}",
    ]
    subprocess.run(
        cmd,
        cwd=str(BACKEND_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        check=True,
    )
    return r2_key


def main() -> None:
    parser = argparse.ArgumentParser(description="Upload output_audio/ lên Cloudflare R2")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--local", action="store_true", help="Upload lên R2 local dev (mặc định)")
    mode.add_argument("--remote", action="store_true", help="Upload lên Cloudflare R2 production")
    parser.add_argument("--bucket", default="fc-ron-media", help="Tên R2 bucket (mặc định: fc-ron-media)")
    parser.add_argument("--prefix", default="audio", help="Thư mục prefix trên R2 (mặc định: audio)")
    parser.add_argument("--workers", type=int, default=6, help="Số luồng upload song song (mặc định: 6)")
    args = parser.parse_args()

    if not OUT_ROOT.exists():
        raise SystemExit(f"Chưa thấy thư mục {OUT_ROOT}. Hãy chạy classify_and_manifest.py trước.")

    files = sorted(
        p for p in OUT_ROOT.rglob("*")
        if p.is_file() and p.suffix.lower() in {".mp3", ".json"}
    )
    if not files:
        raise SystemExit(f"Không có file .mp3/.json nào trong {OUT_ROOT}.")

    remote = bool(args.remote)
    prefix = args.prefix.strip("/")
    mode_label = "REMOTE Cloudflare R2" if remote else "LOCAL Wrangler R2"
    print(f"Uploading {len(files)} files (including manifest.json) -> {args.bucket}/{prefix}/ ({mode_label})...")

    # Upload các file .mp3 trước, rồi upload manifest.json cuối cùng để tránh race condition
    manifest_files = [p for p in files if p.name == "manifest.json"]
    asset_files = [p for p in files if p.name != "manifest.json"]

    def make_key(p: Path) -> str:
        rel = p.relative_to(OUT_ROOT).as_posix()
        return f"{prefix}/{rel}" if prefix else rel

    done = 0
    total = len(files)
    workers = 1 if not remote else max(1, args.workers)

    with ThreadPoolExecutor(max_workers=workers) as ex:
        futures = [ex.submit(upload_file, args.bucket, make_key(p), p, remote) for p in asset_files]
        for fut in as_completed(futures):
            try:
                key = fut.result()
            except subprocess.CalledProcessError as e:
                err = e.stderr.decode("utf-8", errors="replace") if e.stderr else str(e)
                print(f"Lỗi upload: {err}", file=sys.stderr)
                raise
            done += 1
            if done % 25 == 0 or done == len(asset_files):
                print(f"  Uploaded {done}/{total} -> {key}")

    for p in manifest_files:
        key = make_key(p)
        upload_file(args.bucket, key, p, remote=remote)
        done += 1
        print(f"  Uploaded {done}/{total} -> {key}")

    print("R2_UPLOAD_COMPLETE")


if __name__ == "__main__":
    main()
