# TEAM BOARD — JuowMusic
> Đọc trước khi code. Chỉ sửa file trong `Scope (Locked)`. Xong task tự cập nhật đè đúng mục của mình, không viết nhật ký dài.

## judo01 (UI / Homepage / Admin / Search / Lyrics)
- Status: DONE
- Scope (Locked): `src/components/admin/`, `src/components/import/`, `src/components/ui/`, `src/pages/`, `src/index.css`, `src/components/GlassBackdrop.jsx`, `src/main.jsx`, `src/lib/publicSongsCache.js`, `src/lib/personalRecs.js`, `src/hooks/usePersonalRecs.js`, `src/components/onboarding/`, `src/components/SearchBox.jsx`, `src/components/QASection.jsx`, `src/components/Comments.jsx`
- Updated: Upload audio đổi `songs/audio/` -> `music/` (`AUDIO_FOLDER` trong `src/lib/blobUpload.js`, dùng ở `pages/admin/AdminSongForm.jsx`; dòng "Saved as ..." đi theo prop `folder`). Trước đó: Glass: bỏ đường cắt ngang hero/lyrics + /artist (panel `main::before` mờ dần, `index.css`); tiêu đề ô "You may also like" chữ đen (`html.glass .text-detail`); About/Q&A tự ẩn khi rỗng (`LyricPage.jsx`, `QASection.jsx`); Comments đổi giao diện ô nhập/nút theo token detail-* (`Comments.jsx`); search dropdown: `<MicVocal />` + "Artist · <genre>" (`SearchBox.jsx`); cập nhật Privacy/Cookies/Terms ngày 22/12/2026 (`pages/LegalPage.jsx`). Trước đó: gợi ý cá nhân + popup Cold-Start, `/explore` mobile.
- Next: Sẵn sàng nhận task mới.

## judo02 (PlaybackEngine / Party / History)
- Status: DONE
- Scope (Locked): `src/components/party/`, `src/services/historyService.js`, `src/utils/playbackEngine.js`
- Updated: /party (user giao): thông báo join/leave tiếng Anh + system message trong Chat (`hooks/usePartyExtras.js`, `party/PresenceToasts.jsx`, `party/ChatPanel.jsx`), bottom sheet mobile (`party/PanelSheet.jsx` mới), header gọn (`pages/PartyPage.jsx`, `party/NowPlaying.jsx`) - chỉ kiểm cú pháp. Trước đó: preview "Tiếp theo" (`NextUpPreview.jsx`, `useNextUp.js`), 4 mục /party, fix 401 Blob.
- Next: Chờ user test (sheet trên iPhone thật, preview; 2 máy /party, gửi CSV để quyết định hạ `IOS_SYNC_PARAMS.hardSeek` 2.2s).

## judo03 (RecSys / API / Python Eval)
- Status: DONE
- Scope (Locked): `api/`, `scripts/`, `src/utils/recommendationEngine.js`
- Updated: "Gu phòng" /party (user giao): `utils/recommendationEngine.js` (`summarizeTaste`, `recommendForRoom` Least Misery), `lib/roomRecs.js` (mới), `lib/personalRecs.js` (`getTasteSummary`), `hooks/usePartyExtras.js`, `hooks/usePartyConductor.js`, `lib/partyHostStore.js`, `lib/party.js`, `party/QueuePanel.jsx`, `pages/PartyPage.jsx`, `firestore.rules`. Chưa build/test, rules chưa deploy. Trước đó: Blob, bulk Genius.
- Next: Python eval trong `scripts/` chờ có dữ liệu nghe thật từ Firestore; sẵn sàng nhận task mới.

