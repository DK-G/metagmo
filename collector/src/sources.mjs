// 取得元の一覧。載せる条件は「ログインも細工もなしに、普通に開いた画面でコメントが読める」こと（2026-12-12 Kira）。
// ログインが要る（ニコニコ漫画）・断りの応答が返る・CAPTCHA が出る取得元は「技術的に可能」に数えない。
//
// 取得元の形:
//   termsUrl / termsMarker        規約のページと、確かめた版の目印。目印が消えたら（改定の可能性）その取得元を止める。
//   listEpisodes(page, work, ua)  話の一覧が取れる取得元（mgpk・mangapark）
//   readMeta(page) ＋ prevUrl/nextUrl か step(page, "prev"|"next")   隣の話をたどる取得元（webry・mangaone）
//   readComments(page, limits)    開いている話のコメントを読む → { comments, commentTotal, clicks, buttonLeft }
//
// コミックDAYS（規約 11 条で自動の収集とテキストマイニングを名指しで禁止）と少年ジャンプ＋（13 条で個人利用以外を禁止）は
// 対象に入れない（2026-12-13 Kira 決定。spec.md D-025）。

import { webry } from "./gigaviewer.mjs";
import { mangaone } from "./mangaone.mjs";
import { mangapark } from "./mangapark.mjs";
import { mgpk } from "./mgpk.mjs";

export const SOURCES = { webry, mgpk, mangaone, mangapark };
