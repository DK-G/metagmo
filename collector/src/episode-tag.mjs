// その話だけのタグ（D-029）を足す・見る。
// 使い方: node src/episode-tag.mjs add <取得元> <話の番号> <名前>   /   node src/episode-tag.mjs list
// 決まり: 同じ点を言うコメントが 10 件以上かつ読んだ件数の 1 割以上ある時だけ。1 話 2 つまで。名前はこちらの言葉で 20 字以内
// （コメントをそのまま写さない・良し悪しを含めない）。件数の条件は分類する側（Claude）が数えて判断する。ここでは形だけ確かめる。

import { dataDir } from "./db.mjs";
import { addEpisodeTag, loadEpisodeTags } from "./labels.mjs";

const [cmd, source, episodeId, ...rest] = process.argv.slice(2);
const dir = dataDir();
if (cmd === "add" && source && episodeId && rest.length) {
  try {
    const added = addEpisodeTag(dir, source, episodeId, rest.join(" "));
    console.log(added ? `足した: ${source} ${episodeId}「${rest.join(" ")}」` : "もうある");
  } catch (e) {
    console.error(`足さなかった: ${e.message}`);
    process.exit(1);
  }
} else if (cmd === "list") {
  for (const [k, v] of loadEpisodeTags(dir)) console.log(`${k}\t${v.join("・")}`);
} else {
  console.error("使い方: node src/episode-tag.mjs add <取得元> <話の番号> <名前> | list");
  process.exit(2);
}
