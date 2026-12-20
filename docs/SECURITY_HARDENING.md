# Chống lạm dụng & bảo mật — ai làm gì

Kẻ xấu thường nhắm vào: (1) **băng thông tệp nhạc**, (2) **hạn mức đọc/ghi Firestore**, (3) **phòng nghe chung** (chiếm quyền, spam trạng thái, tạo phòng rác). Rủi ro chính không phải "sập web" mà là **tốn tiền / hết hạn mức** (denial of wallet).

## A. Đã làm trong code (repo này)

| Mối đe doạ | Biện pháp trong code |
| --- | --- |
| Chiếm quyền phòng, đổi bài/tua phòng người khác | Phòng luôn có chủ (`hostUid` = tài khoản thật hoặc **ẩn danh** tạo âm thầm, `src/lib/ensureAuth.js`). Rules: chỉ chủ sửa phòng, không đổi được chủ, bắt buộc `serverTimestamp`. |
| Spam play/pause/seek ép đồng bộ liên tục | Rules: tối đa **1 lần sửa/500 ms** mỗi phòng (trừ đóng phòng). Host gộp thay đổi thành ≤ 1 ghi/600 ms (`throttledPush`). |
| Tạo phòng rác | Tạo phòng cần tài khoản (kể cả ẩn danh) → gắn App Check/giới hạn được; admin xoá/dọn ở `/admin/parties` (kèm nút xoá phòng demo). |
| Spam chat | Cần tài khoản, tin ≤ 500 ký tự, đúng `uid`, có `createdAt` máy chủ; giới hạn nhanh phía client 400 ms. |
| Đọc toàn bộ kho bài hát để đốt hạn mức | Khách chỉ đọc 1 tài liệu `meta/publicIndex` + từng bài đã publish; **không liệt kê** được collection `songs` (draft cũng không đọc được). |
| Gọi API bằng khoá công khai từ script | Hỗ trợ **Firebase App Check** (đặt `VITE_RECAPTCHA_SITE_KEY`). |
| Bị cào/lập chỉ mục khi chưa muốn công khai | Công tắc `VITE_NOINDEX` + `SITE_NOINDEX` (meta robots, `/robots.txt` = Disallow, tắt sitemap). |
| Giả mạo lượt xem | Rules chỉ cho tăng `views` đúng +1; ghi nhận 1 lần/phiên. (Vẫn có thể lặp bằng script — chỉ là số liệu hiển thị.) |
| Lộ khoá | `.gitignore` chặn `.env*`/key/zip; CI quét bí mật (gitleaks); `SECURITY.md`. |

## B. Bạn phải tự làm trên bảng điều khiển (mình không thể làm thay)

Thứ tự quan trọng — làm đúng thứ tự để không làm hỏng tính năng đang chạy:

1. **Firebase → Authentication → Sign-in method → bật "Anonymous".** *(Bắt buộc TRƯỚC khi Publish rules mới, nếu không không ai tạo được phòng / chat.)*
2. **Publish `firestore.rules`** (giữ email admin thật của bạn trong rules).
3. **App Check** (Firebase → App Check):
   - Đăng ký app Web với reCAPTCHA v3, lấy *site key* → đặt `VITE_RECAPTCHA_SITE_KEY` trên Vercel → deploy.
   - Để chế độ **giám sát (monitor)** vài ngày, xem tỉ lệ "verified". Chỉ bật **Enforce** cho Firestore/Auth khi gần 100 %.
   - Dev cục bộ: chạy app, copy "debug token" in ra console và thêm vào App Check → Manage debug tokens.
4. **Google Cloud Console → APIs & Services → Credentials → API key của web**: giới hạn theo **HTTP referrers** (tên miền của bạn + `localhost`) và chỉ các API cần (Identity Toolkit, Firestore, Token Service...).
5. **Ngân sách**: Google Cloud Billing → *Budgets & alerts*; Vercel → *Spend Management*. Đặt cảnh báo ở 50/80/100 %.
6. **Vercel → Settings → Security / Firewall**: rule giới hạn tốc độ cho `/api/*`; biết nút **Attack Challenge Mode** để bật khi bị tấn công.
7. **EmailJS**: allow-list tên miền, giới hạn số email/ngày.
8. **GitHub**: 2FA, Secret scanning + Push protection, branch protection `main`, đặt repo **private** nếu còn lời bài hát có bản quyền trong `src/data/lyrics`.

## C. Băng thông tệp nhạc (Vercel Blob) — điểm yếu còn lại
URL của Blob công khai nên **ai có link đều tải được và không chặn hotlink được**. Giảm rủi ro: mã hoá nhạc ~128 kbps, đặt cảnh báo chi phí, đừng đăng link trực tiếp. Giải pháp triệt để (để nói trong đồ án): lưu nhạc ở **Cloudflare R2** (không tính phí băng thông ra, có rule hotlink/rate limit) hoặc phát qua URL ký có hạn.

## D. Nhận định về các lời khuyên thường gặp (kể cả từ AI khác)
- "Chỉ cần Rules + App Check là chặn 95 %": đúng cho lạm dụng *ứng dụng*, nhưng **không bảo vệ tệp nhạc** (mục C) và không thay cho giới hạn chi phí.
- Ví dụ rules dùng `rooms/hostId`: collection thực của project là `parties/hostUid` và rules ở mục A đã chặt hơn (có giới hạn tần suất, chủ phòng bất biến).
- "`noindex` giúp an toàn tuyệt đối khỏi DMCA": **không**. `noindex` chỉ ngăn công cụ tìm kiếm lập chỉ mục; chủ sở hữu bản quyền vẫn có thể gửi yêu cầu gỡ tới GitHub/Vercel nếu họ tìm thấy nội dung. Đưa dữ liệu ra khỏi repo chỉ làm *repo* sạch, không làm *website* hợp pháp hơn nếu vẫn phát nhạc/lời công khai. Rủi ro thực tế thấp với đồ án, nhưng không bằng 0; cách an toàn nhất là dùng nhạc/lời có giấy phép hoặc do bạn tự tạo cho bản demo công khai.
- `git filter-repo` **viết lại lịch sử** (đổi mã commit, cần force-push, mọi người clone lại); nó không "giữ nguyên" lịch sử theo nghĩa mã commit. Chỉ dùng khi thật sự cần gỡ dữ liệu khỏi lịch sử.