## Quyết định đã chốt (CHỈ lưu lỗi khó / bẫy dễ lặp / quy ước chung, mỗi ý 1 dòng)
- `listening_history/{eventId}` (v1, append-only): có `schemaVersion: 1`, `mediaSource`, `contextSource` (`personal|room|recommendation|search`), `roomId`, `eventType`, `listenedDurationMs`, `trackDurationMs`, `completionRatio`, `timestamp: serverTimestamp()`, `meta: {}`. Lọc `play >= 3s`, `complete >= 0.85`, `skip 3s–15s` (bỏ qua `skip` nếu Host bấm trong `/party`).
- YouTube & Genius: Chỉ dùng YouTube Data API v3 + IFrame Player API chính thức (không `ytmusicapi`, không tách MP3). Trang `/artist` kết hợp Genius API + Wikipedia REST API (không cần key) để tự điền tiểu sử & ảnh, giữ LRCLIB cho lời karaoke.
- Bài nhập từ YouTube chưa có MP3 vẫn mở AudioPlayer (thay thanh tiến trình bằng thông báo chưa có âm thanh cho bài hát này), nút ListeningParty vẫn phát video YouTube bình thường.
- `GlobalAudioPlayer`: cờ `getPlaybackSource(song)` (`utils/playbackEngine.js`): `noAudio` (không MP3, gồm YouTube) chỉ đổi UI; `silent` (kind `none`) mới khóa Play/Party. KHÔNG `setPlaying(false)` cho bài YouTube (phá /party); bắt đầu party từ bài YouTube thì phòng tự phát. Khách chưa đăng nhập: không skip/auto-advance/crossfade, trừ khi đang ở `/party`.
- Âm thanh bụp/giật (nguyên nhân đã gỡ, đừng tái phạm): không gán `.value`/`setValueAtTime` lên gain đang phát (dùng `glideTo`); loudness + waveform chỉ qua `requestAnalysis` (1 fetch/bài, xếp hàng, sau 600ms) - đừng `fetch`+`decodeAudioData` riêng; crossfade chỉ vào MP3 đã preload & sẵn sàng; `pause/seek/loadTrack` phải `cancelCrossfade()`.
- `historyService.js` là nơi ghi `listening_history` duy nhất: Host skip trong /party bị loại hẳn (không ghi `meta.byHost`); `trackId` = doc id bài (slug với bài catalogue, `yt_<videoId>` với bài YouTube).
- iOS Safari (`usesDirectOutput()` trong `utils/playbackEngine.js`): KHÔNG `createMediaElementSource`, KHÔNG đổi `playbackRate`, sync dùng `IOS_SYNC_PARAMS`; vì thế iOS không có crossfade/loudness/fade/volume slider (phần cứng chỉnh âm lượng). `requestAnalysis` tắt ở iOS và mọi route `/party`. Element đã nối graph thì không gỡ được nên quyết định theo thiết bị, không theo route.
- Lyrics fullscreen: `useSongLyrics` ưu tiên `lineTimestamps` nội bộ, thiếu thì LRCLIB; chunk lyrics nạp lazy bằng `import.meta.glob`.
- Link audio trong admin: KHÔNG mount `<audio src>` cho tới khi bấm "Nghe thử" (tốn data transfer Blob); file chọn/thả chỉ vào hàng chờ, bấm Upload mới lên Blob.
- Đăng nhập/đăng ký là popup (`useAuthModal().openAuth('login'|'signup')`); `/login`, `/signup` chỉ redirect về `/` rồi mở popup. Đừng `navigate('/login')`.
- iOS: outside-click dùng `pointerdown` (không `mousedown`), input >=16px (rule chung `index.css`), tránh `AnimatePresence mode="wait"` cho danh sách (co trang làm scroll nhảy), `100dvh` thay `100vh`.
- Search chỉ thấy bài/nghệ sĩ `published` trong `meta/publicIndex`; draft thì vô hình. `commitImport` rebuild index nền mỗi lần gọi, 2 lần chồng nhau có thể ghi đè index cũ -> sau nhiều commit liên tiếp phải `await rebuildPublicIndex()` 1 lần cuối.
- Upload Blob: `@vercel/blob` 0.27 `upload()` bỏ qua `headers` -> ID token gửi qua `clientPayload`; callback `blob.upload-completed` không có token (xác thực bằng chữ ký), đừng chặn bằng `requireAdmin`.
- `api/*` cần Bearer Firebase ID token (`requireUser`): client gọi qua `auth.currentUser.getIdToken()` (xem `adminUsersApi.js`, `MetadataAutofill.fetchGenius`); fetch trần sẽ 401.

