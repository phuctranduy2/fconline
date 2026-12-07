"""
Tạo kho âm thanh Bình luận viên tiếng Việt chuẩn FC Online bằng Gemini TTS API (`gemini-2.5-flash-preview-tts`),
tự động cắt sạch khoảng lặng đầu/đuôi qua FFmpeg `silenceremove`, xuất MP3 64kbps mono vào `output_audio/`.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from google import genai
from google.genai import types

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
DATA_JSON = SCRIPT_DIR / "scripts_data.json"
OUT_ROOT = SCRIPT_DIR / "output_audio"

PROMPT_BLV1 = (
    "Đọc với phong cách bình luận viên bóng đá Việt Nam cực kỳ hào hứng, nhịp nhanh, "
    "đầy lửa, phát âm tên cầu thủ nước ngoài chuẩn xác"
)
PROMPT_BLV2 = (
    "Đọc với phong cách chuyên gia bình luận bóng đá Việt Nam điềm tĩnh, sâu sắc, giọng trầm ấm"
)
PROMPT_PLAYER_INTENSITY = {
    "calm": (
        "Đọc tên cầu thủ bóng đá bằng giọng bình luận viên Việt Nam rõ ràng, bình thường, "
        "nhịp độ vừa phải như đang dẫn bóng ở khu vực giữa sân"
    ),
    "excited": (
        "Đọc tên cầu thủ bóng đá bằng giọng bình luận viên Việt Nam nhanh, dồn dập, tăng nhịp "
        "hào hứng như cầu thủ đang bứt tốc áp sát vòng cấm"
    ),
    "scream": (
        "Gào thét ăn mừng tên cầu thủ bằng giọng bình luận viên bóng đá Việt Nam bùng nổ, "
        "năng lượng cực đại, kéo cao cao độ như vừa tung cú sút hoặc ghi bàn"
    ),
}


def slugify(name: str) -> str:
    s = unicodedata.normalize("NFD", name.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


def parse_sample_rate(mime_type: str | None) -> int:
    if mime_type:
        m = re.search(r"rate=(\d+)", mime_type)
        if m:
            return int(m.group(1))
    return 24000


def save_trimmed_mp3(audio_bytes: bytes, mime_type: str | None, out_mp3: Path, bitrate: str = "64k") -> None:
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    # Gemini TTS thường trả audio/L16;codec=pcm;rate=24000 (raw PCM s16le mono)
    is_pcm = not mime_type or "L16" in mime_type or "pcm" in mime_type.lower()
    rate = parse_sample_rate(mime_type)

    trim_filter = (
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:detection=peak,"
        "areverse,"
        "silenceremove=start_periods=1:start_duration=0:start_threshold=-45dB:detection=peak,"
        "areverse,"
        "loudnorm=I=-16:TP=-1.5:LRA=11"
    )

    cmd = ["ffmpeg", "-y", "-loglevel", "error"]
    if is_pcm:
        cmd += ["-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0"]
    else:
        cmd += ["-i", "pipe:0"]
    cmd += ["-af", trim_filter, "-codec:a", "libmp3lame", "-b:a", bitrate, "-ac", "1", str(out_mp3)]

    subprocess.run(cmd, input=audio_bytes, check=True)


def synthesize_clip(
    client: genai.Client,
    *,
    model: str,
    voice_name: str,
    style_prompt: str,
    spoken_text: str,
    out_mp3: Path,
    bitrate: str = "64k",
    sleep_sec: float = 2.0,
    force: bool = False,
) -> bool:
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 800:
        return False

    prompt = f"{style_prompt}: {spoken_text}"
    last_err: Exception | None = None
    for attempt in range(1, 4):
        try:
            resp = client.models.generate_content(
                model=model,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_modalities=["AUDIO"],
                    speech_config=types.SpeechConfig(
                        voice_config=types.VoiceConfig(
                            prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=voice_name)
                        )
                    ),
                ),
            )
            part = resp.candidates[0].content.parts[0]
            inline = getattr(part, "inline_data", None)
            if not inline or not inline.data:
                raise RuntimeError("Gemini TTS không trả dữ liệu audio inline_data")
            save_trimmed_mp3(inline.data, getattr(inline, "mime_type", None), out_mp3, bitrate=bitrate)
            print(f"  [OK] {out_mp3.relative_to(OUT_ROOT)} ({out_mp3.stat().st_size} bytes)")
            time.sleep(sleep_sec)
            return True
        except Exception as err:
            last_err = err
            wait = attempt * 4.0
            if "429" in str(err) or "RESOURCE_EXHAUSTED" in str(err):
                wait = max(wait, 15.0 * attempt)
            print(f"  [RETRY {attempt}/3] {out_mp3.name}: {err} -> đợi {wait:.0f}s", file=sys.stderr)
            time.sleep(wait)

    raise RuntimeError(f"Thất bại sau 3 lần thử cho {out_mp3}: {last_err}")


def load_players(data: dict[str, Any], csv_path: Path | None, limit_players: int | None) -> list[dict[str, str]]:
    seen_ids: set[str] = set()
    players: list[dict[str, str]] = []

    for item in data.get("players", []):
        pid = str(item["id"]).strip()
        name = str(item["name"]).strip()
        if pid and name and pid not in seen_ids:
            seen_ids.add(pid)
            players.append({"id": pid, "name": name})

    if csv_path and csv_path.exists():
        with open(csv_path, encoding="utf-8-sig") as f:
            for row in csv.DictReader(f):
                name = (row.get("name") or "").strip()
                if not name:
                    continue
                pid = slugify(name)
                if pid not in seen_ids:
                    seen_ids.add(pid)
                    players.append({"id": pid, "name": name})

    if limit_players is not None and limit_players > 0:
        return players[:limit_players]
    return players


def main() -> None:
    parser = argparse.ArgumentParser(description="Tạo âm thanh BLV tiếng Việt bằng Gemini TTS + FFmpeg")
    parser.add_argument("--force", action="store_true", help="Ghi đè lại cả file .mp3 đã tồn tại")
    parser.add_argument("--sleep", type=float, default=2.0, help="Thời gian nghỉ giữa các request (mặc định 2.0s)")
    parser.add_argument("--limit-players", type=int, default=None, help="Giới hạn số cầu thủ tạo (ví dụ: 20 để test)")
    parser.add_argument("--csv", type=Path, default=None, help="File CSV cầu thủ bổ sung (ví dụ backend/data/eafc26_sample.csv)")
    parser.add_argument(
        "--categories",
        nargs="+",
        choices=["intro", "blv1", "blv2", "teams", "players"],
        default=["intro", "blv1", "blv2", "teams", "players"],
        help="Chỉ tạo các nhóm được chọn",
    )
    args = parser.parse_args()

    # Load .env ở root repo hoặc scripts/audio_gen/.env
    load_dotenv(REPO_ROOT / ".env")
    load_dotenv(SCRIPT_DIR / ".env")

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise SystemExit("Thiếu GEMINI_API_KEY trong file .env hoặc biến môi trường!")

    data = json.loads(DATA_JSON.read_text(encoding="utf-8"))
    cfg = data.get("config", {})
    model = cfg.get("model", "gemini-2.5-flash-preview-tts")
    blv1_voice = cfg.get("blv1_voice", "Puck")
    blv2_voice = cfg.get("blv2_voice", "Charon")
    bitrate = cfg.get("mp3_bitrate", "64k")

    # Dùng api_version='v1beta' để Gemini TTS nhận speechConfig chính xác cho mọi loại API key
    client = genai.Client(api_key=api_key, http_options=types.HttpOptions(api_version="v1beta"))

    created = 0
    skipped = 0

    def run_task(voice: str, prompt: str, text: str, out_mp3: Path) -> None:
        nonlocal created, skipped
        did = synthesize_clip(
            client,
            model=model,
            voice_name=voice,
            style_prompt=prompt,
            spoken_text=text,
            out_mp3=out_mp3,
            bitrate=bitrate,
            sleep_sec=args.sleep,
            force=args.force,
        )
        if did:
            created += 1
        else:
            skipped += 1

    if "intro" in args.categories:
        print("1/5 Generating intro clips (4 beats)...")
        for fname, item in data.get("intro", {}).items():
            spk = item.get("speaker", "blv1")
            voice = blv1_voice if spk == "blv1" else blv2_voice
            prompt = PROMPT_BLV1 if spk == "blv1" else PROMPT_BLV2
            run_task(voice, prompt, item["text"], OUT_ROOT / "intro" / fname)

    if "blv1" in args.categories:
        print("2/5 Generating BLV 1 clips...")
        for fname, text in data.get("blv1", {}).items():
            run_task(blv1_voice, PROMPT_BLV1, text, OUT_ROOT / "blv1" / fname)

    if "blv2" in args.categories:
        print("3/5 Generating BLV 2 clips...")
        for fname, text in data.get("blv2", {}).items():
            run_task(blv2_voice, PROMPT_BLV2, text, OUT_ROOT / "blv2" / fname)

    if "teams" in args.categories:
        print("4/5 Generating team names...")
        for team in data.get("teams", []):
            tid = team["id"]
            run_task(blv1_voice, PROMPT_BLV1, f"{team['name']}!", OUT_ROOT / "teams" / f"{tid}.mp3")

    if "players" in args.categories:
        players = load_players(data, args.csv, args.limit_players)
        print(f"5/5 Generating {len(players)} players x 3 intensities...")
        for p in players:
            pid = p["id"]
            name = p["name"]
            for intensity, style_prompt in PROMPT_PLAYER_INTENSITY.items():
                punct = "." if intensity == "calm" else "!"
                run_task(
                    blv1_voice,
                    style_prompt,
                    f"{name}{punct}",
                    OUT_ROOT / "players" / f"player_{pid}_{intensity}.mp3",
                )

    print(f"DONE! Created: {created}, Skipped (already exists): {skipped}, Output: {OUT_ROOT}")


if __name__ == "__main__":
    main()
