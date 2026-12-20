# Listening Party — thiết kế đồng bộ thời gian thực

Tài liệu này giải thích **bài toán, thuật toán, tham số, cách đo và giới hạn** của tính năng nghe nhạc cùng nhau. Mọi con số trong tài liệu đều tái lập được bằng lệnh nêu kèm.

## 1. Bài toán

Một người (host) phát bài hát; nhiều người (guest) phải nghe **đúng cùng một khoảnh khắc** của bài đó. Ba nguồn sai lệch:

| Nguồn | Độ lớn điển hình | Hệ quả |
| --- | --- | --- |
| Đồng hồ các thiết bị lệch nhau | hàng trăm ms đến vài giây | guest tính sai "bây giờ host đang ở giây thứ mấy" |
| Độ trễ mạng, bất đối xứng và dao động | 20–300 ms mỗi chiều | trạng thái host gửi đến chậm, không đều |
| Thiết bị phát: trôi nhịp phần cứng, đệm, Bluetooth | 0,05 % tốc độ; 100–250 ms độ trễ ra loa | lệch dần theo thời gian, lệch cố định |

Mục tiêu: sai lệch giữa guest và host dưới ~100 ms (ngưỡng người nghe bắt đầu nhận ra lệch nhịp khi nghe chung là khoảng 50–100 ms), mà **không** nhảy đoạn (seek) liên tục.

## 2. Phiên bản ban đầu và vì sao chưa đạt

Guest tính `đích = position + (Date.now() − updatedAt)`, trong đó `updatedAt` là thời điểm **Firestore server** nhận ghi, còn `Date.now()` là **đồng hồ máy guest**. Hai đồng hồ khác nhau nên sai số = `độ lệch đồng hồ guest − độ trễ gửi lên`. Ngoài ra chỉ seek khi lệch > 1,5 s nên guest có thể lệch tới 1,5 s mà không bị chỉnh.

## 3. Thuật toán mới

Cài đặt thuần (không phụ thuộc trình duyệt) tại `src/lib/syncMath.js`.

### 3.1 Ước lượng độ lệch đồng hồ (kiểu NTP / Cristian)
Mỗi thiết bị gọi `GET /api/time` nhiều lần (8 lần cách nhau 120 ms). Với mỗi lần: gửi lúc `t0`, nhận lúc `t1` (đồng hồ máy), server trả `T`:

```
rtt    = t1 − t0
offset = T − (t0 + t1) / 2        (giả sử trễ đi = trễ về)
```
Sai số của một mẫu tối đa `rtt/2` (khi trễ hoàn toàn bất đối xứng). Vì vậy giữ **một nửa số mẫu có RTT nhỏ nhất** rồi lấy **trung vị** offset (bộ lọc mẫu tốt nhất giống NTP). Làm lại mỗi 30 s và khi tab hiện lại. Giờ tham chiếu: `getServerNow() = đồng hồ máy + offset`.

### 3.2 Host phát trạng thái có gắn nhãn thời gian
Thay vì dựa vào lúc tin nhắn "tình cờ" đến nơi, host ghi `position` (đọc trực tiếp từ phần tử `<audio>`) **cùng `sampledAt` = giờ tham chiếu lúc đọc**. Nhờ đó độ trễ gửi lên và độ trễ Firestore **không còn ảnh hưởng** đến vị trí đích. Phát ngay khi: đổi bài, play/pause, tua (nhảy > 1,2 s); ngoài ra nhịp tim mỗi 4 s để người vào sau bắt kịp.

### 3.3 Guest ngoại suy vị trí của host
```
đích(now) = position + (getServerNow() − sampledAt) / 1000      (khi đang phát)
```
Mỗi 250 ms guest đo `drift = vị_trí_hiện_tại − đích` rồi điều khiển (hàm `steer`):

| |drift| | hành động |
| --- | --- |
| ≤ 30 ms (vùng chết) | không làm gì — chỉnh sai số nhỏ chỉ thêm nhiễu |
| 30–500 ms | đổi `playbackRate = 1 − 0,25·drift`, giới hạn ±5 % (không nghe thấy, giữ nguyên cao độ) |
| > 500 ms | seek thẳng đến đích (sửa chậm sẽ mất quá lâu) |

Sau seek chờ 1,5 s trước khi đo lại. Bộ điều khiển là P (tỷ lệ); với 200 ms lệch, ±5 % đưa về vùng chết trong khoảng 4 s (có test).

### 3.4 Độ trễ thiết bị phát
Host gửi kèm `outputLatency` (`AudioContext.outputLatency + baseLatency`). Guest chạy trước/sau một lượng `(latency_guest − latency_host + trim)` để **cùng nghe thấy** một khoảnh khắc. `trim` là thanh trượt thủ công vì trình duyệt không thấy hết độ trễ (Bluetooth).

### 3.5 Tương thích ngược
Phòng tạo bởi bản cũ không có `sampledAt` → guest dùng công thức cũ. Nếu `/api/time` không tới được (chạy `npm run dev` thuần, không `vercel dev`) thì offset = 0 và panel chẩn đoán báo "Unavailable".

## 4. Đánh giá

### 4.1 Mô phỏng Monte-Carlo (tái lập: `npm run sim:sync`)
Mô hình: lệch đồng hồ mỗi máy ~ N(0, 400 ms); trễ một chiều log-chuẩn (trung vị 70 ms, σ = 0,6) với hai chiều độc lập; trôi nhịp phần tử audio ±0,05 %; nhịp tim 4 s; 8 mẫu đồng hồ; 2000 phiên × 55 s sau 15 s khởi động (seed 7).

