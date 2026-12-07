"""
Tự động tải ảnh cầu thủ tách nền (strCutout, fallback strThumb) từ TheSportsDB API
cho toàn bộ cầu thủ trong database/CSV, lưu vào `output_avatars/{player_id}.png`
và đẩy lên Cloudflare R2 (`fc-ron-media/avatars/{player_id}.png`).

Cách chạy:
  python3 scripts/fetch_avatars.py --local
  python3 scripts/fetch_avatars.py --remote
"""
from __future__ import annotations

import argparse
import csv
import json
import ssl
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

SSL_CTX = ssl._create_unverified_context()

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parent
BACKEND_DIR = REPO_ROOT / "backend"
CSV_PATH = BACKEND_DIR / "data" / "eafc26_sample.csv"
OUT_DIR = REPO_ROOT / "output_avatars"
CACHE_CONTROL = "public, max-age=31536000"
USER_AGENT = "FCRonOnline/1.0"


def fetch_json(url: str) -> dict:
    for attempt in range(3):
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        try:
            with urllib.request.urlopen(req, timeout=15, context=SSL_CTX) as resp:
                return json.loads(resp.read().decode("utf-8", errors="replace"))
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                wait_s = int(e.headers.get("Retry-After", "40")) + 2
                print(f"  [429] TheSportsDB rate-limited, waiting {wait_s}s...", flush=True)
                time.sleep(wait_s)
                continue
            raise
    return {}


def download_file(url: str, dst: Path) -> bool:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=20, context=SSL_CTX) as resp:
            data = resp.read()
        if len(data) < 1024:
            return False
        dst.write_bytes(data)
        return True
    except Exception:
        return False


def find_player_image_url(name: str) -> str | None:
    q = urllib.parse.quote(name)
    url = f"https://www.thesportsdb.com/api/v1/json/123/searchplayers.php?p={q}"
    try:
        data = fetch_json(url)
    except Exception:
        return None
    players = data.get("player") or []
    if not players:
        return None
    # Ưu tiên cầu thủ bóng đá (Soccer) có strCutout
    soccer = [p for p in players if (p.get("strSport") or "").lower() == "soccer"]
    pool = soccer if soccer else players
    for p in pool:
        if p.get("strCutout"):
            return str(p["strCutout"]).strip()
    for p in pool:
        if p.get("strThumb"):
            return str(p["strThumb"]).strip()
    return None


def upload_to_r2(bucket: str, key: str, local_path: Path, remote: bool) -> None:
    cmd = [
        "npx",
        "wrangler",
        "r2",
        "object",
        "put",
        f"{bucket}/{key}",
        "--remote" if remote else "--local",
        f"--file={local_path}",
        f"--cache-control={CACHE_CONTROL}",
        "--content-type=image/png",
    ]
    subprocess.run(
        cmd,
        cwd=str(BACKEND_DIR),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.PIPE,
        check=True,
    )


def load_players() -> list[tuple[int, str]]:
    # Ưu tiên đọc từ backend đang chạy (/api/players) để khớp 100% player.id trong D1
    try:
        data = fetch_json("http://127.0.0.1:8787/api/players")
        rows = data.get("players") or []
        if rows:
            return [(int(r["id"]), str(r["name"])) for r in rows]
    except Exception:
        pass
    # Fallback đọc từ CSV (id 1..N)
    out: list[tuple[int, str]] = []
    with CSV_PATH.open("r", encoding="utf-8") as f:
        for idx, row in enumerate(csv.DictReader(f), 1):
            out.append((idx, row["name"].strip()))
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description="Tải ảnh tách nền cầu thủ từ TheSportsDB và đẩy lên R2")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--local", action="store_true", help="Upload lên R2 local dev (mặc định)")
    mode.add_argument("--remote", action="store_true", help="Upload lên Cloudflare R2 production")
    parser.add_argument("--no-upload", action="store_true", help="Chỉ tải về output_avatars/, không upload R2")
    parser.add_argument("--bucket", default="fc-ron-media", help="Tên bucket R2 (mặc định: fc-ron-media)")
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    players = load_players()
    print(f"Fetching cutout avatars for {len(players)} players from TheSportsDB...")

    remote = bool(args.remote)
    ok_count = 0
    mapping: dict[str, str] = {}

    for pid, name in players:
        out_png = OUT_DIR / f"{pid}.png"
        if not out_png.exists() or out_png.stat().st_size < 1024:
            img_url = find_player_image_url(name)
            if not img_url and " " in name:
                # Thử tìm theo họ nếu tên đầy đủ không có
                img_url = find_player_image_url(name.split()[-1])
            if img_url and download_file(img_url, out_png):
                print(f"  [OK] #{pid:02d} {name:22s} -> {out_png.name} ({out_png.stat().st_size // 1024}KB)")
            else:
                print(f"  [MISS] #{pid:02d} {name}")
                continue
            time.sleep(2.2)
        else:
            print(f"  [CACHE] #{pid:02d} {name}")

        ok_count += 1
        r2_key = f"avatars/{pid}.png"
        mapping[str(pid)] = f"/r2/{r2_key}"
        if not args.no_upload:
            upload_to_r2(args.bucket, r2_key, out_png, remote=remote)

    (OUT_DIR / "avatars_map.json").write_text(json.dumps(mapping, indent=2), encoding="utf-8")
    print(f"\nAVATARS_DONE: {ok_count}/{len(players)} downloaded" + ("" if args.no_upload else " & uploaded to R2"))


if __name__ == "__main__":
    main()
