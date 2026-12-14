import { copyFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL("../node_modules/fornac/dist/scripts/fornac.js", import.meta.url));
const targetDir = fileURLToPath(new URL("../public/vendor/", import.meta.url));
await mkdir(targetDir, { recursive: true });
await copyFile(source, fileURLToPath(new URL("../public/vendor/fornac.js", import.meta.url)));
await copyFile(
  fileURLToPath(new URL("../node_modules/fornac/LICENSE", import.meta.url)),
  fileURLToPath(new URL("../public/vendor/LICENSE-fornac.txt", import.meta.url)),
);
await copyFile(
  fileURLToPath(new URL("../node_modules/d3/LICENSE", import.meta.url)),
  fileURLToPath(new URL("../public/vendor/LICENSE-d3.txt", import.meta.url)),
);
