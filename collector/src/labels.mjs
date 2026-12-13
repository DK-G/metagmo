// コメントごとの分類（2026-12-13 Kira「毎晩の収集に分類も加える」「分類は Claude の定期実行」「本番へは例外を足して自動で」）。
//
// 流れ:
//   夕方  Claude の定期実行が pending.mjs で未分類のコメントを書き出し、読んで 13 タグに分け、label.mjs で手元に記録する。
//   03:23 Windows のタスクが publish.mjs で、記録した分類を本番の「本家の票」に入れ（node から wrangler）、続けて収集する。
//
// 決まり（D-028）: 1 コメント = 1 票。批判も選り分けずに数え、ほかに当たらない感想は「その他」。
//   数えないのは作品と関係のない宣伝と、意味の取れないものだけ（tag = "none"。票にしないが、読んだ件数には入る）。
// 本番の票の id はコメントから決める（"mc-<取得元>-<コメントの id>"）。二度流しても増えず、コメント 1 件の取り下げでその票だけ消せる。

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
  `);
}

export const voteId = (source, commentId) => `mc-${source}-${commentId}`;
export const importId = (source, episodeId) => `mi-${source}-${episodeId}`;

/**
 * 本番にある話（site-episodes.json の中身）のうち、まだ分類していないコメント。いいねの多い順。
 * siteEpisodes: [{ source, episode_id }]。取り下げたコメントは手元から消えているので出てこない。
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
    for (const row of stmt.all(e.source, e.episode_id)) {
      if (out.length >= limit) return out;
      out.push(row);
    }
  }
  return out;
}

/**
 * Claude が書いた分類（1 行 = "<コメントの id>\t<タグ>"）を読む。知らないタグ・知らない id・重複は理由つきで返す。
 * known: Map<comment_id, { source, episode_id }>（書き出した未分類のコメント）。
 */
export function parseLabelLines(text, known) {
  const ok = [];
  const errors = [];
  const seen = new Set();
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const [id, tag, ...rest] = line.split("\t").map((s) => s.trim());
    if (!id || !tag || rest.length > 0) errors.push(`${i + 1} 行目: "<id>\\t<タグ>" の形でない`);
    else if (!known.has(id)) errors.push(`${i + 1} 行目: 書き出していない id ${id}`);
    else if (tag !== NONE && !TAGS.includes(tag)) errors.push(`${i + 1} 行目: 知らないタグ「${tag}」`);
    else if (seen.has(id)) errors.push(`${i + 1} 行目: id ${id} が二度ある`);
    else {
      seen.add(id);
      ok.push({ ...known.get(id), comment_id: id, tag });
    }
  }
  return { ok, errors };
}

export function saveLabels(db, rows, at = new Date().toISOString()) {
  ensureLabels(db);
  const stmt = db.prepare(
    `INSERT INTO labels (source, comment_id, episode_id, tag, labeled_at) VALUES (?, ?, ?, ?, ?)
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

const q = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * 本番へ入れる SQL と、入れ終わったら手元に付ける印を作る。
 * siteEpisodes: [{ source, episode_id }]（本番にある話）。返り値の statements が空なら入れる物は無い。
 * - 新しい分類: 票（id はコメントから決める・INSERT OR IGNORE）。取り込みの行が無ければ作る。
 * - 取り下げで手元から消えたコメントの票: 消す（件数だけで入れた分は消せないので数だけ返す）。
 * - 話ごとに、取り込みの行の票の数・読んだ件数・総数を数え直す（足し算でなく、その時の値を書く）。
 */