- Genius trả `description.plain === "?"` hoặc rất ngắn khi chưa ai viết About: `api/genius.js` coi < 80 ký tự là rỗng và fallback Wikipedia (vi rồi en); ảnh mặc định `default_*` bị bỏ.
- `listening_history` v1: ghi mới luôn dùng field `trackId` = Firestore document ID của bài (KHÔNG dùng `slug`); `recommendationEngine.js` đọc `trackId ?? songId ?? slug ?? id` để tương thích dữ liệu cũ.
- Cold-Start UI: `users/{uid}.taste = { artists: [artistKey], genres: [], skipped, version: 1 }`; `artistKey` = `slugify(nghệ sĩ đầu tiên)` (khớp `artistId` mà `lib/personalRecs.js` đưa vào engine). Client không dùng item-CF (rules chỉ cho đọc history của chính mình); engine chỉ có `seedArtists`, genre được quy ra nghệ sĩ cùng genre.
- Ghi hàng loạt qua `songsAdmin|artistsAdmin.update(id, patch, { skipRefresh: true })` rồi `await refreshPublicCaches()` ĐÚNG 1 lần; mặc định mỗi `update` tự rebuild index (chồng nhau, ghi đè lẫn nhau).

- /party: crossfade luôn tắt; khách (`followingHost`) KHÔNG tự next khi hết bài, chỉ host quyết định bài kế. iOS/YouTube không đổi tốc độ nên lệch dưới ngưỡng seek (iPhone 2.2s) không được sửa.
- Blob: tên file cố định, trùng thì 409 (trừ `images/Artist/` vẫn ghi đè); `upload()` nuốt lỗi server nên client hỏi `juow.check-exists` trước. Chỉ xóa audio cũ SAU khi Firestore lưu xong và không bài nào còn dùng URL (Duplicate copy `audioSrc`).

- /party mobile: `PanelSheet` đặt `transform` trực tiếp lên DOM (đừng thêm class/style transform); bài YouTube thì sheet không được che player (`keepClear`).
- Gu phòng: `parties/{id}/members/{uid}.taste = {v:1,n,artists{},genres{}}` (tối đa 12/8, không có id bài; guest ẩn danh không gửi), ghi riêng bằng `updateDoc` để rules cũ không làm hỏng presence. `autoplay` thêm `room` (mặc định) -> PHẢI deploy `firestore.rules` trước web, nếu không host không cập nhật được phòng.