| Thuật toán | trung bình | p50 | p95 | p99 | tối đa |
| --- | ---: | ---: | ---: | ---: | ---: |
| Ban đầu | 324 ms | 273 ms | 801 ms | 1045 ms | 1617 ms |
| Mới | **50 ms** | 49 ms | **83 ms** | 97 ms | 127 ms |

(Seed 3 và 11 cho kết quả gần như giống nhau.) **Đây là mô hình, không phải số đo thực** — các giả định nằm trong `scripts/sync-sim.mjs`. Test đơn vị: `npm run test:sync`.

### 4.2 Đo thực tế (nên làm trong đồ án)
1. Mở panel *Sync diagnostics* ở máy guest, chơi 5–10 phút, **Export CSV** (drift theo thời gian).
2. Giá trị "sự thật" độc lập: đặt hai thiết bị cạnh nhau, ghi âm cả hai bằng một micro, tính độ lệch bằng tương quan chéo giữa hai tín hiệu. So sánh với drift mà phần mềm báo.
3. Biến thí nghiệm: mạng (Wi-Fi/4G), số guest, tab nền, loa có dây/Bluetooth; báo cáo trung bình, p95, số lần seek, thời gian vào phòng đến khi khớp.
4. Baseline: chạy lại với thuật toán cũ (commit trước) để có so sánh có đối chứng.

## 5. Giới hạn (nên nói thẳng với hội đồng)
- Firestore là kênh "đẩy" qua WebChannel, **không đảm bảo thời gian thực cứng**; độ trễ nghe thay đổi theo mạng. Thuật toán chịu được vì dùng nhãn thời gian chứ không dựa vào độ trễ.
- Trình duyệt giãn nhịp timer khi tab ở nền (~1 s) nên điều khiển kém chính xác hơn khi tab bị ẩn.
- Chính sách autoplay có thể chặn phát tiếng cho đến khi người dùng bấm.
- Host là điểm đơn (host rời → phòng kết thúc); chưa có bầu host mới.
- Độ trễ loa Bluetooth chỉ bù được một phần (thanh trượt thủ công).
- Quy mô: Firestore giới hạn ~1 ghi/s liên tục cho một tài liệu — nhịp tim 4 s an toàn; số guest lớn tăng chi phí đọc theo tuyến tính.

## 6. Câu hỏi hội đồng có thể hỏi

**Vì sao không dùng WebSocket/WebRTC?** Firestore đã cho đẩy thời gian thực, có sẵn xác thực và quy tắc bảo mật, nên tập trung vào *thuật toán đồng bộ* thay vì hạ tầng truyền. Thuật toán không phụ thuộc kênh: thay Firestore bằng WebSocket chỉ đổi phần truyền, không đổi `syncMath.js`. WebSocket giảm độ trễ trung bình; WebRTC data channel bỏ server trung gian nhưng cần signaling/NAT.

**Vì sao host là nguồn chuẩn?** Đơn giản, không cần đồng thuận phân tán; phù hợp nghe chung có "DJ". Đổi lại có điểm đơn (xem mục 5).

**Vì sao đồng bộ đồng hồ thay vì tin giờ máy?** Đồng hồ thiết bị lệch hàng trăm ms – đó chính là nguồn sai lớn nhất của bản đầu (mục 2). Cristian/NTP là giải pháp chuẩn, sai số bị chặn bởi RTT/2.

**Vì sao giữ mẫu RTT nhỏ nhất?** Sai số bất đối xứng ≤ RTT/2, nên mẫu RTT nhỏ có chặn sai số chặt hơn; trung vị chống nhiễu.

**Vì sao đổi tốc độ phát thay vì seek?** Seek gây tiếng "nhảy" và phải tải lại đệm; đổi ±5 % không nghe thấy và có thể liên tục. Chỉ seek khi lệch > 500 ms.

**Tham số lấy từ đâu?** `deadband` 30 ms: dưới ngưỡng cảm nhận; `maxRateDelta` 5 %: ngưỡng thường không nghe ra; `hardSeek` 500 ms: chỉnh mượt sẽ mất > 10 s. Nên chạy phân tích độ nhạy (đổi tham số trong `sync-sim.mjs`) để biện minh.

**Làm sao biết nó đúng?** Có mô hình + test đơn vị + số đo thực bằng tương quan chéo âm thanh (mục 4).

**Bảo mật?** Phòng tạo khi đã đăng nhập chỉ chủ phòng sửa được; tin nhắn ≤ 500 ký tự; xoá phòng chỉ admin (Firestore rules).

## 7. Quyết định công nghệ (tóm tắt)
- **Firebase Auth + Firestore**: xác thực, dữ liệu realtime và quy tắc truy cập trong một dịch vụ; tiết kiệm thời gian để tập trung vào thuật toán.
- **Vercel Blob**: kho lưu **tệp** (ảnh, nhạc), tương đương S3/R2 — *không phải cơ sở dữ liệu*, nên không thể so với PostgreSQL.
- **PostgreSQL** hợp lý khi có nhu cầu quan hệ/phân tích: nhật ký nghe nhạc lớn, truy vấn nối bảng, cửa sổ thời gian, và **pgvector** cho tìm kiếm tương tự (embedding bài hát/lời) trong phần gợi ý. Hướng đề xuất: giữ Firestore cho phòng nghe realtime, thêm Postgres cho sự kiện nghe + thực nghiệm gợi ý, thay vì chuyển toàn bộ.
