"""
Tự động tạo toàn bộ file giọng nói .mp3 bằng VieNeu-TTS (BLV 1 + BLV 2 clone từ giọng mẫu + Tên 36 cầu thủ từ CSV)
và đưa vào cấu trúc thư mục R2: backend/r2-audio-build/audio/{blv1,blv2,players,sfx}/

Chạy:
  backend/.venv-tts/bin/python backend/scripts/generate_vieneu_audio.py --force
  backend/.venv-tts/bin/python backend/scripts/generate_vieneu_audio.py --force --put-local
"""
import csv
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path
from vieneu import Vieneu

ROOT = Path(__file__).resolve().parents[1]
CSV_PATH = ROOT / "data" / "eafc26_sample.csv"
OUT_ROOT = ROOT / "r2-audio-build" / "audio"
LOCAL_SFX_SRC = ROOT.parent / "frontend" / "public" / "assets" / "audio"
VOICE_REFS_DIR = ROOT / "voice_refs"

BLV1_NORMAL_CLIPS = {
    "pass_1.mp3": "Đường mở bóng rất thoáng hướng tới",
    "pass_2.mp3": "Pha chọc khe quá tinh tế dành cho",
    "pass_3.mp3": "Chuyển cánh rất nhanh tới vị trí của",
    "pass_4.mp3": "Nhịp phối hợp gọn gàng đưa bóng cho",
    "pass_5.mp3": "Đường chuyền vượt tuyến tìm đến chân",
    "save_1.mp3": "Đã bay người cứu thua xuất thần! Phản xạ quá tuyệt vời!",
    "save_2.mp3": "Cứu thua ngoạn mục ngay trước vạch vôi!",
    "save_3.mp3": "Một pha cản phá đẳng cấp thế giới, từ chối bàn thắng mười mươi!",
    "tackle_1.mp3": "Cắt bóng quá hay, lấy lại quyền kiểm soát ngay lập tức!",
    "tackle_2.mp3": "Pha đoạt bóng đầy quyết đoán và chính xác!",
    "pa_goal_for.mp3": "Bàn thắng cho đội chủ nhà! Người lập công mang tên",
}

BLV1_HYPE_CLIPS = {
    "shoot_1.mp3": "Tung cú dứt điểm ngay! Quá quyết đoán!",
    "shoot_2.mp3": "Ra chân cực nhanh!",
    "shoot_3.mp3": "Cú sút đầy uy lực hướng thẳng về khung thành!",
    "shoot_4.mp3": "Bắt vô lê rất táo bạo!",
    "goal_1.mp3": "Vào rồi! Không thể tin nổi, một siêu phẩm quá đẳng cấp!",
    "goal_2.mp3": "Vào rồi! Lưới đã rung lên, một cú sút không thể cản phá!",
    "goal_3.mp3": "Tuyệt vời! Bàn thắng quá xứng đáng cho pha xử lý vừa rồi!",
    "goal_4.mp3": "Vào rồi! Quá lạnh lùng và chính xác trong vòng cấm!",
    "goal_5.mp3": "Một khoảnh khắc bùng nổ! Thủ môn chỉ biết đứng nhìn!",
    "brace.mp3": "Vào rồi! Cú đúp hoàn hảo! Anh ấy đang chơi như lên đồng!",
    "hattrick.mp3": "Không thể tin nổi! Một cú hat trick quá đẳng cấp, khán đài như nổ tung!",
    "late_winner.mp3": "Bàn thắng vàng ở những phút cuối cùng! Một kịch bản không tưởng!",
    "equalizer.mp3": "Vào rồi! Bàn gỡ hòa quý giá đưa trận đấu trở lại vạch xuất phát!",
}