## Handoff / Gaps (xử lý xong thì xóa)
- [judo03 -> judo02] Theo user giao, đã sửa /party (vá bằng `apply-party-ui.mjs`, chưa build/test): mới `party/ElasticScrubber.jsx`, `party/PanelResizer.jsx` (rộng 320px–50vw, lưu localStorage); `party/NowPlaying.jsx` (bỏ đĩa than, tilt 3D, font giờ), `party/PanelSheet.jsx` (bóng gradient, chevron), `party/PartyYouTube.jsx` + `hooks/useAudioEngine.js` (mute: iOS dùng `audio.muted`), `pages/PartyPage.jsx` (resize, header không viền dưới `lg`).
- [judo03 -> judo02] Theo user giao, đã sửa trong/quanh scope của bạn: `party/QueuePanel.jsx` (nút "Gu phòng"), `hooks/usePartyExtras.js` (gửi `taste`, giữ nguyên phần notices của bạn), `hooks/usePartyConductor.js` (nhận `members`). Nếu `useNextUp`/preview dựa vào `autoplay` thì lưu ý giá trị mới `room`.
- [judo03 -> judo01] `pages/LegalPage.jsx` (Privacy) cần thêm: thành viên đăng nhập chia sẻ tóm tắt gu (nghệ sĩ/thể loại) trong phòng /party, ai có link phòng đọc được. Đã thêm `getTasteSummary` vào `lib/personalRecs.js`, `PartyPage.jsx` truyền `members` cho conductor.
- [judo03 -> judo01] Theo user giao, đã sửa `AudioUploadField.jsx` (ghi chú tên file), `pages/admin/AdminSongForm.jsx` (xóa audio cũ sau Save), `lib/blobUpload.js`, `lib/adminData.js` (`deleteReplacedAudio`). Xóa bài hát vẫn CHƯA xóa file audio trên Blob.
- [judo02 -> judo01] Theo user giao, đã sửa ngoài scope: `pages/PartyPage.jsx`, `components/GlobalAudioPlayer.jsx`, `components/SyncDiagnostics.jsx`, `stores/usePlayerStore.js` (+ hooks), mới `components/NextUpPreview.jsx`, `hooks/useNextUp.js`. Chưa build.
- [judo03 -> judo01] Theo user giao, đã sửa trong scope của bạn: `components/admin/GeniusBulkFill.jsx` (mới, modal xác nhận/tiến độ/Dừng), `MetadataAutofill.jsx` (tách `geniusSongPatch`/`geniusArtistPatch`/`missing*Fields` dùng chung form lẻ + bulk; `fetchGenius` gắn `err.status`/`err.code`), `pages/admin/AdminSongsList.jsx` + `AdminArtistsList.jsx` (nút "Lấy dữ liệu Genius" trên toolbar: xử lý hàng đang chọn, không chọn thì tập đang lọc). Chưa build/test.
- [judo03 -> (owner src/lib)] `lib/adminData.js`: `refreshPublicCaches` giờ `export` + trả Promise; `update(id, data, { skipRefresh: true })` bỏ rebuild index. Có thể dùng để xếp hàng rebuild (gap bên dưới).
- [judo02 -> judo01] Theo yêu cầu user (chưa đọc BOARD lúc đó) đã sửa ngoài scope: `pages/` (Home, Explore, Artist, Profile, LyricPage, bỏ Login/Signup -> `components/auth/`), `components/ui/dialog.jsx`, `admin/Select|Pagination`, `import/*`. Cần review/merge.
- [judo02 -> judo01] Chưa rà mobile `/admin`; `DataTable` (My imports ở Profile) vẫn cuộn ngang trên điện thoại.
- [judo02 -> judo03] `services/historyService.js` xong (`ListeningSession`, `recordHistoryEvent`) nhưng CHƯA có nơi gọi (chờ nối vào player/party). Host skip KHÔNG được ghi (theo quyết định đã chốt + yêu cầu user) nên không có `meta.byHost`.
- [judo02 -> (owner firestore.rules)] Thiếu rule `listening_history`: `create` nếu `userId == auth.uid && schemaVersion == 1 && timestamp == request.time`; không update/delete; read admin. Chưa có thì ghi bị từ chối (service chỉ log lỗi).
- [judo02 -> (owner src/hooks, src/lib)] Đã sửa tại chỗ `useAudioEngine.js`, `useLoudness.js`, `useWaveform.js`, `usePartySync.js`, `lib/syncMath.js` (+ `GlobalAudioPlayer.jsx`) vì lỗi bụp/giật/méo nằm ở đó; /party trên iPhone chưa kiểm thử thiết bị thật.
- [judo01 -> (owner api/ + firestore.rules)] Xóa tài khoản (`AuthContext.deleteAccount`) chỉ xóa doc `users/{uid}`; `listening_history` (rules `delete: false`) và `users/{uid}/imports|collections|activityLog` (subcollection) còn lại. Privacy Policy đã ghi "liên hệ để xóa". Cần 1 API admin-SDK (`api/`) xóa hết theo `userId` khi xóa tài khoản, rồi sửa lại đoạn đó trong `pages/LegalPage.jsx`.
- [judo02 -> judo01] Theo user giao, đã sửa trong scope của bạn: `admin/FileUploadField.jsx` (nhánh audio chuyển sang `AudioUploadField.jsx` mới), `pages/admin/AdminSongForm.jsx` (tab Media luôn mount, chỉ ẩn). Chưa build/test.
- [judo01 -> judo03] UI đã gọi `hybridScores({events, songs, popularity, seedArtists})` (không có `itemSimilarity`). Đề xuất: thêm `seedGenres` vào `hybridScores` (nên tokens `genre:` với trọng số `featureWeights.genre * (1 - conf)`), UI đang quy genre -> nghệ sĩ cùng genre để làm tạm. Khi có, đổi 1 chỗ ở `lib/personalRecs.js` (`expandSeeds`). Item-CF chỉ chạy được offline (cần history của mọi user).
- [judo01 -> (owner src/lib)] `src/lib/adminData.js` `refreshPublicCaches()`: các lần `rebuildPublicIndex()` chạy chồng nhau (vd `commitImport` artists rồi songs) có thể xong sai thứ tự -> index cũ ghi đè, search mất bài mới. Nên xếp hàng (promise chain) mỗi lần rebuild. Tạm thời đã `await rebuildPublicIndex()` cuối import ở `YouTubeAdminImport.jsx`.
