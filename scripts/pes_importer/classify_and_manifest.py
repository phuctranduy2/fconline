"""
Chép lời toàn bộ audio PES hợp lệ trong `converted_mp3/` bằng `faster-whisper` (model `small`, `language="vi"`),
lọc những câu bình luận hay nhất (loại bỏ quảng cáo/stream/tạp âm) vào đúng cấu trúc `output_audio/`:
  - output_audio/intro/intro_*.mp3
  - output_audio/blv1/goal_*.mp3
  - output_audio/blv1/shoot_*.mp3
  - output_audio/blv1/pass_*.mp3
  - output_audio/blv1/miss_*.mp3
  - output_audio/blv1/save_*.mp3
  - output_audio/blv1/tackle_*.mp3
  - output_audio/blv2/after_goal_*.mp3
  - output_audio/blv2/after_miss_*.mp3
  - output_audio/blv2/midfield_*.mp3
  - output_audio/players/player_<slug>_{calm,excited,scream}.mp3
  - output_audio/manifest.json (liệt kê động tất cả đường dẫn tương đối theo từng danh mục)

Chạy:
  scripts/pes_importer/.venv/bin/python scripts/pes_importer/classify_and_manifest.py
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import os
import re
import shutil
import struct
import time
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import av
from faster_whisper import WhisperModel

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
CONVERTED_ROOT = REPO_ROOT / "converted_mp3"
RAW_BLTV_ROOT = REPO_ROOT / "raw_pes_audio" / "BLTV" / "BLTV90P"
OUTPUT_ROOT = REPO_ROOT / "output_audio"
CACHE_PATH = SCRIPT_DIR / "transcripts_cache.json"
CSV_PATH = REPO_ROOT / "backend" / "data" / "eafc26_sample.csv"

# Từ khóa quảng cáo / tạp âm stream cần loại bỏ
AD_BLOCKLIST = [
    "90phut", "90p", "90foot", "90 phút", "binhluan", "bình luận.tv", "gapo",
    "xoilac", "xôi lạc", "cakhia", "vebo", "socolive", "thapcam", "rakhoi",
    "tiengruoi", "tiến dưỡi", "tiếng dưỡi", "chấm lính", "beat chấm", "đổi tên miền",
    "alo alo", "alo,", "điểm danh", "website", "facebook", "youtube", "telegram",
    "nhà cái", "cá cược", "tỉ số", "bảng kèo", "anh em ơi", "anh em nha",
    "hello anh em", "xin lỗi chào", "điểm cầu", "không giờ", "fan không xem",
    "comment", "subscribe", "kênh", "link", "zared", "hẹn gặp lại",
    "tạm biệt", "chào tất cả các em", "buổi thường thơ", "5 lít", "ăn cám",
    # Loại các câu sai ngữ cảnh trận đấu (hiệp 2, hiệp phụ, luân lưu, tỉ số cụ thể, thẻ đỏ, phạt góc, chê bai...)
    "hiệp 2", "hiệp hai", "hiệp phụ", "hai phụ", "hiệp phố", "luân lưu", "lần liều",
    "bán kết", "chung kết", "2 bàn", "hai bàn", "mỗi đội một bàn", "bị dẫn trước",
    "bị dân trước", "dẫn trước", "dân trức", "dân được một bàn", "tỷ số vẫn đang là",
    "thay đổi người", "đá phạt góc", "phật góc", "phạt góc", "phát gốc", "phần góc",
    "việt vị", "việt vệ", "thẻ đỏ", "thể đỏ", "không nên đưa vào", "chưa thể đưa ra",
    "chưa thấy đưa ra", "có mà chết", "không được rồi", "hơi nhẹ", "chưa đủ hay",
    "ông chơi", "cà cuốn", "ca cuốn", "hơi mạnh quá", "đá như cầu gà", "nhìn lại phá bóng",
    "bị bắt bài", "ăn cơm", "biển quảng cáo",
]

# Từ khóa phân loại (pattern, trọng số) — bao gồm biến thể nhận dạng giọng nói Whisper tiếng Việt
CATEGORY_RULES: dict[str, list[tuple[str, int]]] = {
    "intro": [
        (r"\bchào mừng\b", 6),
        (r"\bcuộc đối đầu\b", 6),
        (r"\bđội hình\b", 5),
        (r"\bkhai cuộc\b", 7),
        (r"\btiếng còi\b", 5),
        (r"\bhiệp\s*(một|mốt|1|hai|2)\b.*\bbắt đầu\b|\bchính thức.*bắt đầu\b", 7),
        (r"\bsân vận động\b|\bkhán đài\b", 4),
        (r"\bngười hâm mộ\b|\bngười hợp mộ\b", 4),
    ],
    "goal": [
        (r"\bvào rồi\b|\byooo\b|\bvaooo", 9),
        (r"\bbàn thắng\b|\bbàn đằng\b|\bbàn đắng\b|\bbàn tắm\b", 7),
        (r"\blưới\b.*\brung\b|\brung lưới\b", 8),
        (r"\bsiêu phẩm\b|\bđỉnh cao\b|\bđình cao\b", 8),
        (r"\bquá đẳng cấp\b|\bđẳng cấp\b", 6),
        (r"\bmở tỷ số\b|\bmở tỉ số\b|\bnâng tỷ số\b|\bnâng tỉ số\b", 8),
        (r"\bgỡ hòa\b|\bsan bằng\b", 7),
        (r"\bghi bàn\b|\blập công\b", 6),
        (r"\bcú đúp\b|\bhat[- ]?trick\b|\bquốc trích\b", 7),
        (r"\bkhông thể cản phá\b|\bbó tay\b", 6),
    ],
    "shoot": [
        (r"\bdứt điểm\b|\bgiữ điểm\b|\bgiết điểm\b|\brất điểm\b", 5),
        (r"\bcú sút\b|\bsút\b|\bsút xa\b|\bsút ngay\b|\bsuốt\b", 7),
        (r"\bra chân\b|\bcua ra chân\b", 8),
        (r"\bvô lê\b|\bvolley\b", 7),
        (r"\bđánh đầu\b", 7),
        (r"\bcứa lòng\b", 7),
        (r"\bcó vào không\b|\bmà vào thì\b|\bcú đá\b|\bcụ đá\b|\bcu đá\b|\bmấy cô đã\b", 7),
        (r"\bkhung thành\b", 4),
    ],
    "pass": [
        (r"\bđường chuyền\b|\bđường chuyển\b|\bđừng chuyên\b|\bchuyền bóng\b|\bchuyện bóng\b", 8),
        (r"\bchọc khe\b|\bchào cây\b|\bchào khai\b|\bcháu bão\b", 8),
        (r"\bmở bóng\b|\bchuyển cánh\b", 7),
        (r"\btạt bóng\b|\bcăng ngang\b|\bcăng ngàn\b|\bđưa bóng vào\b", 7),
        (r"\bphối hợp\b|\bbật tường\b", 7),
        (r"\bbấm bóng\b|\bkiến tạo\b", 7),
        (r"\btre[oò] bóng\b|\bnhả bóng\b", 6),
    ],
    "miss": [
        (r"\bđáng tiếc\b|\bđáng thiết\b|\bphùng vũi\b", 7),
        (r"\bchệch\b|\bra ngoài\b|\bxúc.*ra\b|\bđã vào biển quảng cáo\b", 8),
        (r"\bcột dọc\b|\bcuộc dọc\b|\bxà ngang\b", 8),
        (r"\bvọt xà\b|\bbay lên trời\b|\bbay ra ngoài\b", 8),
        (r"\bbỏ lỡ\b|\bkhông vào\b|\bchưa thể có bàn\b|\bchưa mang lại bàn\b|\btưởng.*bàn\b", 8),
        (r"\bthiếu chính xác\b|\bthiếu chuẩn sắc\b|\bkhông chính xác\b|\bthiếu cảm giác\b", 7),
        (r"\bgang tấc\b|\bkhông có bàn thắng\b|\bviệt vệ\b|\bviệt vị\b", 6),
    ],
    "save": [
        (r"\bcứu thua\b|\bcứu thừa\b|\bcứu thuộc\b", 10),
        (r"\bcản phá\b", 8),
        (r"\bngười bắt cũng\b|\bvẫn bắt được\b|\bôm gọn\b", 8),
        (r"\bthủ môn\b|\bngười gác đền\b|\btủ môn\b", 6),
        (r"\bphản xạ\b|\bbay người\b|\bđẩy bóng\b|\bđấm bóng\b", 7),
    ],
    "tackle": [
        (r"\bcắt bóng\b|\bcách bóng\b|\bđoạt bóng\b|\bcướp bão\b|\bcướp bóng\b", 9),
        (r"\bmất bóng rồi\b|\bmặt bóng rồi\b|\bđể mất bóng\b", 8),
        (r"\bphá bóng\b|\bgiải nguy\b", 7),
        (r"\btắc bóng\b|\bxoạc\b|\btranh chấp\b", 7),
        (r"\bphòng ngự\b|\bhậu vệ\b|\bngăn chặn\b", 5),
    ],
    "midfield": [
        (r"\bnhịp độ\b|\btốc độ\b", 6),
        (r"\bkiểm soát\b|\btâm kiểm soát\b|\bgiữ bóng\b", 6),
        (r"\btrung tuyến\b|\bgiữa sân\b", 7),
        (r"\bquyết liệt\b|\bcăng thẳng\b|\bthế trận\b|\bthế chân\b", 6),
    ],
}


def slugify(name: str) -> str:
    s = unicodedata.normalize("NFD", name.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-z0-9]+", "_", s).strip("_")


def md5_file(path: Path) -> str:
    return hashlib.md5(path.read_bytes()).hexdigest()


def probe_duration(path: Path) -> float | None:
    try:
        with av.open(str(path), mode="r", metadata_errors="ignore") as container:
            if container.duration:
                return float(container.duration) / 1_000_000.0
            for stream in container.streams:
                if stream.type == "audio" and stream.duration and stream.time_base:
                    return float(stream.duration * stream.time_base)
            # Decode 1 frame để xác nhận file MP3 hợp lệ
            for _ in container.decode(audio=0):
                return 1.0
    except Exception:
        return None
    return None


def parse_utf(buf: bytes, offset: int = 0) -> list[dict[str, Any]]:
    if buf[offset : offset + 4] != b"@UTF":
        return []
    table_size = struct.unpack(">I", buf[offset + 4 : offset + 8])[0]
    t = buf[offset + 8 : offset + 8 + table_size]
    _, rows_offset, strings_offset, data_offset, _, num_cols, row_len, num_rows = struct.unpack(
        ">HHIIIHHI", t[:24]
    )

    def read_str(off: int) -> str:
        s = strings_offset + off
        e = t.index(b"\x00", s)
        return t[s:e].decode("utf-8", "replace")

    def read_val(buf_slice: bytes, ctype: int) -> tuple[Any, int]:
        if ctype == 0:
            return buf_slice[0], 1
        if ctype == 1:
            return struct.unpack(">b", buf_slice[:1])[0], 1
        if ctype == 2:
            return struct.unpack(">H", buf_slice[:2])[0], 2
        if ctype == 3:
            return struct.unpack(">h", buf_slice[:2])[0], 2
        if ctype == 4:
            return struct.unpack(">I", buf_slice[:4])[0], 4
        if ctype == 5:
            return struct.unpack(">i", buf_slice[:4])[0], 4
        if ctype == 6:
            return struct.unpack(">Q", buf_slice[:8])[0], 8
        if ctype == 7:
            return struct.unpack(">q", buf_slice[:8])[0], 8
        if ctype == 8:
            return struct.unpack(">f", buf_slice[:4])[0], 4
        if ctype == 10:
            return read_str(struct.unpack(">I", buf_slice[:4])[0]), 4
        if ctype == 11:
            off, sz = struct.unpack(">II", buf_slice[:8])
            return t[data_offset + off : data_offset + off + sz], 8
        raise ValueError(f"Unsupported UTF ctype: {ctype}")

    pos = 24
    cols: list[tuple[str, int, int, Any]] = []
    for _ in range(num_cols):
        flag_type = t[pos]
        pos += 1
        name_off = struct.unpack(">I", t[pos : pos + 4])[0]
        pos += 4
        col_name = read_str(name_off)
        storage = flag_type >> 4
        ctype = flag_type & 0x0F
        const_val = None
        if storage == 3:
            const_val, sz = read_val(t[pos:], ctype)
            pos += sz
        elif storage == 1:
            const_val = 0
        cols.append((col_name, storage, ctype, const_val))

    rows: list[dict[str, Any]] = []
    for r in range(num_rows):
        rpos = rows_offset + r * row_len
        row: dict[str, Any] = {}
        for col_name, storage, ctype, const_val in cols:
            if storage in (1, 3):
                row[col_name] = const_val
            elif storage == 5:
                val, sz = read_val(t[rpos:], ctype)
                rpos += sz
                row[col_name] = val
        rows.append(row)
    return rows


def load_acb_cue_map(acb_path: Path) -> dict[int, list[str]]:
    """Trả về map: awb_mp3_index (1-based) -> danh sách CueName."""
    out: dict[int, list[str]] = {}
    if not acb_path.exists():
        return out
    rows = parse_utf(acb_path.read_bytes())
    if not rows:
        return out
    root = rows[0]
    cn = parse_utf(root["CueNameTable"])
    cues = parse_utf(root["CueTable"])
    synths = parse_utf(root["SynthTable"])
    wf = parse_utf(root["WaveformTable"])
    for row in cn:
        ci = row.get("CueIndex")
        if ci is None or ci >= len(cues):
            continue
        ref_idx = cues[ci].get("ReferenceIndex", ci)
        wf_idx = ref_idx
        if ref_idx < len(synths):
            ref_items = synths[ref_idx].get("ReferenceItems", b"")
            if isinstance(ref_items, (bytes, bytearray)) and len(ref_items) >= 4:
                wf_idx = struct.unpack(">HH", ref_items[:4])[1]
        if wf_idx >= len(wf):
            continue
        w = wf[wf_idx]
        awb_id = w.get("StreamAwbId", w.get("Id"))
        if awb_id is None:
            continue
        out.setdefault(int(awb_id) + 1, []).append(str(row["CueName"]))
    return out


def is_clean_vietnamese(text: str) -> bool:
    t = text.strip()
    if len(t) < 6:
        return False
    low = t.lower()
    if any(bad in low for bad in AD_BLOCKLIST):
        return False
    # Loại bỏ câu lặp chữ vô nghĩa kiểu "nhanh nhanh nhanh" hoặc toàn chữ hoa ngắn kiểu "ZARED"
    words = re.findall(r"[^\W\d_]+", low, flags=re.UNICODE)
    if len(words) < 2:
        return False
    most_common_freq = Counter(words).most_common(1)[0][1]
    if len(words) >= 5 and most_common_freq / len(words) > 0.45:
        return False
    # Phải có ít nhất một số ký tự chữ cái hợp lệ
    return True


def score_categories(text: str, cues: list[str], bank: str) -> dict[str, float]:
    low = text.lower()
    scores: dict[str, float] = {}
    for cat, patterns in CATEGORY_RULES.items():
        sc = 0.0
        for pat, w in patterns:
            if re.search(pat, low):
                sc += w
        if sc > 0:
            # Ưu tiên câu ngắn gọn, súc tích (2.5 - 30 từ)
            wc = len(low.split())
            if 3 <= wc <= 25:
                sc += 1.5
            elif wc > 45:
                sc -= 2.0
            scores[cat] = sc

    # Loại câu phủ định khỏi danh mục goal (ví dụ: "chưa thể có bàn thắng", "không có bàn thắng", "cứu thua")
    if "goal" in scores:
        if re.search(r"không có bàn|chưa thể có bàn|chưa mang lại bàn|tưởng.*bàn|việt vị|việt vệ|không vào|tỷ số vẫn đang là không|cứu thua|cứu thừa|cứu thuộc", low):
            scores.pop("goal", None)
    # Nếu là pha dứt điểm nhưng có "ra ngoài / thiếu" -> ưu tiên miss hơn shoot
    if "shoot" in scores and "miss" in scores:
        if re.search(r"ra ngoài|thiếu|bỏ lỡ|cột dọc|cuộc dọc|xà ngang", low):
            scores["shoot"] = max(0.0, scores["shoot"] - 4.0)

    # Gợi ý nhẹ từ cue prefix PES (EN_A1_01 = intro/open, EN_A1_32/33 = pass/attack, EN_A1_42 = goal/shot)
    cue_str = " ".join(cues)
    if bank == "20_MAIN":
        if "_01_" in cue_str and "intro" in scores:
            scores["intro"] += 2.0
        if ("_42_" in cue_str or "_50_" in cue_str) and "goal" in scores:
            scores["goal"] += 1.5
    return scores


def transcribe_main_banks(
    model: WhisperModel,
    cache: dict[str, dict[str, Any]],
    limit_transcribe: int | None = None,
) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    candidates: list[tuple[str, Path, str, float, list[str]]] = []

    for bank in ["20_MAIN", "30_MAIN"]:
        bank_dir = CONVERTED_ROOT / bank
        if not bank_dir.exists():
            continue
        acb_path = RAW_BLTV_ROOT / "eng" / "sound" / "acb" / f"{bank}.acb"
        cue_map = load_acb_cue_map(acb_path)

        mp3_list = sorted(bank_dir.glob("*.mp3"))
        md5_counts: Counter[str] = Counter()
        file_hashes: dict[Path, str] = {}
        for p in mp3_list:
            if p.stat().st_size < 2500:
                continue
            h = md5_file(p)
            md5_counts[h] += 1
            file_hashes[p] = h

        seen_hashes: set[str] = set()
        for p, h in file_hashes.items():
            # Loại bỏ clip placeholder lặp quá nhiều lần (> 12 lần) trong cùng 1 bank
            if md5_counts[h] > 12:
                continue
            if h in seen_hashes:
                continue
            seen_hashes.add(h)
            dur = probe_duration(p)
            if dur is None or dur < 0.45 or dur > 18.0:
                continue
            idx = int(p.stem) if p.stem.isdigit() else -1
            candidates.append((bank, p, h, dur, cue_map.get(idx, [])))

    print(f"[Main] Unique valid audio clips to process: {len(candidates)}")
    t0 = time.time()
    transcribed_new = 0

    for i, (bank, p, h, dur, cues) in enumerate(candidates, 1):
        cached = cache.get(h)
        if cached is not None:
            text = cached.get("text", "")
        else:
            if limit_transcribe is not None and transcribed_new >= limit_transcribe:
                continue
            try:
                segs, _ = model.transcribe(str(p), language="vi", beam_size=1, vad_filter=False)
                text = " ".join(seg.text.strip() for seg in segs).strip()
            except Exception:
                text = ""
            cache[h] = {"text": text, "sample": f"{bank}/{p.name}", "dur": round(dur, 2)}
            transcribed_new += 1
            if transcribed_new % 25 == 0:
                CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
                elapsed = time.time() - t0
                print(f"  Transcribed {transcribed_new} new ({i}/{len(candidates)}, {elapsed:.1f}s): {bank}/{p.name} -> {text[:60]}")

        records.append({
            "bank": bank,
            "path": p,
            "md5": h,
            "dur": dur,
            "cues": cues,
            "text": text,
        })

    if transcribed_new > 0:
        CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[Main] Done: {len(records)} unique clips ready ({transcribed_new} newly transcribed in {time.time() - t0:.1f}s).")
    return records


def select_and_export_main(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Lọc các câu hay nhất vào output_audio/{intro,blv1,blv2}/."""
    quotas = {
        "intro": 8,
        "goal": 20,
        "shoot": 16,
        "pass": 16,
        "miss": 16,
        "save": 10,
        "tackle": 10,
        "midfield": 10,
    }

    dur_limits = {
        "intro": (1.2, 6.5),
        "goal": (1.2, 5.2),
        "shoot": (0.6, 3.8),
        "pass": (0.6, 3.2),
        "miss": (1.0, 4.8),
        "save": (1.0, 3.2),
        "tackle": (0.6, 2.6),
        "midfield": (1.5, 5.5),
    }

    buckets: dict[str, list[tuple[float, dict[str, Any]]]] = {k: [] for k in quotas}
    for rec in records:
        text = rec["text"]
        if not is_clean_vietnamese(text):
            continue
        scores = score_categories(text, rec["cues"], rec["bank"])
        if not scores:
            continue
        best_cat, best_score = max(scores.items(), key=lambda x: x[1])
        lo, hi = dur_limits.get(best_cat, (0.6, 6.0))
        if rec["dur"] < lo or rec["dur"] > hi:
            continue
        buckets[best_cat].append((best_score, rec))

    used_md5: set[str] = set()
    used_texts: set[str] = set()
    exported_paths: dict[str, list[str]] = {
        "intro": [],
        "goal": [],
        "shoot": [],
        "pass": [],
        "miss": [],
        "save": [],
        "tackle": [],
        "after_goal": [],
        "after_miss": [],
        "midfield": [],
    }
    transcripts: dict[str, str] = {}

    def norm_text(t: str) -> str:
        return re.sub(r"[^\w]+", "", t.lower(), flags=re.UNICODE)

    def can_use(rec: dict[str, Any]) -> bool:
        if rec["md5"] in used_md5:
            return False
        nt = norm_text(rec["text"])
        if nt in used_texts:
            return False
        return True

    def mark_used(rec: dict[str, Any]) -> None:
        used_md5.add(rec["md5"])
        used_texts.add(norm_text(rec["text"]))

    def copy_clip(rec: dict[str, Any], rel_path: str) -> None:
        dst = OUTPUT_ROOT / rel_path
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(rec["path"], dst)
        transcripts[rel_path] = rec["text"]

    # 1. intro/
    intro_candidates = sorted(buckets["intro"], key=lambda x: (-x[0], x[1]["dur"]))
    idx = 1
    for sc, rec in intro_candidates:
        if not can_use(rec):
            continue
        mark_used(rec)
        rel = f"intro/intro_{idx}.mp3"
        copy_clip(rec, rel)
        exported_paths["intro"].append(rel)
        idx += 1
        if idx > quotas["intro"]:
            break

    # 2. blv1/{goal,shoot,pass,miss,save,tackle}_*.mp3
    for cat in ["goal", "shoot", "pass", "miss", "save", "tackle"]:
        cands = sorted(buckets[cat], key=lambda x: (-x[0], abs(x[1]["dur"] - 2.5)))
        n = 1
        for sc, rec in cands:
            if not can_use(rec):
                continue
            mark_used(rec)
            rel = f"blv1/{cat}_{n}.mp3"
            copy_clip(rec, rel)
            exported_paths[cat].append(rel)
            n += 1
            if n > quotas[cat]:
                break

    # 3. blv2/{midfield,after_goal,after_miss}_*.mp3 (ưu tiên 30_MAIN hoặc câu phân tích)
    mid_cands = sorted(
        buckets["midfield"],
        key=lambda x: (0 if x[1]["bank"] == "30_MAIN" else 1, -x[0]),
    )
    n = 1
    for sc, rec in mid_cands:
        if not can_use(rec):
            continue
        mark_used(rec)
        rel = f"blv2/midfield_{n}.mp3"
        copy_clip(rec, rel)
        exported_paths["midfield"].append(rel)
        n += 1
        if n > quotas["midfield"]:
            break

    # Lấy thêm các câu phân tích từ 30_MAIN hoặc phần dư goal/miss làm after_goal & after_miss
    for cat_src, cat_dst, prefix in [("goal", "after_goal", "after_goal"), ("miss", "after_miss", "after_miss")]:
        extra = [x for x in buckets[cat_src] if can_use(x[1]) and x[1]["dur"] >= 2.0]
        extra.sort(key=lambda x: (0 if x[1]["bank"] == "30_MAIN" else 1, -x[0]))
        k = 1
        for sc, rec in extra:
            if not can_use(rec):
                continue
            mark_used(rec)
            rel = f"blv2/{prefix}_{k}.mp3"
            copy_clip(rec, rel)
            exported_paths[cat_dst].append(rel)
            k += 1
            if k > 6:
                break

    return {"categories": exported_paths, "transcripts": transcripts}


