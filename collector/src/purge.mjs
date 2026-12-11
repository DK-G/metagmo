// 取得元 1 つ分を全部消す（連絡・規約の改訂・遮断があった時。12-05 の決定と同じ扱い）。
// 使い方: node src/purge.mjs <source>   例: node src/purge.mjs webry

import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, openDb } from "./db.mjs";

const source = process.argv[2];
if (!source) {
  console.error("消す取得元を指定してください（例: node src/purge.mjs webry）");
  process.exit(1);
}
const dir = dataDir();
const db = openDb(dir);
const c = db.prepare("DELETE FROM comments WHERE source = ?").run(source).changes;
const e = db.prepare("DELETE FROM episodes WHERE source = ?").run(source).changes;
db.exec("VACUUM");
const line = `${new Date().toISOString()} purge ${source}: コメント ${c} 件・話 ${e} 件を消した`;
appendFileSync(join(dir, "collect.log"), line + "\n");
console.log(line);
console.log("targets.json からもこの取得元の作品を外してください（残すと次の夜にまた読みます）。");
