// いつ・どれだけ読むかの決まり（ブラウザを使わない純粋な関数。test/policy.test.mjs）。
// 「本家に怒られない形」（2026-12-11 Kira）: 人が読むのと同じ速さで、同じ話を何度も読まない。

const DAY = 24 * 60 * 60 * 1000;

/** 1 回の実行の既定値。targets.json の limits で上書きできる。 */
export const DEFAULT_LIMITS = {
  /** 1 回の実行で開く話のページの上限（全取得元の合計）。 */
  maxPagesPerRun: 60,
  /** 話のページを開く間隔（ミリ秒）。この上に 0〜jitterMs の揺らぎを足す。 */
  pageDelayMs: 6000,
  jitterMs: 4000,
  /** 「もっと見る」を押す間隔（ミリ秒）。 */
  clickDelayMs: 1500,
  /** 1 話で「もっと見る」を押す回数の上限。 */
  maxClicksPerEpisode: 250,
  /** 1 話で読むコメントの上限。取得元ごとの maxComments があればそちら。 */
  maxComments: 2000,
};

/**
 * この話のコメントを（もう一度）読むか。コメントは公開直後に多く付き、だんだん止まる。
 * - 読んだことが無い → 読む
 * - 公開から 30 日以内 → 前に読んでから 6 日たっていれば読む
 * - 公開から 120 日以内 → 前に読んでから 30 日たっていれば読む
 * - それより古い → 読まない（一度読めば足りる）
 */
export function needsFetch(publishedAt, fetchedAt, now) {
  if (!fetchedAt) return true;
  const age = now - Date.parse(publishedAt);
  const since = now - Date.parse(fetchedAt);
  if (age <= 30 * DAY) return since >= 6 * DAY;
  if (age <= 120 * DAY) return since >= 30 * DAY;
  return false;
}

/**
 * 本番の話（D-034）を読む日: 最初に出た日の翌日・8 日目・15 日目（2026-12-16 Kira）。
 * 手元の 約 9.5 万件で、付いたコメントは 1 日目まで 38%・8 日目まで 63%・15 日目まで 81%（7〜8・14〜15 日目に波）。
 */
export const SITE_READ_DAYS = [1, 8, 15];

/**
 * 本番の話を今読むか。いちばん最近に来た読む日（SITE_READ_DAYS）より後にまだ読んでいなければ読む。
 * 晩を 1 つ飛ばしても次の晩に読む。15 日目の後に読んだ話は、もう読まない。
 */
export function siteReadDue(publishedAt, fetchedAt, now) {
  const pub = Date.parse(publishedAt);
  let slot = null;
  for (const d of SITE_READ_DAYS) if (now - pub >= d * DAY) slot = d;
  if (slot === null) return false;
  return !fetchedAt || Date.parse(fetchedAt) < pub + slot * DAY;
}

/** 前の話をたどる範囲か（公開が backfillDays 日より前の話はたどらない）。 */
export function withinBackfill(publishedAt, now, backfillDays) {
  return now - Date.parse(publishedAt) <= backfillDays * DAY;
}

/** 「コメントを書く(102)」のような文字列から数を取る。無ければ null。 */
export function parseCount(text) {
  const m = /\((\d[\d,]*)\)/.exec(text ?? "");
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

/** "2026/12/07" → "2026-12-07"。形が違えば null。 */
export function normalizeDate(text) {
  const m = /(20\d\d)[/.\-年](\d{1,2})[/.\-月](\d{1,2})/.exec(text ?? "");
  if (!m) return null;
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

/** 「( 103 )本文」の先頭の番号を外す。番号と本文を返す。 */
export function splitNumbered(text) {
  const m = /^\s*\(\s*(\d+)\s*\)\s*/.exec(text ?? "");
  if (!m) return { seq: null, body: (text ?? "").trim() };
  return { seq: Number(m[1]), body: text.slice(m[0].length).trim() };
}

/** ページを開いたときの状態が「止めるべき」か（読まれたくないという合図）。 */
export function shouldStopOnStatus(status) {
  return status === 401 || status === 403 || status === 429 || status >= 500;
}

/** 「985日前」「3時間前」のような相対の日時を YYYY-MM-DD（日本の日付）にする。読めなければ null。 */
export function relativeDate(text, now) {
  const m = /(\d+)\s*(秒|分|時間|日|週間|か月|ヶ月|カ月|年)前/.exec(text ?? "");
  const unit = m && { 秒: 1000, 分: 60e3, 時間: 3600e3, 日: DAY, 週間: 7 * DAY, か月: 30 * DAY, ヶ月: 30 * DAY, カ月: 30 * DAY, 年: 365 * DAY }[m[2]];
  if (!unit && !/たった今|今日/.test(text ?? "")) return null;
  const at = now - (unit ? Number(m[1]) * unit : 0);
  return new Date(at + 9 * 3600e3).toISOString().slice(0, 10);
}

/** "2026/12/11"（日本の日付）→ その日の 0 時の ISO 文字列。形が違えば null。 */
export function jstMidnight(text) {
  const d = normalizeDate(text);
  return d ? new Date(`${d}T00:00:00+09:00`).toISOString() : null;
}
