// Chỉ làm một việc: tạo app rồi mở cổng.
import { createApp } from "./app.js";

const port = process.env.PORT || 3000;

createApp().listen(port, (error) => {
    if (error) throw error; // ví dụ: cổng đang bị chương trình khác dùng
    console.log(`http://localhost:${port}`);
});