def extract_players(max_extra_players: int = 120) -> dict[str, dict[str, str]]:
    """Map tên cầu thủ từ EditPlayerName_ENG.bin + ACB -> output_audio/players/."""
    players_out_dir = OUTPUT_ROOT / "players"
    players_out_dir.mkdir(parents=True, exist_ok=True)

    edit_bin = RAW_BLTV_ROOT / "common" / "sound" / "menu" / "edit" / "EditPlayerName_ENG.bin"
    name_to_rids: dict[str, list[str]] = {}
    rid_to_name: dict[str, str] = {}
    if edit_bin.exists():
        pairs = re.findall(rb"(EN_A1_P0_R\d+)\x00+([^\x00]{2,40})\x00", edit_bin.read_bytes())
        for tag, pname_b in pairs:
            rid = tag.decode().split("_")[-1]
            pname = pname_b.decode("utf-8", "ignore").strip()
            # Bỏ các bản ALT nếu tên chính đã có, nhưng vẫn giữ trong mapping lookup
            clean_key = re.sub(r"\s+ALT[A-Z0-9]*$", "", pname.upper()).strip()
            name_to_rids.setdefault(clean_key, []).append(rid)
            rid_to_name[rid] = clean_key

    md5_names: dict[str, set[str]] = {}
    rid_clips: dict[str, list[tuple[str, Path, str, int, str]]] = {}

    for bank in ["10_PLAYER", "60_ADD"]:
        acb_path = RAW_BLTV_ROOT / "eng" / "sound" / "acb" / f"{bank}.acb"
        cue_map = load_acb_cue_map(acb_path)
        bank_dir = CONVERTED_ROOT / bank
        if not bank_dir.exists():
            continue
        for mp3_idx, cnames in cue_map.items():
            p = bank_dir / f"{mp3_idx:05d}.mp3"
            if not p.exists():
                continue
            sz = p.stat().st_size
            if sz < 2500 or sz > 28000:
                continue
            for cname in cnames:
                m = re.search(r"(R\d+)", cname)
                if not m:
                    continue
                rid = m.group(1)
                pname = rid_to_name.get(rid, rid)
                h = md5_file(p)
                md5_names.setdefault(h, set()).add(pname)
                rid_clips.setdefault(rid, []).append((bank, p, cname, sz, h))

    def classify_intensity(cname: str) -> str:
        if any(tag in cname for tag in ["_P3_", "_PST_", "_PSG_", "_PCR_"]):
            return "scream"
        if any(tag in cname for tag in ["_P1_", "_P2_", "_PPA_", "_PPB_", "_PPC_", "_PP1_", "_PP2_"]):
            return "excited"
        return "calm"

    def pick_player_clips(names_to_try: list[str]) -> dict[str, Path]:
        chosen: dict[str, Path] = {}
        cands: list[tuple[str, Path, str, int]] = []
        for candidate_name in names_to_try:
            for rid in name_to_rids.get(candidate_name.upper(), []):
                for bank, p, cname, sz, h in rid_clips.get(rid, []):
                    # Loại placeholder hash dùng chung cho > 4 cầu thủ khác nhau
                    if len(md5_names.get(h, set())) > 4:
                        continue
                    cands.append((classify_intensity(cname), p, cname, sz))
        for inten in ["calm", "excited", "scream"]:
            matches = [c for c in cands if c[0] == inten]
            if matches:
                # Ưu tiên clip P0 / P3 ngắn gọn chuẩn
                matches.sort(key=lambda x: (0 if ("_P0_" in x[2] or "_P3_" in x[2]) else 1, x[3]))
                chosen[inten] = matches[0][1]
        if not chosen and cands:
            chosen["calm"] = cands[0][1]
        return chosen

    players_manifest: dict[str, dict[str, str]] = {}

    # 1. Ưu tiên 36 cầu thủ chính trong backend/data/eafc26_sample.csv
    csv_slugs: set[str] = set()
    if CSV_PATH.exists():
        with CSV_PATH.open("r", encoding="utf-8") as f:
            for row in csv.DictReader(f):
                raw_name = row["name"].strip()
                slug = slugify(raw_name)
                csv_slugs.add(slug)
                parts = raw_name.split()
                tries = [raw_name, parts[-1]]
                if len(parts) > 2:
                    tries.append(" ".join(parts[1:]))
                clips = pick_player_clips(tries)

                entry: dict[str, str] = {}
                for inten in ["calm", "excited", "scream"]:
                    src = clips.get(inten) or clips.get("excited") or clips.get("calm") or clips.get("scream")
                    if src is not None:
                        rel = f"players/{slug}_{inten}.mp3"
                        shutil.copy2(src, OUTPUT_ROOT / rel)
                        entry[inten] = rel
                if entry:
                    players_manifest[slug] = entry

    # 2. Bổ sung thêm các cầu thủ nổi bật từ PES mod có voice sạch
    added_extra = 0
    for pname in sorted(name_to_rids.keys()):
        if added_extra >= max_extra_players:
            break
        if len(pname) < 4 or " " not in pname:
            continue
        slug = slugify(pname)
        if not slug or slug in players_manifest or slug in csv_slugs:
            continue
        clips = pick_player_clips([pname])
        if not clips:
            continue
        entry = {}
        for inten, src in clips.items():
            rel = f"players/{slug}_{inten}.mp3"
            shutil.copy2(src, OUTPUT_ROOT / rel)
            entry[inten] = rel
        if entry:
            players_manifest[slug] = entry
            added_extra += 1

    print(f"[Players] Exported {len(players_manifest)} players ({len(csv_slugs)} CSV targets, +{added_extra} PES extras).")
    return players_manifest


