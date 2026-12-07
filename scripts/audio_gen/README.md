# FC Ron Audio Generator (Gemini TTS + FFmpeg + Cloudflare R2)

Bộ công cụ tạo toàn bộ giọng bình luận viên tiếng Việt (BLV 1 hào hứng, BLV 2 phân tích, Intro 4 nhịp, tên đội bóng & 3 sắc thái tên cầu thủ `calm` / `excited` / `scream`) bằng **Gemini 2.5 Flash Preview TTS**, cắt sạch khoảng lặng đầu/đuôi để ghép gối đầu `-0.07s` trong Web Audio API, và đẩy lên **Cloudflare R2**.

## 1. Cài đặt trên macOS

```bash
# Cài ffmpeg để cắt khoảng lặng & nén MP3
brew install ffmpeg

# Tạo virtualenv & cài thư viện Python
python3 -m venv scripts/audio_gen/.venv
source scripts/audio_gen/.venv/bin/activate
pip install -r scripts/audio_gen/requirements.txt
```

## 2. Cấu hình `.env`

Tạo file `.env` ở thư mục gốc repo (đã được `.gitignore` loại trừ):

```env
GEMINI_API_KEY=your_api_key_here
```

## 3. Tạo toàn bộ file MP3

```bash
python scripts/audio_gen/generate_commentary.py
```

Tùy chọn hữu ích:
- `--limit-players 20`: chỉ chạy test 20 cầu thủ mẫu đầu tiên.
- `--csv backend/data/eafc26_sample.csv`: tự đọc thêm danh sách cầu thủ từ CSV (giữ nguyên chuẩn 3 sắc thái `calm` / `excited` / `scream`).
- `--force`: ghi đè lại cả những file `.mp3` đã tồn tại.
- `--sleep 2.0`: thời gian nghỉ giữa mỗi request (mặc định `2.0s` để tránh Rate Limit gói Gemini Free).

## 4. Upload lên Cloudflare R2

Đẩy lên R2 cục bộ (`wrangler dev --local`) với header `Cache-Control: public, max-age=31536000`:

```bash
python scripts/audio_gen/upload_r2.py --local
```

Đẩy lên R2 production (Cloudflare):

```bash
python scripts/audio_gen/upload_r2.py --remote
```
