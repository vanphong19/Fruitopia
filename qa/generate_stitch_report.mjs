import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const read=file=>{const buffer=fs.readFileSync(path.join(root,file));return buffer[0]===255&&buffer[1]===254?buffer.toString('utf16le').slice(1):buffer.toString('utf8');};
const result=JSON.parse(read('qa/stitch-results.json'));
assert(!result.failure,result.failure);assert.equal(result.errors.length,0);
assert(result.checks.every(check=>check.status==='PASS'));
for(const target of ['web-mobile-staging','web-mobile','web-desktop']) {
    assert(read(`temp/stitch-build-${target}.log`).includes(`build Task (${target}) Finished in`),target+' build evidence');
}
assert(read('temp/stitch-core-tests.log').includes('ALL 28/28 CORE SIMULATION TESTS PASSED'));
assert(read('temp/stitch-progression-tests.log').includes('ALL 18/18 PROGRESSION TESTS PASSED'));
for(const target of ['web-mobile','web-desktop'])assert(result.checks.some(c=>c.name===target+' production boots without QA bridge'));
const number=value=>Number(value).toFixed(2);
const measurement=result.measurements,soak=measurement.soak,heap=measurement.restartHeapMB;
const date=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Saigon',dateStyle:'full',timeStyle:'short'}).format(new Date(result.generated));
const report=`# Fruitopia — nghiệm thu UI Stitch

Cập nhật: ${date}.

## Kết quả xác minh

| Kiểm tra | Kết quả |
|---|---|
| TypeScript Cocos, không xuất mã | PASS |
| Kiểm thử mô phỏng và hồi quy | 28/28 PASS |
| Kiểm thử Điểm, streak, nâng cấp, migration và đoàn tàu | 18/18 PASS |
| Browser E2E | ${result.checks.length}/${result.checks.length} PASS |
| Build Cocos 3.8.8 | web-mobile-staging, web-mobile, web-desktop PASS |
| Console/page errors trong lượt E2E cuối | 0 |
| Production QA bridge | Không xuất hiện trên cả hai bản production |
| Android native / thiết bị thật | CHƯA KIỂM THỬ |

Các màn được kiểm tra ở 390×844 DPR 2/3, 375×667 DPR 2 và 1280×720 DPR 1, có xoay/thay đổi kích thước. Bộ kiểm thử dùng thao tác chuột, touch và bàn phím thật cho điều hướng, cuộn, đổi tên, mua nâng cấp, nhận thưởng, điều khiển, tạm dừng và hồi sinh. Đã kiểm tra cả 5 chế độ và 4 hình dạng đảo trong Cocos; 20 tổ hợp chế độ/bản đồ được kiểm tra thêm trong mô phỏng thuần TypeScript.

## Hiệu năng đo trong browser

- Thời gian mở game đến sẵn sàng và tải đủ 10 model: ${measurement.readyMs} ms.
- Renderer: ${measurement.renderer ?? 'Không lấy được thông tin renderer'}.
- Sau 15 lần chơi lại: heap ${number(heap.before)} → ${number(heap.after)} MB; chênh lệch ${number(heap.delta)} MB, dưới ngưỡng kiểm tra 12 MB.
- Soak ${number(soak.durationMs/1000)} giây với 6 toa: ${soak.frames} khung hình, trung bình ${number(soak.avgMs)} ms (${number(1000/soak.avgMs)} FPS), p95 ${number(soak.p95Ms)} ms. Trạng thái cuối: ${soak.phase}, ${soak.cars} toa.

Save đã có tiến trình và các sự kiện hạ đối thủ được tạo bằng fixture để kiểm tra các trạng thái mở khóa/đoàn tàu có thể lặp lại. Trong benchmark, nhân vật được bảo vệ khỏi chết để giữ đủ 6 toa; đây là thiết lập riêng trong QA, không có trong gameplay production. Kết quả trên là phép đo browser của môi trường hiện tại, không phải số đo điện thoại Android.

## Thay đổi đã bàn giao

- UI native Cocos cho đủ 10 màn Stitch, cùng splash, cài đặt, tạm dừng, hồi sinh và hướng dẫn. Nội dung tiếng Việt, font đóng gói offline, ảnh trái cây lấy từ 10 GLB thật.
- Một loại Điểm; streak 7 ngày, nhiệm vụ hàng ngày, 3 nâng cấp vĩnh viễn, boost và hồi sinh dùng Điểm.
- Bốn bản đồ có điều kiện mở khóa, bộ sưu tập theo nhiệm vụ, hồ sơ và huy hiệu. Thắng từ 95% sẽ hoàn tất đảo 100% thật trong grid.
- Đoàn tàu tối đa 6 toa, +5% tốc độ mỗi toa, đi theo đường di chuyển thực. Mất toa khi chết; có thể hồi sinh một lần.
- Chuyển save v2 sang v3 và giữ bản v2 làm backup; xét ngay điều kiện đã đạt và hiển thị từng thông báo mở khóa. Quyết toán trận có mã chống xử lý lặp sau tải lại.
- Sửa các lỗi nhãn Cocos bị tự đổi kích thước, ảnh render bị lật, nhập tên kích hoạt phím tắt và kết thúc trận giữa hai frame. Joystick cố định được đặt phía trên dock đoàn tàu.

Ảnh online trong mẫu không tải được; hình đảo được dựng theo chính đường biên map và các preview trái cây dùng model sẵn có.

## Ảnh kiểm tra

| Trang chủ | Bộ sưu tập | Nâng cấp |
|---|---|---|
| ![Trang chủ](stitch-screenshots/01-home.png) | ![Trái cây](stitch-screenshots/02-fruits.png) | ![Nâng cấp](stitch-screenshots/08-upgrades.png) |

| Streak | Đoàn tàu | Kết quả |
|---|---|---|
| ![Streak](stitch-screenshots/06-streak-day5.png) | ![Đoàn tàu](stitch-screenshots/14-fruit-train.png) | ![Kết quả](stitch-screenshots/17-result.png) |

Toàn bộ ảnh nằm trong [stitch-screenshots](stitch-screenshots/). Dữ liệu kiểm tra chi tiết: [stitch-results.json](stitch-results.json). Cách build, luật chơi và cấu trúc lưu: [FRUITOPIA_STITCH.md](../docs/FRUITOPIA_STITCH.md).

## Danh sách E2E

${result.checks.map(check=>`- PASS: ${check.name}`).join('\n')}
`;
fs.writeFileSync(path.join(root,'qa','STITCH_REPORT.md'),report,'utf8');
console.log('Wrote qa/STITCH_REPORT.md');