export function buildPublishSql(db, siteEpisodes, now = new Date().toISOString()) {
  ensureLabels(db);
  const statements = [];
  const touched = new Set();
  const marks = { imported: [], removed: [] };
  let votes = 0;
  let unremovable = 0;
  const site = new Set(siteEpisodes.map((e) => `${e.source}\t${e.episode_id}`));

  const fresh = db
    .prepare("SELECT source, comment_id, episode_id, tag FROM labels WHERE imported_at IS NULL AND removed_at IS NULL ORDER BY source, episode_id")
    .all()
    .filter((l) => site.has(`${l.source}\t${l.episode_id}`));
  for (const l of fresh) {
    touched.add(`${l.source}\t${l.episode_id}`);
    marks.imported.push(l);
    if (l.tag === NONE || l.tag === COUNTED_ONLY) continue;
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
    if (site.has(`${l.source}\t${l.episode_id}`)) touched.add(`${l.source}\t${l.episode_id}`);
  }

  const read = db.prepare(
    "SELECT COUNT(*) AS n FROM labels WHERE source = ? AND episode_id = ? AND removed_at IS NULL",
  );
  const total = db.prepare("SELECT comment_total FROM episodes WHERE source = ? AND episode_id = ?");
  const urlOf = db.prepare("SELECT url FROM episodes WHERE source = ? AND episode_id = ?");
  const blocks = [];
  for (const key of touched) {
    const [source, ep] = key.split("\t");
    const removedHere = marks.removed.filter((l) => l.source === source && l.episode_id === ep).length;
    const sample = Number(read.get(source, ep).n) - removedHere;
    const comments = total.get(source, ep)?.comment_total ?? null;
    const where = `FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
WHERE w.source_id = ${q(source)} AND e.source_episode_id = ${q(ep)} AND w.comments_blocked_at IS NULL`;
    // 取り込みの行が無い話（新しい話）は先に作る。票の INSERT より前に置く。
    blocks.push(
      `INSERT INTO vote_imports (id, source_id, entity_id, source_url, method, model, sample_size, total_comments, votes, fetched_at)
SELECT ${q(importId(source, ep))}, w.source_id, e.entity_id, ${q((urlOf.get(source, ep)?.url ?? "") + "#comment")}, 'manual_read', ${q(READER)}, ${sample}, ${comments ?? "NULL"}, 0, ${q(now)}
${where} AND NOT EXISTS (SELECT 1 FROM vote_imports x WHERE x.entity_id = e.entity_id AND x.source_id = w.source_id);`,
    );
    statements.push(
      `UPDATE vote_imports SET sample_size = ${sample}, total_comments = COALESCE(${comments ?? "NULL"}, total_comments), fetched_at = ${q(now)},
  votes = (SELECT COUNT(*) FROM votes v WHERE v.import_id = vote_imports.id)
WHERE id = (SELECT MIN(i.id) FROM vote_imports i JOIN manga_episodes e ON e.entity_id = i.entity_id JOIN manga_works w ON w.id = e.work_id
  WHERE w.source_id = ${q(source)} AND e.source_episode_id = ${q(ep)} AND i.source_id = w.source_id AND w.comments_blocked_at IS NULL);`,
      `UPDATE manga_episodes SET comments_done_at = COALESCE(comments_done_at, ${q(now)})
WHERE source_episode_id = ${q(ep)} AND work_id IN (SELECT id FROM manga_works WHERE source_id = ${q(source)} AND comments_blocked_at IS NULL);`,
    );
  }
  return { statements: statements.length ? [...blocks, ...statements] : [], marks, votes, removed: marks.removed.length, unremovable, episodes: touched.size };
}

/** 本番に入れ終わった後で、手元に印を付ける。 */
export function markPublished(db, marks, at = new Date().toISOString()) {
  const imp = db.prepare("UPDATE labels SET imported_at = ? WHERE source = ? AND comment_id = ?");
  const rem = db.prepare("UPDATE labels SET removed_at = ? WHERE source = ? AND comment_id = ?");
  db.exec("BEGIN");
  try {
    for (const l of marks.imported) imp.run(at, l.source, l.comment_id);
    for (const l of marks.removed) rem.run(at, l.source, l.comment_id);
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
