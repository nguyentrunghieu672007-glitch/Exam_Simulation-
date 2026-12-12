# LuyệnĐề THPT — Hệ thống Quản lý Ôn tập & Thi thử Thông minh

Nền tảng ôn tập và làm đề thi thử cấp 3 / THPT Quốc Gia theo chuẩn **GDPT 2018** và quy chế chấm điểm **THPT 2025**, hỗ trợ tách lọc đề thi từ PDF/ảnh/văn bản/LaTeX, cắt hình minh họa, quản lý lớp học theo mã lớp và phòng thi trực tuyến.

---

## Tính năng chính

### 1. Phòng thi trực tuyến chuẩn THPT 2025
- **Đồng hồ đếm ngược** và tự động nộp bài khi hết giờ, lưu nháp tự động trên trình duyệt tránh mất bài làm.
- **Bảng điều hướng câu hỏi** phân nhóm rõ ràng theo 3 phần (đã làm, chưa làm, làm một phần Đúng/Sai, đánh dấu xem lại).
- **Hỗ trợ 3 dạng câu hỏi chuẩn GDPT 2018**:
  - **Phần I — Trắc nghiệm ABCD**: `0,25 điểm / câu`.
  - **Phần II — Đúng / Sai (4 ý a, b, c, d)**: Tối đa `1,0 điểm / câu` theo quy chuẩn THPT 2025:
    - Đúng 4/4 ý (sai 0 ý): **1,0 điểm**
    - Đúng 3/4 ý (sai 1 ý, trừ 0,5): **0,5 điểm**
    - Đúng 2/4 ý (sai 2 ý, trừ 0,75): **0,25 điểm**
    - Đúng 1/4 ý (sai 3 ý, trừ 0,9): **0,1 điểm**
    - Đúng 0/4 ý (sai 4 ý): **0 điểm**
  - **Phần III — Trả lời ngắn (ô 4 ký tự OMR)**: `0,5 điểm / câu`, hỗ trợ nhập số âm và dấu thập phân.
- **Hiển thị công thức toán học (KaTeX)** và **phóng to hình ảnh minh họa** ngay trong phòng thi.
- **Xem kết quả sau khi nộp bài**: Hiển thị trực tiếp trạng thái **Đúng / Sai**, điểm từng phần và **đáp án chính xác** cho từng câu.

### 2. Quản lý Lớp học & Giao đề theo lớp
- **Dành cho Giáo viên / Quản trị viên**:
  - Tạo lớp học mới kèm **mã lớp duy nhất** (tự sinh hoặc tùy chỉnh) để gửi học sinh.
  - **Duyệt yêu cầu vào lớp** từ học sinh nhập mã (hỗ trợ duyệt từng em, từ chối hoặc **Duyệt tất cả**).
  - **Thêm nhiều học sinh nhanh bằng danh sách Email**: Dán nhiều Gmail học sinh cùng lúc; khi học sinh đăng nhập bằng Google với email đó sẽ tự động được xếp vào lớp.
  - **Giao đề thi riêng cho từng lớp** từ kho đề hiện có và theo dõi **Bảng điểm lớp** chi tiết theo thang THPT 2025.
- **Dành cho Học sinh**:
  - Giao diện học sinh thuần túy (ẩn hoàn toàn các công cụ quản trị tạo/sửa đề).
  - Nhập **mã lớp học** để gửi yêu cầu tham gia lớp, xem danh sách đề thầy/cô đã giao và làm bài trực tiếp.

### 3. Studio Quản trị & Tách lọc đề thông minh (Chỉ Quản trị viên)
- **Đa dạng nguồn nhập đề**: Tải file PDF, ảnh chụp đề thi, dán ảnh trực tiếp (`Ctrl+V`), dán văn bản thô hoặc mã nguồn **LaTeX (`.tex` cấu trúc `ex_test`)**.
- **Tự động lọc nhiễu**: Loại bỏ header/footer, mã đề, số trang, tên trường và bóc tách chuẩn xác câu dẫn, 4 phương án A/B/C/D, 4 ý Đúng/Sai, câu trả lời ngắn.
- **Xử lý hình ảnh linh hoạt**: Tự động nhận diện và cắt vùng hình minh họa từ trang đề, hỗ trợ công cụ cắt ảnh thủ công, xóa trang ảnh đã nạp và dán trực tiếp hình ảnh vào từng câu hỏi.
- **Bộ nạp bảng đáp án**: Nhập nhanh đáp án bằng văn bản, ảnh chụp bảng đáp án hoặc dán trực tiếp từ clipboard.

