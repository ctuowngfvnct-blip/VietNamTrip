// Chỉ làm một việc: tạo app rồi mở cổng.
import { createApp } from "./app.js";
import { createLogger } from "../VietNamTrip.Core/logger.js";

const log = createLogger("api");
const port = process.env.PORT || 3000;

createApp().listen(port, (error) => {
    if (error) throw error; // ví dụ: cổng đang bị chương trình khác dùng
    log.info("server.listening", { port, url: `http://localhost:${port}` });
});
