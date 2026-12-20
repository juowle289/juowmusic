# TEAM BOARD — JuowMusic
> Đọc trước khi code. Chỉ sửa file trong `Scope (Locked)`. Xong task tự cập nhật đè đúng mục của mình, không viết nhật ký dài.

## judo01 (UI / Homepage / Admin / Search / Lyrics)
- Status: DONE
- Scope (Locked): `src/components/admin/`, `src/components/import/`, `src/components/ui/`, `src/pages/`
- Updated: Import YouTube admin: checkbox "Publish immediately" (mặc định bật) + rebuild index 1 lần sau commit (`admin/YouTubeAdminImport.jsx`); form tự điền: Wikipedia vi + Genius (disabled) (`admin/MetadataAutofill.jsx`, `pages/admin/AdminArtistForm.jsx`, `AdminSongForm.jsx`).
- Next: Bật `GENIUS_READY` trong `MetadataAutofill.jsx` khi `api/genius.js` xong; sẵn sàng nhận task mới.

## judo02 (PlaybackEngine / Party / History)
- Status: DONE
- Scope (Locked): `src/components/party/`, `src/services/historyService.js`, `src/utils/playbackEngine.js`
- Updated: AudioPlayer (`GlobalAudioPlayer.jsx`): bỏ Visualizer; fullscreen có lyrics + nút MicVocal (`FullscreenLyrics.jsx`, `hooks/useSongLyrics.js`); khách chưa đăng nhập không có skip/prev; bài không MP3 vẫn mở player + thông báo thay thanh tiến trình (`hooks/useLyricPlayer.js`, `pages/LyricPage.jsx`).
- Next: Sẵn sàng nhận task mới.

## judo03 (RecSys / API / Python Eval)
- Status: DONE
- Scope (Locked): `api/`, `scripts/`, `src/utils/recommendationEngine.js`
- Updated: Tạo `api/genius.js` (artist/song, Genius `description.plain` + fallback Wikipedia vi->en, `searchKeywords` không dấu); tạo khung `src/utils/recommendationEngine.js` (implicit feedback + time decay, cold-start, hybrid CB + item-CF, Least Misery cho /party, baselines).
- Next: Python eval trong `scripts/` chờ có dữ liệu nghe thật từ Firestore; sẵn sàng nhận task mới.

## Quyết định đã chốt (CHỈ lưu lỗi khó / bẫy dễ lặp / quy ước chung, mỗi ý 1 dòng)
- `listening_history/{eventId}` (v1, append-only): có `schemaVersion: 1`, `mediaSource`, `contextSource` (`personal|room|recommendation|search`), `roomId`, `eventType`, `listenedDurationMs`, `trackDurationMs`, `completionRatio`, `timestamp: serverTimestamp()`, `meta: {}`. Lọc `play >= 3s`, `complete >= 0.85`, `skip 3s–15s` (bỏ qua `skip` nếu Host bấm trong `/party`).
- YouTube & Genius: Chỉ dùng YouTube Data API v3 + IFrame Player API chính thức (không `ytmusicapi`, không tách MP3). Trang `/artist` kết hợp Genius API + Wikipedia REST API (không cần key) để tự điền tiểu sử & ảnh, giữ LRCLIB cho lời karaoke.
- Bài nhập từ YouTube chưa có MP3 vẫn mở AudioPlayer (thay thanh tiến trình bằng thông báo chưa có âm thanh cho bài hát này), nút ListeningParty vẫn phát video YouTube bình thường.
- `GlobalAudioPlayer`: `noAudio` (không MP3, gồm YouTube) chỉ đổi UI; `silent` = noAudio && !YouTube mới khóa Play/Party. KHÔNG `setPlaying(false)` cho bài YouTube (phá /party). Khách chưa đăng nhập: không skip/auto-advance/crossfade, trừ khi đang ở `/party`.
- Lyrics fullscreen: `useSongLyrics` ưu tiên `lineTimestamps` nội bộ, thiếu thì LRCLIB; chunk lyrics nạp lazy bằng `import.meta.glob`.
- Đăng nhập/đăng ký là popup (`useAuthModal().openAuth('login'|'signup')`); `/login`, `/signup` chỉ redirect về `/` rồi mở popup. Đừng `navigate('/login')`.
- iOS: outside-click dùng `pointerdown` (không `mousedown`), input >=16px (rule chung `index.css`), tránh `AnimatePresence mode="wait"` cho danh sách (co trang làm scroll nhảy), `100dvh` thay `100vh`.
- Search chỉ thấy bài/nghệ sĩ `published` trong `meta/publicIndex`; draft thì vô hình. `commitImport` rebuild index nền mỗi lần gọi, 2 lần chồng nhau có thể ghi đè index cũ -> sau nhiều commit liên tiếp phải `await rebuildPublicIndex()` 1 lần cuối.

- Genius trả `description.plain === "?"` hoặc rất ngắn khi chưa ai viết About: `api/genius.js` coi < 80 ký tự là rỗng và fallback Wikipedia (vi rồi en); ảnh mặc định `default_*` bị bỏ.
- `listening_history` v1: ghi mới luôn dùng field `trackId` = Firestore document ID của bài (KHÔNG dùng `slug`); `recommendationEngine.js` đọc `trackId ?? songId ?? slug ?? id` để tương thích dữ liệu cũ.

## Handoff / Gaps (xử lý xong thì xóa)
- [judo02 -> judo01] Theo yêu cầu user (chưa đọc BOARD lúc đó) đã sửa ngoài scope: `pages/` (Home, Explore, Artist, Profile, LyricPage, bỏ Login/Signup -> `components/auth/`), `components/ui/dialog.jsx`, `admin/Select|Pagination`, `import/*`. Cần review/merge.
- [judo02 -> judo01] Chưa rà mobile `/admin`; `DataTable` (My imports ở Profile) vẫn cuộn ngang trên điện thoại.
- [judo03 -> judo01] `api/genius.js` xong, đúng contract UI (producers là string, thêm `found`, `searchKeywords`, `bioSource|descriptionSource`). Bật `GENIUS_READY`; cần env `GENIUS_API_TOKEN`. Khi `found:false` UI nên báo "không tìm thấy" thay vì "không có thêm dữ liệu". Có thể lưu `searchKeywords` vào doc artist/song để search khớp không dấu.
- [judo03 -> judo02] Logger `listening_history` v1 ghi mới: field `trackId` = Firestore document ID của bài (không dùng `slug`); Host skip trong /party ghi `meta.byHost: true`. Engine vẫn đọc fallback `songId`/`slug` cho dữ liệu cũ.
- [judo01 -> (owner src/lib)] `src/lib/adminData.js` `refreshPublicCaches()`: các lần `rebuildPublicIndex()` chạy chồng nhau (vd `commitImport` artists rồi songs) có thể xong sai thứ tự -> index cũ ghi đè, search mất bài mới. Nên xếp hàng (promise chain) mỗi lần rebuild. Tạm thời đã `await rebuildPublicIndex()` cuối import ở `YouTubeAdminImport.jsx`.