// コメントごとの分類（2026-12-13 Kira「毎晩の収集に分類も加える」「分類は Claude の定期実行」「本番へは例外を足して自動で」）。
//
// 流れ:
//   夕方  Claude の定期実行が pending.mjs で未分類のコメントを書き出し、読んで分け、label.mjs で手元に記録する。
//   03:23 Windows のタスクが publish.mjs で、記録した分類を本番の「本家の票」に入れ（node から wrangler）、続けて収集する。
//
// 決まり（D-028）: 1 コメント = 1 票。批判も選り分けずに数え、ほかに当たらない感想は「その他」。
//   数えないのは作品と関係のない宣伝と、意味の取れないものだけ（tag = "none"。票にしないが、読んだ件数には入る）。
// その話だけのタグ（D-029・2026-12-13 Kira「特徴的で似たような言い回しは例外としてそのまま丸める」）:
//   同じ点を言うコメントが 10 件以上かつ読んだ件数の 1 割以上あれば、固定の 13 タグとは別に、その話にだけタグを作ってよい（1 話 2 つまで）。
//   名前はこちらの言葉で短く（20 字以内）。使ってよい名前は episode-tags.json に先に書く（episode-tag.mjs）。
// 本番の票の id はコメントから決める（"mc-<取得元>-<コメントの id>"）。二度流しても増えず、コメント 1 件の取り下げでその票だけ消せる。
// 本番の話のページには、収集した時刻とその時のコメント件数をファクトとして置く（"mf-<取得元>-<話>"。Kira 12-13「実数以上に多く見えないように」）。

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** Worker の TAG_VOCAB（apps/worker/src/manga.ts）と同じ。test/labels.test.mjs で突き合わせる。 */
export const TAGS = [
  "神回",
  "熱い展開",
  "泣ける",
  "笑える",
  "尊い",
  "意外な展開",
  "不穏",
  "作画がすごい",
  "次が気になる",
  "展開が遅い",
  "設定に無理がある",
  "ありきたり",
  "その他",
];
/** 票にしない分類。 */
export const NONE = "none";
/** 分類の仕組みを入れる前に、件数だけで本番へ入れた分（2026-12-13 の 3,033 件）。どのタグかはコメントごとには残っていない。 */
export const COUNTED_ONLY = "(集計のみ)";
/** 本番の vote_imports.model に書く読み手の名前（ページの出どころの一文に出る）。 */
export const READER = "Claude（定期実行）";
/** その話だけのタグの決まり。 */
export const EPISODE_TAG_MAX_LEN = 20;
export const EPISODE_TAGS_PER_EPISODE = 2;
/** ファクトの文に出す取得元の名前。 */
const SOURCE_NAMES = { mgpk: "マガポケ", webry: "サンデーうぇぶり", mangaone: "マンガワン", mangapark: "マンガPark" };

/** 画面に出るコメントの上限がある取得元（いいねの多い順。2027-01-02 に 8 話で確認: 100 件を超える話はどれも 100 件で終わる）。 */
const SHOWN_MAX = { webry: 100 };

/** 話のページの中の、コメント欄の位置（Worker の commentAnchor と同じ。test/labels.test.mjs で突き合わせる）。 */
export const commentAnchor = (source) => (source === "webry" ? "#episode-comment" : "#comment");

