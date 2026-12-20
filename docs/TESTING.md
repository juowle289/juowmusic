# Kiểm thử, hiệu năng, an toàn — checklist

> Nguyên tắc: mỗi mục tiêu ("mượt", "ping thấp", "chịu tải") phải có **một con số đo được**, **một công cụ đo** và **một ngưỡng**.

## 1. Ngưỡng mục tiêu (gợi ý)

| Chỉ số | Ngưỡng | Công cụ |
| --- | --- | --- |
| LCP (nội dung chính hiện ra) | < 2,5 s trên 4G | Lighthouse, PageSpeed Insights |
| INP (độ trễ phản hồi thao tác) | < 200 ms | Lighthouse / DevTools Performance |
| CLS (giật bố cục) | < 0,1 | Lighthouse |
| API (`/api/*`) p95 từ Việt Nam | < 300 ms | k6, `curl -w` |
| Sai lệch nghe chung (guest vs host) p95 | < 100 ms | Panel *Sync diagnostics* + CSV |
| Tỷ lệ lỗi HTTP | < 1 % | k6, Vercel logs |
| Số lần nhảy đoạn (seek) / 10 phút nghe chung | ≈ 0 | Panel *Sync diagnostics* |

## 2. Thử độ mượt (frontend)
1. `npm run build && npm run preview`, mở Chrome → DevTools → **Lighthouse** (Mobile, Slow 4G, CPU 4× slowdown). Chạy 3 lần lấy trung vị.
2. **Performance tab**: ghi khi cuộn trang chủ / mở `/artist` / chuyển bài; tìm "Long task" > 50 ms.
3. **React Profiler**: xem component nào render lại nhiều (player cập nhật `currentTime` ~4 lần/giây — đảm bảo chỉ thanh tiến trình render lại).
4. **Kích thước bundle**: bundle chính hiện ~1,4 MB (chủ yếu Firebase, react-dom, @base-ui). Thử `rollup-plugin-visualizer`; hướng giảm: lazy-load Firestore/Admin, bỏ thành phần không dùng.
5. Thử trên **điện thoại thật** (Android tầm trung): đây mới là nơi "giật" xuất hiện. Thử cả chế độ tiết kiệm pin.
6. Bật **Vercel Speed Insights / Analytics** để có số liệu người dùng thật (Core Web Vitals theo thời gian).

## 3. Ping / độ trễ
- Vercel Functions mặc định chạy ở **Washington D.C.** (~250 ms từ Việt Nam). Repo đã đặt `"regions": ["sin1"]` (Singapore) trong `vercel.json`.
- **Firestore location** phải gần người dùng (vd. `asia-southeast1`). Kiểm tra: Firebase Console → Firestore → Settings. Không đổi được sau khi tạo.
- Đo nhanh: `curl -s -o /dev/null -w "dns %{time_namelookup}s  connect %{time_connect}s  ttfb %{time_starttransfer}s  total %{time_total}s\n" https://<domain>/api/time`
- Trong phòng nghe chung, panel *Sync diagnostics* hiển thị RTT tốt nhất và jitter của máy bạn.
- Audio: tệp nhạc phục vụ qua CDN của Vercel Blob (hỗ trợ Range). Nếu bị đứng hình khi tua, kiểm tra tệp có `Accept-Ranges: bytes` và nén bitrate hợp lý (128–192 kbps).

## 4. Thử nghe chung (đa người dùng)
1. Hai thiết bị thật + panel diagnostics → xuất CSV, tính mean / p95 / số seek (xem `docs/LISTENING_PARTY.md` §4).
2. Nhiều guest: mở N tab/thiết bị; hoặc Playwright điều khiển N trình duyệt headless cùng vào một phòng và ghi CSV.
3. Kịch bản lỗi: tắt Wi-Fi 10 s rồi bật lại; chuyển tab nền 1 phút; host tua; host đổi bài; host rời phòng.
4. Dùng **Firebase Emulator Suite** (`firebase emulators:start`) để chạy rules/tải mà không tốn tiền và không đụng dữ liệu thật; viết test rules bằng `@firebase/rules-unit-testing`.

## 5. Thử tải HTTP
```
# cài k6 (https://k6.io), rồi:
k6 run loadtest/k6-smoke.js -e BASE_URL=https://<preview-deployment>.vercel.app
```
- Chỉ thử trên **Preview deployment của chính bạn**, bắt đầu nhỏ (10 người dùng ảo), và đọc chính sách sử dụng hợp lý/kiểm thử tải của Vercel & Firebase trước khi tăng. Đừng thử tải lên site của người khác.
- Quan sát: p95/p99 thời gian phản hồi, tỷ lệ lỗi, 429 (bị giới hạn), chi phí.