def main() -> None:
    parser = argparse.ArgumentParser(description="Chép lời PES bằng faster-whisper, lọc câu hay & tạo output_audio/manifest.json")
    parser.add_argument("--model", default="small", help="Whisper model (mặc định: small)")
    parser.add_argument("--device", default="cpu", help="cpu hoặc auto")
    parser.add_argument("--compute-type", default="int8", help="int8 / float16")
    parser.add_argument("--max-transcribe", type=int, default=None, help="Giới hạn số clip mới cần chép lời (debug)")
    parser.add_argument("--max-extra-players", type=int, default=80, help="Số cầu thủ PES bổ sung ngoài CSV")
    parser.add_argument("--clean", action="store_true", help="Xóa output_audio cũ trước khi xuất")
    args = parser.parse_args()

    if args.clean and OUTPUT_ROOT.exists():
        shutil.rmtree(OUTPUT_ROOT)
    OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)

    cache: dict[str, dict[str, Any]] = {}
    if CACHE_PATH.exists():
        try:
            cache = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        except Exception:
            cache = {}

    print(f"Loading faster-whisper '{args.model}' (language='vi', device={args.device}, compute_type={args.compute_type})...")
    model = WhisperModel(args.model, device=args.device, compute_type=args.compute_type, cpu_threads=min(8, os.cpu_count() or 4))

    records = transcribe_main_banks(model, cache, limit_transcribe=args.max_transcribe)
    main_res = select_and_export_main(records)
    players_manifest = extract_players(max_extra_players=args.max_extra_players)

    manifest = {
        "version": 1,
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "basePath": "audio",
        "categories": main_res["categories"],
        "players": players_manifest,
        "transcripts": main_res["transcripts"],
    }

    manifest_path = OUTPUT_ROOT / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    total_mp3 = sum(1 for _ in OUTPUT_ROOT.rglob("*.mp3"))
    print("\n=== SUMMARY ===")
    for cat, paths in manifest["categories"].items():
        print(f"  {cat:12s}: {len(paths)} files")
    print(f"  players     : {len(players_manifest)} players")
    print(f"  total_mp3   : {total_mp3}")
    print(f"  manifest    : {manifest_path}")


if __name__ == "__main__":
    main()
