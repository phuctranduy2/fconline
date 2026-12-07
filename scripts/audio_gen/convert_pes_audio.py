"""
Giải mã toàn bộ file `.awb` trong `raw_pes_audio/` bằng `vgmstream-cli` (chia chunk theo subsong
để tiết kiệm dung lượng ổ đĩa), sau đó dùng `ffmpeg` + bộ lọc `silenceremove` cắt sạch khoảng lặng
đầu/đuôi và nén sang MP3 (64kbps, mono) vào `converted_mp3/<tên_bank>/<index>.mp3`.
"""
from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
RAW_ROOT = REPO_ROOT / "raw_pes_audio"
OUT_ROOT = REPO_ROOT / "converted_mp3"

SILENCE_FILTER = (
    "silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:detection=peak,"
    "areverse,"
    "silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:detection=peak,"
    "areverse"
)


def get_stream_count(awb_path: Path) -> int:
    res = subprocess.run(
        ["vgmstream-cli", "-m", str(awb_path)],
        capture_output=True,
        text=True,
        check=True,
    )
    m = re.search(r"stream count:\s*(\d+)", res.stdout)
    return int(m.group(1)) if m else 1


def encode_one(args: tuple[Path, Path]) -> bool:
    wav_path, mp3_path = args
    mp3_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-threads",
                "1",
                "-i",
                str(wav_path),
                "-af",
                SILENCE_FILTER,
                "-codec:a",
                "libmp3lame",
                "-b:a",
                "64k",
                "-ac",
                "1",
                str(mp3_path),
            ],
            check=True,
        )
        return True
    except subprocess.CalledProcessError:
        return False
    finally:
        try:
            wav_path.unlink(missing_ok=True)
        except OSError:
            pass


def convert_awb(awb_path: Path, out_dir: Path, chunk_size: int, workers: int) -> tuple[int, int]:
    total = get_stream_count(awb_path)
    bank = awb_path.stem
    bank_out = out_dir / bank
    bank_out.mkdir(parents=True, exist_ok=True)

    exported = 0
    failed = 0
    t_bank = time.time()
    print(f"\n==> [{bank}] {total} streams -> {bank_out}")

    for start in range(1, total + 1, chunk_size):
        end = min(total, start + chunk_size - 1)
        # Kiểm tra nhanh xem cả chunk đã có đủ .mp3 chưa (hỗ trợ resume)
        expected = [bank_out / f"{idx:05d}.mp3" for idx in range(start, end + 1)]
        if all(p.exists() and p.stat().st_size > 0 for p in expected):
            exported += len(expected)
            continue

        tmp_dir = Path(tempfile.mkdtemp(prefix=f"pes_{bank}_{start}_"))
        try:
            subprocess.run(
                [
                    "vgmstream-cli",
                    "-s",
                    str(start),
                    "-S",
                    str(end),
                    "-i",
                    "-o",
                    str(tmp_dir / "?s.wav"),
                    str(awb_path),
                ],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
            )

            jobs: list[tuple[Path, Path]] = []
            for wav_file in sorted(tmp_dir.glob("*.wav")):
                stem_num = int(wav_file.stem) if wav_file.stem.isdigit() else None
                if stem_num is None:
                    continue
                mp3_file = bank_out / f"{stem_num:05d}.mp3"
                if mp3_file.exists() and mp3_file.stat().st_size > 0:
                    wav_file.unlink(missing_ok=True)
                    exported += 1
                else:
                    jobs.append((wav_file, mp3_file))

            with ThreadPoolExecutor(max_workers=workers) as ex:
                for ok in ex.map(encode_one, jobs):
                    if ok:
                        exported += 1
                    else:
                        failed += 1
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

        elapsed = time.time() - t_bank
        rate = exported / max(0.1, elapsed)
        print(f"  [{bank}] {end}/{total} ({exported} ok, {failed} err, {rate:.1f} files/s)", flush=True)

    return exported, failed


def main() -> None:
    parser = argparse.ArgumentParser(description="Chuyển toàn bộ PES .awb/.hca sang .mp3 cắt khoảng lặng")
    parser.add_argument("--chunk-size", type=int, default=2000, help="Số stream mỗi batch (mặc định 2000)")
    parser.add_argument("--workers", type=int, default=min(10, os.cpu_count() or 8), help="Số luồng ffmpeg song song")
    parser.add_argument("--only", nargs="*", default=None, help="Chỉ xử lý các file AWB có tên chứa chuỗi này")
    args = parser.parse_args()

    awb_files = sorted(RAW_ROOT.rglob("*.awb"))
    if args.only:
        awb_files = [p for p in awb_files if any(tag in p.name for tag in args.only)]

    if not awb_files:
        raise SystemExit(f"Không tìm thấy file .awb nào trong {RAW_ROOT}")

    OUT_ROOT.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    grand_ok = 0
    grand_err = 0

    for awb in awb_files:
        ok, err = convert_awb(awb, OUT_ROOT, args.chunk_size, args.workers)
        grand_ok += ok
        grand_err += err

    total_mp3 = sum(1 for _ in OUT_ROOT.rglob("*.mp3"))
    print(f"\nALL_PES_CONVERTED: ok={grand_ok}, err={grand_err}, total_mp3_on_disk={total_mp3}, elapsed={time.time()-t0:.1f}s")


if __name__ == "__main__":
    main()
