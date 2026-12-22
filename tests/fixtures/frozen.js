// Dữ liệu chụp lại ngày 22/12/2026. Test nào kiểm một con số cụ thể (thiếu tiền thì từ chối, cắt đúng mấy điểm...)
// thì đọc bản này, để data/ thật được bổ sung thoải mái mà test không gãy theo.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadDataStore } from "../../src/VietNamTrip.Api/dataStore.js";
import { createRepositories } from "../../src/VietNamTrip.Core/repository.js";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "data-2026-12");
export const frozenRepositories = () => createRepositories(dir);
export const frozenStore = () => loadDataStore(dir);