BLV2_CLIPS = {
    "after_goal_1.mp3": "Một khoảnh khắc xuất thần, hàng phòng ngự gần như bị đánh bại hoàn toàn trong tình huống vừa rồi.",
    "after_goal_2.mp3": "Chỉ một thoáng mất tập trung nơi hàng thủ và cái giá phải trả ngay lập tức.",
    "after_goal_3.mp3": "Khả năng chọn vị trí và dứt điểm gọn gàng đã tạo nên sự khác biệt lớn.",
    "after_miss_1.mp3": "Quá đáng tiếc! Chỉ thiếu một chút chính xác nữa thôi là đã có bàn thắng rồi.",
    "after_miss_2.mp3": "Cơ hội rất rõ ràng, nhưng cú chạm cuối cùng lại đi chệch khung thành trong gang tấc.",
    "after_miss_3.mp3": "Khoảng trống đã mở ra rất thoáng, tiếc là lực sút hơi thiếu kiểm soát.",
    "late_trailing.mp3": "Thời gian không còn nhiều nữa, họ buộc phải dâng cao đội hình tìm kiếm bàn gỡ.",
    "midfield_1.mp3": "Nhịp độ trận đấu đang được đẩy lên rất cao, cả hai đội đều cho thấy bản sắc riêng ở khu trung tuyến.",
    "midfield_2.mp3": "Cuộc chiến ở khu vực giữa sân đang diễn ra cực kỳ quyết liệt và giàu tốc độ.",
    "gk_hero.mp3": "Thủ môn ngày hôm nay đang hóa thần thực sự, liên tiếp những pha cứu thua giữ lại hy vọng cho cả đội bóng.",
}