## 6. "Chống DDoS" — nói đúng
Mã ứng dụng **không** tự chống được DDoS thể tích lớn. Chống DDoS là việc của các lớp hạ tầng, bạn cấu hình đúng:
- **Hạ tầng**: Vercel đã có giảm thiểu DDoS L3/L4 tự động. Bật **Vercel Firewall / WAF**: rule giới hạn tốc độ cho `/api/*`, chặn quốc gia/ASN lạ nếu cần, và **Attack Challenge Mode** khi đang bị tấn công. Có thể đặt Cloudflare phía trước (proxy + rate limiting + bot fight).
- **Rủi ro thực tế là "denial of wallet"**: kẻ tấn công không cần làm sập site, chỉ cần làm bạn tốn tiền (đọc/ghi Firestore, băng thông Blob, hàm serverless). Phòng thủ:
  - Đặt **Budget alert + giới hạn chi phí** trên Google Cloud (Firebase) và Vercel (Spend Management).
  - Bật **Firebase App Check** (reCAPTCHA v3/Enterprise) để chỉ ứng dụng thật gọi được Firestore/Auth; **hạn chế API key** theo HTTP referrer và theo API.
  - Mọi truy vấn có `limit()`; không có listener không giới hạn; dùng chỉ mục gọn (đã có `meta/publicIndex`).
  - Điểm ghi công khai cần chặn spam: phòng nghe của khách ẩn danh (`parties`) và tin nhắn — cân nhắc buộc đăng nhập ẩn danh + App Check + giới hạn tần suất.
  - Endpoint không cần đăng nhập (`/api/time`, `/sitemap.xml`) nhẹ và có cache; đặt rate-limit ở WAF.
  - Endpoint admin đã kiểm tra token + danh sách admin; giữ nguyên.
- Cách **kiểm chứng**: dựng rule WAF rồi chạy k6 vượt ngưỡng trên Preview → xác nhận nhận 429/challenge thay vì lỗi 5xx; xem biểu đồ chi phí.

## 5. Trước khi commit / đẩy lên GitHub

**Không bao giờ commit**
- File môi trường thật: `.env`, `.env.local`, `.env.production` (chỉ commit `.env.example`).
- `FIREBASE_SERVICE_ACCOUNT_KEY` (JSON), `BLOB_READ_WRITE_TOKEN`, token Vercel/GitHub, khoá `.pem`.
- Thư mục `.vercel/`, `node_modules/`, `dist/`, và **file zip dự án** (hay chứa `.env.local`). Khi gửi code cho người khác (hoặc cho AI), loại `.env*` và `.vercel`.
- Dữ liệu người dùng thật (email, lịch sử nghe) — kể cả file backup/export từ admin nếu có tài khoản người dùng.

**Công khai theo thiết kế (không phải bí mật, nhưng phải được bảo vệ)**
- Cấu hình web Firebase (`apiKey`, `projectId`...) và `EMAILJS_PUBLIC_KEY` nằm trong mã phía client nên ai cũng thấy. Bảo vệ bằng: Firestore rules, **App Check**, **hạn chế API key** (HTTP referrer + chỉ các API cần), và **allow-list tên miền** trong EmailJS.
- `firestore.rules` và `ADMIN_EMAILS`: thay email mẫu `you@example.com` bằng email thật; quyền admin còn dựa vào `admins/{uid}` nên không nên để lộ mật khẩu tài khoản admin.

**Việc cần làm trên GitHub**
- Bật 2FA; bật **Secret scanning + Push protection**, **Dependabot alerts**; thêm **branch protection** cho `main` (bắt buộc PR + CI qua).
- Chạy `gitleaks detect` (hoặc `trufflehog`) trên toàn bộ lịch sử trước khi chuyển repo sang public. Repo này đã được quét: không thấy khoá bí mật trong lịch sử.
- **Nếu lỡ lộ khoá**: xoá khỏi lịch sử (`git filter-repo`) là **không đủ** — phải **thu hồi/xoay khoá ngay** (tạo service account key mới, đổi Blob token), vì ai đó có thể đã sao chép.
- **Bản quyền**: `src/data/lyrics/*.json` chứa lời bài hát có bản quyền; để repo **công khai** có nguy cơ bị gỡ theo DMCA. Cân nhắc repo **private** cho đến khi bảo vệ xong, hoặc chỉ giữ dữ liệu mẫu tự viết trong repo công khai. Tệp nhạc đang ở Blob (không nằm trong repo) — tốt.
- Thêm `LICENSE`, giữ `SECURITY.md`, và đừng commit ảnh chụp chứa email/token.