export function ensureLabels(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS labels (
      source TEXT NOT NULL,
      comment_id TEXT NOT NULL,
      episode_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      labeled_at TEXT NOT NULL,
      imported_at TEXT,
      removed_at TEXT,
      PRIMARY KEY (source, comment_id)
    );
    CREATE INDEX IF NOT EXISTS idx_labels_episode ON labels(source, episode_id);
    CREATE TABLE IF NOT EXISTS rebuilds (
      source TEXT NOT NULL,
      episode_id TEXT NOT NULL,
      requested_at TEXT NOT NULL,
      PRIMARY KEY (source, episode_id)
    );
  `);
}

export const voteId = (source, commentId) => `mc-${source}-${commentId}`;
export const importId = (source, episodeId) => `mi-${source}-${episodeId}`;
export const factId = (source, episodeId) => `mf-${source}-${episodeId}`;
/** その話だけのタグの id。名前から決める（同じ名前なら同じ id）。 */
export function episodeTagId(source, episodeId, name) {
  let h = 0x811c9dc5;
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0;
  return `mt-${source}-${episodeId}-${h.toString(16).padStart(8, "0")}`;
}

/** episode-tags.json（{ "<取得元>:<話>": ["名前", ...] }）を読む。無ければ空。 */
export function loadEpisodeTags(dir) {
  const file = join(dir, "episode-tags.json");
  if (!existsSync(file)) return new Map();
  const raw = JSON.parse(readFileSync(file, "utf8"));
  return new Map(Object.entries(raw).filter(([k]) => !k.startsWith("_")));
}

/** その話だけのタグを足す。決まりに合わなければ理由を投げる。 */
export function addEpisodeTag(dir, source, episodeId, name) {
  const file = join(dir, "episode-tags.json");
  const raw = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { _note: "その話だけのタグ（D-029）。node src/episode-tag.mjs で足す" };
  const key = `${source}:${episodeId}`;
  const list = raw[key] ?? [];
  const n = name.trim();
  if (!n) throw new Error("名前が空");
  if ([...n].length > EPISODE_TAG_MAX_LEN) throw new Error(`名前は ${EPISODE_TAG_MAX_LEN} 字まで`);
  if (TAGS.includes(n) || n === NONE || n === COUNTED_ONLY) throw new Error("固定のタグと同じ名前は使えない");
  if (list.includes(n)) return false;
  if (list.length >= EPISODE_TAGS_PER_EPISODE) throw new Error(`その話だけのタグは 1 話 ${EPISODE_TAGS_PER_EPISODE} つまで（今: ${list.join("・")}）`);
  raw[key] = [...list, n];
  writeFileSync(file, JSON.stringify(raw, null, 1));
  return true;
}

/**
 * 1 話で票にするコメントの上限。暴走を防ぐ安全弁で、ふだんは全部が票になる（D-042・2026-12-30。それまでは D-034 の 50 件）。
 * 超えた時はいいねの多い順。取得元ごとの読む上限（mgpk.mjs の maxComments）とそろえる。
 */
export const LABELS_PER_EPISODE = 2000;
/**
 * この日時より後に最初に出た話から、1 話の上限（LABELS_PER_EPISODE）を当てる（2026-12-15 日本時間 0 時）。
 * それより前の話（D-028 で集めた分を全部分けた 15 話。いちばん新しいのが 12-12 に出た話）は今の票のまま残し、選び直さない。
 * 2026-12-17 に 12-16 から 1 日早めた（Kira「12-15 に出た話にも感想を入れて」。Worker の BACKFILL_FROM と同じ時刻）。
 */
export const CAP_FROM = "2026-12-14T15:00:00.000Z";
/** 上限を当てる話か。siteEpisode: { source, episode_id, published_at? }（published_at が無ければ当てない）。 */
export const capped = (e) => typeof e.published_at === "string" && e.published_at >= CAP_FROM;

/** 上限を当てる話の、いいねの多い順に上限までのコメントの id。当てない話は null。 */
export function keptComments(db, e) {
  if (!capped(e)) return null;
  const rows = db
    .prepare("SELECT comment_id FROM comments WHERE source = ? AND episode_id = ? ORDER BY likes DESC, comment_id LIMIT ?")
    .all(e.source, e.episode_id, LABELS_PER_EPISODE);
  return new Set(rows.map((r) => r.comment_id));
}

/**
 * 本番にある話（site-episodes.json の中身）のうち、まだ分類していないコメント。いいねの多い順。
 * siteEpisodes: [{ source, episode_id, published_at? }]。取り下げたコメントは手元から消えているので出てこない。
 * 上限を当てる話（capped）は、上限までのうちの未分類だけ（読み直しで上位に入った分もここで出る）。
 */
export function pendingComments(db, siteEpisodes, limit = Infinity) {
  ensureLabels(db);
  const out = [];
  const stmt = db.prepare(
    `SELECT c.source, c.comment_id, c.episode_id, c.body, c.likes FROM comments c
      LEFT JOIN labels l ON l.source = c.source AND l.comment_id = c.comment_id
      WHERE c.source = ? AND c.episode_id = ? AND l.comment_id IS NULL
      ORDER BY c.likes DESC, c.comment_id`,
  );
  for (const e of siteEpisodes) {
    const kept = keptComments(db, e);
    for (const row of stmt.all(e.source, e.episode_id)) {
      if (kept && !kept.has(row.comment_id)) continue;
      if (out.length >= limit) return out;
      out.push(row);
    }
  }
  return out;
}

/**
 * Claude が書いた分類（1 行 = "<コメントの id>\t<タグ>"）を読む。知らないタグ・知らない id・重複は理由つきで返す。
 * known: Map<comment_id, { source, episode_id }>。episodeTags: loadEpisodeTags の結果（その話だけのタグ）。
 */
export function parseLabelLines(text, known, episodeTags = new Map()) {
  const ok = [];
  const errors = [];
  const seen = new Set();
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [id, tag, ...rest] = line.split("\t").map((s) => s.trim());
    const at = known.get(id);
    const allowed = at ? (episodeTags.get(`${at.source}:${at.episode_id}`) ?? []) : [];
    if (!id || !tag || rest.length > 0) errors.push(`${i + 1} 行目: "<id>\\t<タグ>" の形でない`);
    else if (!at) errors.push(`${i + 1} 行目: 書き出していない id ${id}`);
    else if (tag !== NONE && !TAGS.includes(tag) && !allowed.includes(tag)) errors.push(`${i + 1} 行目: 知らないタグ「${tag}」（その話だけのタグなら先に episode-tag.mjs で足す）`);
    else if (seen.has(id)) errors.push(`${i + 1} 行目: id ${id} が二度ある`);
    else {
      seen.add(id);
      ok.push({ ...at, comment_id: id, tag });
    }
  }
  return { ok, errors };
}

/** 分類を記録する。replace なら付け直し（本番へ入れ直す印に戻す）。 */
export function saveLabels(db, rows, at = new Date().toISOString(), { replace = false } = {}) {
  ensureLabels(db);
  const stmt = db.prepare(
    replace
      ? `INSERT INTO labels (source, comment_id, episode_id, tag, labeled_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (source, comment_id) DO UPDATE SET tag = excluded.tag, labeled_at = excluded.labeled_at, imported_at = NULL, removed_at = NULL`
      : `INSERT INTO labels (source, comment_id, episode_id, tag, labeled_at) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (source, comment_id) DO NOTHING`,
  );
  let n = 0;
  db.exec("BEGIN");
  try {
    for (const r of rows) n += Number(stmt.run(r.source, r.comment_id, r.episode_id, r.tag, at).changes);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  return n;
}

/** 話の本家の票を、手元の分類から入れ直す印を付ける（付け直した話・件数だけで入れた分を分け直した話）。 */
export function requestRebuild(db, source, episodeId, at = new Date().toISOString()) {
  ensureLabels(db);
  db.prepare("INSERT INTO rebuilds (source, episode_id, requested_at) VALUES (?, ?, ?) ON CONFLICT DO UPDATE SET requested_at = excluded.requested_at").run(
    source,
    episodeId,
    at,
  );
}

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** "2026-12-13T07:44:50Z" → "2026年12月13日 16時ごろ"（日本の時刻）。 */
export function jstHour(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日 ${d.getUTCHours()}時ごろ`;
}

/** ファクトの文。total は画面の件数（分からなければ null）。 */
export function factText({ source, total, read, votes, fetchedAt }) {
  const name = SOURCE_NAMES[source] ?? source;
  const when = fetchedAt ? `${jstHour(fetchedAt)}の時点で` : "";
  const shown = total === null || total === undefined ? "" : `${when}${total.toLocaleString("en-US")} 件。`;
  const max = SHOWN_MAX[source];
  const limit = max && total > max ? `ブラウザ版に出るのは、いいねの多い順に ${max} 件まで。` : "";
  return `${name}のコメント欄は${shown || `${when}読んだ分で`}${limit}そのうち ${read.toLocaleString("en-US")} 件を読み、${votes.toLocaleString("en-US")} 件を本家の感想の票にした（1 コメント = 1 票。宣伝と意味の取れないものは数えない）。`;
}

/**
 * 本番へ入れる SQL と、入れ終わったら手元に付ける印を作る。
 * siteEpisodes: [{ source, episode_id }]（本番にある話）。返り値の statements が空なら入れる物は無い。
 * - 新しい分類: 票（id はコメントから決める・INSERT OR IGNORE）。取り込みの行が無ければ作る。その話だけのタグが本番に無ければ作る。
 * - 入れ直しの印のある話: その話の本家の票をいったん全部消し、手元の分類から全部入れ直す。
 * - 取り下げで手元から消えたコメントの票: 消す（件数だけで入れた分は消せないので数だけ返す）。
 * - 話ごとに、取り込みの行の票の数・読んだ件数・総数を数え直し、収集の時刻と件数のファクトを書き直す。
 */
export function buildPublishSql(db, siteEpisodes, now = new Date().toISOString()) {
  ensureLabels(db);
  const statements = [];
  const touched = new Set();
  const marks = { imported: [], removed: [], rebuilt: [] };
  let votes = 0;
  let unremovable = 0;
  const site = new Map(siteEpisodes.map((e) => [`${e.source}\t${e.episode_id}`, e]));
  const onSite = (l) => site.has(`${l.source}\t${l.episode_id}`);
  // 1 話の上限（LABELS_PER_EPISODE）。上限を当てない話は null。
  const keptCache = new Map();
  const keptOf = (source, ep) => {
    const key = `${source}\t${ep}`;
    if (!keptCache.has(key)) keptCache.set(key, site.has(key) ? keptComments(db, site.get(key)) : null);
    return keptCache.get(key);
  };
  const inKept = (l) => {
    const kept = keptOf(l.source, l.episode_id);
    return kept === null || kept.has(l.comment_id);
  };
  const commentExists = db.prepare("SELECT 1 AS x FROM comments WHERE source = ? AND comment_id = ?");
  const episodeWhere = (source, ep) =>
    `FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
WHERE w.source_id = ${q(source)} AND e.source_episode_id = ${q(ep)} AND w.comments_blocked_at IS NULL`;
  const importOf = (source, ep) =>
    `(SELECT MIN(i.id) FROM vote_imports i JOIN manga_episodes e ON e.entity_id = i.entity_id JOIN manga_works w ON w.id = e.work_id
  WHERE w.source_id = ${q(source)} AND e.source_episode_id = ${q(ep)} AND i.source_id = w.source_id AND w.comments_blocked_at IS NULL)`;

  // 入れ直し: その話の本家の票を消して手元の分類から全部入れる。件数だけで入れた分が残っている話は、消すと戻せないので入れ直さない。
  const warnings = [];
  const countedOnly = db.prepare("SELECT COUNT(*) AS n FROM labels WHERE source = ? AND episode_id = ? AND tag = ?");
  const rebuilds = db
    .prepare("SELECT source, episode_id FROM rebuilds")
    .all()
    .filter(onSite)
    .filter((r) => {
      const n = Number(countedOnly.get(r.source, r.episode_id, COUNTED_ONLY).n);
      if (n > 0) warnings.push(`${r.source} ${r.episode_id}: 件数だけで入れた分が ${n} 件残っているので入れ直さない（先に分け直す）`);
      return n === 0;
    });
  const rebuildKeys = new Set(rebuilds.map((r) => `${r.source}\t${r.episode_id}`));
  const pre = [];
  for (const r of rebuilds) {
    touched.add(`${r.source}\t${r.episode_id}`);
    marks.rebuilt.push(r);
    pre.push(`DELETE FROM votes WHERE import_id = ${importOf(r.source, r.episode_id)};`);
  }

  // 入れる分: まだ入れていない分類と、入れ直す話の分類。上限を当てる話は上限までの分だけ。
  // 読み直しで上位から落ちて外した分類（removed_at があり、コメントは手元にある）が、また上位に戻ったら入れ直す。
  const todo = db
    .prepare("SELECT source, comment_id, episode_id, tag, imported_at, removed_at FROM labels ORDER BY source, episode_id")
    .all()
    .filter((l) => onSite(l) && inKept(l))
    .filter((l) =>
      l.removed_at === null
        ? rebuildKeys.has(`${l.source}\t${l.episode_id}`) || !l.imported_at
        : keptOf(l.source, l.episode_id) !== null && l.tag !== COUNTED_ONLY && commentExists.get(l.source, l.comment_id) !== undefined,
    );

  const newTags = new Set();
  for (const l of todo) {
    touched.add(`${l.source}\t${l.episode_id}`);
    marks.imported.push(l);
    if (l.tag === NONE) continue;
    if (l.tag === COUNTED_ONLY) continue;
    if (!TAGS.includes(l.tag) && !newTags.has(`${l.source}\t${l.episode_id}\t${l.tag}`)) {
      newTags.add(`${l.source}\t${l.episode_id}\t${l.tag}`);
      pre.push(
        `INSERT OR IGNORE INTO tags (id, entity_id, tag_text) SELECT ${q(episodeTagId(l.source, l.episode_id, l.tag))}, e.entity_id, ${q(l.tag)}
${episodeWhere(l.source, l.episode_id)};`,
      );
    }
    votes++;
    statements.push(
      `INSERT OR IGNORE INTO votes (id, tag_id, vote_type, is_bot, import_id, created_at)
SELECT ${q(voteId(l.source, l.comment_id))}, t.id, 'up', 1, i.id, ${q(now)}
FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
JOIN vote_imports i ON i.id = (SELECT MIN(id) FROM vote_imports WHERE entity_id = e.entity_id AND source_id = w.source_id)
JOIN tags t ON t.entity_id = e.entity_id AND t.tag_text = ${q(l.tag)}
WHERE w.source_id = ${q(l.source)} AND e.source_episode_id = ${q(l.episode_id)} AND w.comments_blocked_at IS NULL;`,
    );
  }

  const gone = db
    .prepare(
      `SELECT l.source, l.comment_id, l.episode_id, l.tag FROM labels l
        LEFT JOIN comments c ON c.source = l.source AND c.comment_id = l.comment_id
        WHERE c.comment_id IS NULL AND l.imported_at IS NOT NULL AND l.removed_at IS NULL`,
    )
    .all();
  for (const l of gone) {
    marks.removed.push(l);
    if (l.tag === COUNTED_ONLY) unremovable++;
    else if (l.tag !== NONE) statements.push(`DELETE FROM votes WHERE id = ${q(voteId(l.source, l.comment_id))};`);
    if (onSite(l)) touched.add(`${l.source}\t${l.episode_id}`);
  }

  // 読み直しで上限から落ちたコメントの票は外す（D-034）。分類は残し、上位に戻れば上の todo で入れ直す。
  const dropped = db
    .prepare(
      `SELECT l.source, l.comment_id, l.episode_id, l.tag FROM labels l
        JOIN comments c ON c.source = l.source AND c.comment_id = l.comment_id
        WHERE l.imported_at IS NOT NULL AND l.removed_at IS NULL AND l.tag <> ?`,
    )
    .all(COUNTED_ONLY)
    .filter((l) => onSite(l) && !inKept(l));
  for (const l of dropped) {
    marks.removed.push(l);
    if (l.tag !== NONE) statements.push(`DELETE FROM votes WHERE id = ${q(voteId(l.source, l.comment_id))};`);
    touched.add(`${l.source}\t${l.episode_id}`);
  }

  // 読んだ件数と票の数: 手元にあるコメントの分類＋件数だけで入れた分のうち手元から消えたもの（本番の票は残っている）。
  // 上限を当てる話は、上限までのうち分類した分だけを数える。
  const labelsOf = db.prepare("SELECT comment_id, tag FROM labels WHERE source = ? AND episode_id = ?");
  const counts = db.prepare(
    `SELECT COUNT(*) AS read, SUM(tag <> ?) AS votes FROM labels l
      WHERE l.source = ? AND l.episode_id = ?
        AND ((l.removed_at IS NULL AND EXISTS (SELECT 1 FROM comments c WHERE c.source = l.source AND c.comment_id = l.comment_id))
          OR (l.tag = ? AND NOT EXISTS (SELECT 1 FROM comments c WHERE c.source = l.source AND c.comment_id = l.comment_id)))`,
  );
  const epInfo = db.prepare("SELECT url, comment_total, fetched_at FROM episodes WHERE source = ? AND episode_id = ?");
  const blocks = [];
  for (const key of touched) {
    const [source, ep] = key.split("\t");
    const kept = keptOf(source, ep);
    let read;
    let voted;
    if (kept) {
      const mine = labelsOf.all(source, ep).filter((l) => kept.has(l.comment_id));
      read = mine.length;
      voted = mine.filter((l) => l.tag !== NONE).length;
    } else {
      const c = counts.get(NONE, source, ep, COUNTED_ONLY);
      read = Number(c.read);
      voted = Number(c.votes ?? 0);
    }
    const info = epInfo.get(source, ep) ?? {};
    const total = info.comment_total ?? null;
    blocks.push(
      `INSERT INTO vote_imports (id, source_id, entity_id, source_url, method, model, sample_size, total_comments, votes, fetched_at)
SELECT ${q(importId(source, ep))}, w.source_id, e.entity_id, ${q((info.url ?? "") + commentAnchor(source))}, 'manual_read', ${q(READER)}, ${read}, ${total ?? "NULL"}, 0, ${q(now)}
${episodeWhere(source, ep)} AND NOT EXISTS (SELECT 1 FROM vote_imports x WHERE x.entity_id = e.entity_id AND x.source_id = w.source_id);`,
    );
    statements.push(
      `UPDATE vote_imports SET sample_size = ${read}, total_comments = COALESCE(${total ?? "NULL"}, total_comments), fetched_at = ${q(now)},
  votes = (SELECT COUNT(*) FROM votes v WHERE v.import_id = vote_imports.id)
WHERE id = ${importOf(source, ep)};`,
      `UPDATE manga_episodes SET comments_done_at = COALESCE(comments_done_at, ${q(now)})
WHERE source_episode_id = ${q(ep)} AND work_id IN (SELECT id FROM manga_works WHERE source_id = ${q(source)} AND comments_blocked_at IS NULL);`,
      `INSERT INTO facts (id, entity_id, content, source_url, source_type, status)
SELECT ${q(factId(source, ep))}, e.entity_id, ${q(factText({ source, total, read, votes: voted, fetchedAt: info.fetched_at ?? now }))}, ${q((info.url ?? "") + commentAnchor(source))}, '一次', 'approved'
${episodeWhere(source, ep)}
ON CONFLICT (id) DO UPDATE SET content = excluded.content, source_url = excluded.source_url, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
    );
  }
  const all = statements.length || pre.length ? [...blocks, ...pre, ...statements] : [];
  return { statements: all, marks, votes, removed: marks.removed.length, unremovable, episodes: touched.size, rebuilt: marks.rebuilt.length, warnings };
}

/** 本番に入れ終わった後で、手元に印を付ける。 */
export function markPublished(db, marks, at = new Date().toISOString()) {
  // 入れた分は removed_at を消す（上位から落ちて外した分類が、上位に戻って入れ直された時）。
  const imp = db.prepare("UPDATE labels SET imported_at = ?, removed_at = NULL WHERE source = ? AND comment_id = ?");
  const rem = db.prepare("UPDATE labels SET removed_at = ? WHERE source = ? AND comment_id = ?");
  const reb = db.prepare("DELETE FROM rebuilds WHERE source = ? AND episode_id = ?");
  db.exec("BEGIN");
  try {
    for (const l of marks.imported) imp.run(at, l.source, l.comment_id);
    for (const l of marks.removed) rem.run(at, l.source, l.comment_id);
    for (const r of marks.rebuilt ?? []) reb.run(r.source, r.episode_id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