def slugify(name: str) -> str:
    s = unicodedata.normalize("NFD", name.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


def synth_mp3(
    tts: Vieneu,
    voice_name_or_obj,
    text: str,
    out_mp3: Path,
    tempo: float = 1.0,
    temperature: float = 0.75,
    force: bool = False,
) -> None:
    if not force and out_mp3.exists() and out_mp3.stat().st_size > 1000:
        return
    out_mp3.parent.mkdir(parents=True, exist_ok=True)
    audio = tts.infer(
        text=text,
        voice=voice_name_or_obj,
        temperature=temperature,
        top_p=0.95,
        apply_watermark=False,
    )
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = tmp.name
    try:
        tts.save(audio, wav_path)
        filters = [
            "silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB:detection=peak",
            "areverse",
            "silenceremove=start_periods=1:start_duration=0:start_threshold=-42dB:detection=peak",
            "areverse",
            "loudnorm=I=-16:TP=-1.5:LRA=11",
        ]
        if abs(tempo - 1.0) > 0.01:
            filters.insert(0, f"atempo={tempo}")
        cmd = [
            "ffmpeg",
            "-y",
            "-loglevel",
            "error",
            "-i",
            wav_path,
            "-af",
            ",".join(filters),
            "-codec:a",
            "libmp3lame",
            "-b:a",
            "128k",
            str(out_mp3),
        ]
        subprocess.run(cmd, check=True)
    finally:
        if os.path.exists(wav_path):
            os.remove(wav_path)


def put_r2_local(r2_key: str, file_path: Path) -> None:
    subprocess.run(
        ["npx", "wrangler", "r2", "object", "put", f"fc-ron-media/{r2_key}", "--local", f"--file={file_path}"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        check=True,
    )


def register_commentator_voices(tts: Vieneu) -> tuple[str | dict, str | dict, str | dict]:
    blv1_ref = VOICE_REFS_DIR / "blv1_ref_clean.wav"
    if not blv1_ref.exists():
        blv1_ref = VOICE_REFS_DIR / "blv1_ref.wav"
    blv1_scream_ref = VOICE_REFS_DIR / "blv1_scream_ref.wav"
    blv2_ref = VOICE_REFS_DIR / "blv2_ref.wav"

    if blv1_ref.exists():
        print(f"Cloning BLV 1 from {blv1_ref.name}...")
        v1: str | dict = tts.add_voice("BLV1_Clone", str(blv1_ref), denoise=False, use_ref_codes=True)
    else:
        print("BLV 1 ref missing, falling back to preset Hải Đăng")
        v1 = tts.get_preset_voice("Hải Đăng")

    if blv1_scream_ref.exists():
        print(f"Cloning BLV 1 Hype/Scream from {blv1_scream_ref.name}...")
        v1_scream: str | dict = tts.add_voice("BLV1_Scream", str(blv1_scream_ref), denoise=False, use_ref_codes=True)
    else:
        v1_scream = v1

    if blv2_ref.exists():
        print(f"Cloning BLV 2 from {blv2_ref.name}...")
        v2: str | dict = tts.add_voice("BLV2_Clone", str(blv2_ref), denoise=False, use_ref_codes=True)
    else:
        print("BLV 2 ref missing, falling back to preset Thái Sơn")
        v2 = tts.get_preset_voice("Thái Sơn")

    return v1, v1_scream, v2


def main() -> None:
    put_local = "--put-local" in sys.argv
    force = "--force" in sys.argv
    tts = Vieneu()
    v1, v1_scream, v2 = register_commentator_voices(tts)

    generated: list[tuple[str, Path]] = []

    print("1/4 Synthesizing BLV 1 (Shuffle Bag + Context + Hype voices)...")
    for fname, text in BLV1_NORMAL_CLIPS.items():
        p = OUT_ROOT / "blv1" / fname
        synth_mp3(tts, v1, text, p, tempo=1.0, temperature=0.75, force=force)
        generated.append((f"audio/blv1/{fname}", p))
    for fname, text in BLV1_HYPE_CLIPS.items():
        p = OUT_ROOT / "blv1" / fname
        synth_mp3(tts, v1, text, p, tempo=1.0, temperature=0.76, force=force)
        generated.append((f"audio/blv1/{fname}", p))

    print("2/4 Synthesizing BLV 2 (Shuffle Bag analyst + GK hero)...")
    for fname, text in BLV2_CLIPS.items():
        p = OUT_ROOT / "blv2" / fname
        synth_mp3(tts, v2, text, p, tempo=1.0, temperature=0.78, force=force)
        generated.append((f"audio/blv2/{fname}", p))

    print("3/4 Synthesizing 36 players x 3 intensities (calm, excited, scream)...")
    with open(CSV_PATH, encoding="utf-8-sig") as f:
        for row in csv.DictReader(f):
            name = (row.get("name") or "").strip()
            if not name:
                continue
            slug = slugify(name)
            p_calm = OUT_ROOT / "players" / f"{slug}_calm.mp3"
            p_excited = OUT_ROOT / "players" / f"{slug}_excited.mp3"
            p_scream = OUT_ROOT / "players" / f"{slug}_scream.mp3"
            p_default = OUT_ROOT / "players" / f"{slug}.mp3"

            synth_mp3(tts, v1, f"{name}.", p_calm, tempo=1.0, temperature=0.65, force=force)
            synth_mp3(tts, v1, f"{name}!", p_excited, tempo=1.0, temperature=0.78, force=force)
            synth_mp3(tts, v1_scream, f"{name}!", p_scream, tempo=1.0, temperature=0.84, force=force)
            shutil.copy2(p_excited, p_default)

            generated.append((f"audio/players/{slug}_calm.mp3", p_calm))
            generated.append((f"audio/players/{slug}_excited.mp3", p_excited))
            generated.append((f"audio/players/{slug}_scream.mp3", p_scream))
            generated.append((f"audio/players/{slug}.mp3", p_default))

    print("4/4 Copying 9 shared SFX layers...")
    sfx_names = [
        "crowd_ambient.mp3",
        "crowd_buildup.mp3",
        "crowd_goal.mp3",
        "crowd_miss.mp3",
        "crowd_boo.mp3",
        "crowd_roar_short.mp3",
        "whistle_start.mp3",
        "whistle_foul.mp3",
        "whistle_end.mp3",
    ]
    for sfx in sfx_names:
        src = LOCAL_SFX_SRC / sfx
        dst = OUT_ROOT / "sfx" / sfx
        if src.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
            generated.append((f"audio/sfx/{sfx}", dst))

    print(f"Total audio files ready: {len(generated)} in {OUT_ROOT}")

    if put_local:
        print("Uploading to local Wrangler R2 bucket (fc-ron-media)...")
        for idx, (key, fpath) in enumerate(generated, 1):
            put_r2_local(key, fpath)
            if idx % 10 == 0 or idx == len(generated):
                print(f"  Uploaded {idx}/{len(generated)} -> /r2/{key}")
        print("ALL_R2_LOCAL_UPLOADED")

if __name__ == "__main__":
    main()