### 4. Ôn tập câu sai & Lịch sử làm bài
- **Ngân hàng câu sai**: Tự động ghi nhận các câu làm sai hoặc chưa trọn điểm; cho phép xem đáp án chính xác, đánh dấu đã nắm vững hoặc tạo nhanh đề luyện tập lại các câu sai.
- **Lịch sử thi**: Lưu trữ điểm tổng, điểm từng phần I/II/III, thời gian làm bài và ngày thi.

---

## Phân quyền người dùng

- **Quản trị viên / Giáo viên**: Toàn quyền truy cập **Quản trị đề**, tạo và quản lý **Lớp học**, duyệt học sinh, thêm danh sách email, giao đề và xem bảng điểm lớp.
- **Học sinh**: Chỉ nhìn thấy các mục **Kho đề thi**, **Lớp học**, **Ôn tập sai** và **Lịch sử thi**.

---

## Công nghệ sử dụng

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide React, KaTeX, PDF.js (`pdfjs-dist`)
- **Backend**: Node.js, Express (`server.ts`), Vite
- **AI OCR & Vision**: `@google/genai` (xử lý số hóa đề thi, định vị vùng hình ảnh và đọc bảng đáp án)
- **Cơ sở dữ liệu & Xác thực**: Firebase Authentication (Google Sign-In) & Cloud Firestore với bộ Security Rules phân quyền chặt chẽ

---

## Cấu trúc thư mục chính

```text
├── server.ts                         # Express server + API tách lọc đề, cắt hình, nạp đáp án
├── firestore.rules                   # Luật bảo mật Firestore cho đề thi, lớp học và người dùng
├── firebase-blueprint.json           # Lược đồ dữ liệu các collection Firestore
├── src/
│   ├── App.tsx                       # Điều hướng chính và phân quyền giao diện học sinh/admin
│   ├── firebase.ts                   # Khởi tạo Firebase Auth & Firestore
│   ├── types/exam.ts                 # Kiểu dữ liệu Đề thi, Câu hỏi, Lớp học, Bảng điểm
│   ├── utils/examParser.ts           # Chấm điểm THPT 2025, parser văn bản/LaTeX/đáp án, cắt ảnh
│   ├── services/firestoreService.ts  # Tương tác Firestore (đề thi, lớp học, bài làm, câu sai)
│   ├── data/sampleExams.ts           # Bộ đề thi mẫu chuẩn cấu trúc 3 phần
│   └── components/
│       ├── ExamRoom.tsx              # Giao diện phòng thi trực tuyến & chấm điểm THPT 2025
│       ├── ClassroomsView.tsx        # Quản lý lớp học (GV) và tham gia/làm bài theo lớp (HS)
│       ├── AdminExamStudio.tsx       # Công cụ tải đề, tách lọc câu hỏi, nạp đáp án
│       ├── FigureCropModal.tsx       # Công cụ cắt hình minh họa thủ công
│       ├── RevisionAndHistory.tsx    # Sổ ôn tập câu sai và lịch sử làm bài
│       └── MathText.tsx              # Hiển thị công thức toán học LaTeX bằng KaTeX
```

---

## Cài đặt & Chạy ứng dụng

### 1. Cài đặt thư viện
```bash
npm install
```

### 2. Cấu hình biến môi trường
Tạo file `.env` dựa trên `.env.example`:
```env
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
APP_URL="http://localhost:3000"
```

### 3. Khởi chạy môi trường phát triển
```bash
npm run dev
```
Ứng dụng chạy tại địa chỉ `http://localhost:3000`.

### 4. Kiểm tra kiểu dữ liệu và Build
```bash
npm run lint
npm run build
```
