# Flow Batch Extension

Browser extension cho Edge / Chrome — automate batch generations trên Google Flow.

## Vì sao extension thay vì Playwright

Flow's editor (custom React contenteditable) reject events từ Playwright/CDP dù `isTrusted=true`. Extension chạy trong **MAIN world** với access trực tiếp vào React fiber → gọi `props.onInput` handler trực tiếp → bypass mọi event-source check.

## Cài đặt

### Edge
1. Mở `edge://extensions`
2. Bật **Developer mode** (góc dưới trái)
3. Click **Load unpacked**
4. Chọn thư mục `C:\project ads\flow_extension`
5. Extension "Flow Batch — POD Listing" xuất hiện trong toolbar

### Chrome
1. Mở `chrome://extensions`
2. Bật **Developer mode** (góc trên phải)
3. Click **Load unpacked** → chọn folder

## Sử dụng

1. Mở tab `https://labs.google/flow` — login Google account
2. Click icon extension (góc trên phải)
3. Upload 1 ảnh **sản phẩm** + N ảnh **listing**
4. Click **Start Batch**
5. Extension tự:
   - Click "+ Dự án mới"
   - Upload tất cả ảnh (1 product + N listings)
   - Đợi upload xong (poll % indicator)
   - Với mỗi listing:
     - Click "+" → search picker → product → "Thêm vào câu lệnh"
     - Click "+" → search picker → listing → "Thêm vào câu lệnh"
     - Type prompt "Thay sản phẩm ở ảnh 1 vào sản phẩm ở ảnh 2" qua **React fiber direct call**
     - Click submit button
6. Progress hiển thị live trong popup
7. Sau khi xong, seller tự tải kết quả từ Flow

## Kiến trúc 3 layers

```
popup.html/js  (popup context)
   ↕ chrome.tabs.sendMessage
bridge.js      (content script, ISOLATED world)
   ↕ window.postMessage
content.js     (content script, MAIN world)
   ↕ direct DOM + React fiber access
Flow page
```

**Tại sao 3 layers?**
- `content.js` cần `world: MAIN` để access React fiber (đọc `__reactProps$`, gọi `props.onInput` trực tiếp)
- Nhưng MAIN world không có access `chrome.runtime` / `chrome.tabs` API
- → `bridge.js` chạy ISOLATED world làm trung gian: nhận từ popup qua chrome API, forward sang content.js qua `window.postMessage`

## Workflow nội bộ (content.js)

| Bước | Cách làm |
|---|---|
| Find prompt | Bottom-most `[role="textbox"][contenteditable="true"]` |
| Find +/submit buttons | Walk UP từ prompt → ancestor có ≥2 button → filter theo material icon ligature trong textContent |
| Find dialog | `[role="dialog"]` lớn nhất |
| Upload | `DataTransfer + input.files = dt.files + dispatch 'change'` |
| Type prompt | Set textContent + **gọi `props.onInput()` qua React fiber** + dispatch real InputEvent |
| Pick file | Search input trong dialog → type filename → click row match text → click "Thêm vào câu lệnh" |
| Submit | Click button có icon `arrow_forward` |
| Wait upload | Poll element `^\d{1,3}%$` text disappear |

## Workflow cho seller (workflow thực tế)

Tunnel hệ thống cũ giờ không cần — mỗi seller cài extension trực tiếp:

1. Seller mở Edge profile của mình (đã login Flow)
2. Click extension icon → upload ảnh → Run
3. Đợi → tự xem kết quả ở Flow project, download

3 sellers = 3 instances Edge song song không xung đột vì mỗi user có profile riêng.

## Debug

Mở DevTools (F12) trên tab Flow → Console — content script log `[FlowBatch] ...` tại mỗi step.

Nếu fail ở selector nào (e.g. "submit_button_not_found"), inspect element thực tế + update tương ứng trong `content.js`.

## Files

| File | Vai trò |
|---|---|
| `manifest.json` | MV3 manifest |
| `popup.html` / `popup.js` | UI upload + Run button |
| `bridge.js` | ISOLATED world bridge giữa popup ↔ MAIN world |
| `content.js` | MAIN world automation logic (React fiber access) |
| `background.js` | Service worker placeholder |
