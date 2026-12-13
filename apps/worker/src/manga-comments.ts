// 本家の感想を分類して票にする（D-021・12-05 Kira 決定）。
// - 票は水増ししない: 1 コメント = 最大 1 票。批判も選り分けず、ほかに当たらない感想は「その他」に数える（12-13）。
//   数えないのは作品と関係のない宣伝と、意味が取れないものだけ。
// - 票は votes.is_bot = 1 で入れ、import_id で vote_imports（いつ・どこから・何件・どのモデル）を指す。
// - コメントの本文は保存しない。分類の結果（タグごとの票）と件数だけを残す。
// - 取得元の規約が変わったら（terms_marker が規約のページから消えたら）その取得元を止める。
//
// コメントを取ってくる部分（CommentFetcher）は取得元ごとに差し込む。マガポケの分はまだ無い（cron.ts の FETCHERS）。

import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Env } from "./index";
import { TAG_VOCAB, type MangaEpisode, type MangaSource, type VocabTag } from "./manga";

/** 分類に使うモデル（Kira 決定 12-05: Haiku）。 */
export const CLASSIFIER_MODEL = "claude-haiku-5-5";
/** 1 話で読むコメントの上限（いいねの多い順の上位。Kira 決定 12-05）。 */
export const SAMPLE_SIZE = 50;

/** 取ってきたコメント 1 回分。texts は分類にだけ使い、保存しない。 */
export interface CommentSample {
  texts: string[];
  /** その時点のコメントの総数（分からなければ null）。 */
  total: number | null;
  /** 読んだ選び方。"likes_top" = いいねの多い順の上位。 */
  method: string;
  /** 元のコメント欄の URL（出どころとして載せる）。 */
  sourceUrl: string;
  fetchedAt: string;
}

/** 取得元ごとのコメントの取り方。null は「この話は取れなかった」（次の日にもう一度試す）。 */
export type CommentFetcher = (episode: MangaEpisode, fetchFn: typeof fetch) => Promise<CommentSample | null>;

/** コメントごとのタグ（当たらなければ null）。並びは texts と同じ。 */
export interface Classification {
  labels: (VocabTag | null)[];
  model: string;
}

export type Classifier = (episodeTitle: string, texts: string[]) => Promise<Classification>;

const LabelSchema = z.object({
  labels: z.array(
    z.object({
      index: z.number().int(),
      tag: z.enum([...TAG_VOCAB, "none"]),
    }),
  ),
});

const SYSTEM_PROMPT = `あなたは漫画の連載 1 話分への読者コメントを、決まったタグに分ける係です。
タグ: ${TAG_VOCAB.join("、")}
各コメントについて、そのコメントの主な印象に一番近いタグを 1 つだけ選びます。批判や苦情も選り分けずに数えます。ほかのタグに当たらない感想（考察・質問・小ネタ・作者への挨拶・ほかの読者への返事など）は「その他」にします。"none" にするのは、作品と関係のない宣伝と、意味が取れないものだけです。
タグの意味: 「神回」は特に高く評価している。「熱い展開」は盛り上がり・燃える。「泣ける」は感動・切ない。「笑える」は面白くて笑った。「尊い」は関係や人物が愛おしい。「意外な展開」は驚き。「不穏」は不安・嫌な予感・不快。「作画がすごい」は絵への称賛。「次が気になる」は続きを待つ。「展開が遅い」は進みが遅い・引き延ばしへの不満。「設定に無理がある」は筋や設定のおかしさ・矛盾への指摘。「ありきたり」はよくある話・既視感・題名への不満。「その他」はほかのどれにも当たらない感想。
すべてのコメントに 1 つずつ答え、index は入力の番号をそのまま使います。`;

/** Claude API（Haiku）で分類する。fetchFn はテストで差し替える。 */
export function claudeClassifier(apiKey: string, fetchFn?: typeof fetch): Classifier {
  const client = new Anthropic({ apiKey, ...(fetchFn ? { fetch: fetchFn } : {}) });
  return async (episodeTitle, texts) => {
    const numbered = texts.map((t, i) => `[${i}] ${t.replace(/\s+/g, " ").slice(0, 400)}`).join("\n");
    const response = await client.messages.parse({
      model: CLASSIFIER_MODEL,
      max_tokens: 8000,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: `話: ${episodeTitle}\nコメント:\n${numbered}` }],
      output_config: { effort: "low", format: zodOutputFormat(LabelSchema) },
    });
    if (response.stop_reason === "refusal") throw new Error("classifier refused");
    if (response.stop_reason === "max_tokens") throw new Error("classifier hit max_tokens");
    const parsed = response.parsed_output;
    if (!parsed) throw new Error("classifier returned no parsable output");
    const labels: (VocabTag | null)[] = texts.map(() => null);
    const seen = new Set<number>();
    for (const { index, tag } of parsed.labels) {
      if (index < 0 || index >= texts.length || seen.has(index)) continue;
      seen.add(index);
      labels[index] = tag === "none" ? null : tag;
    }
    return { labels, model: CLASSIFIER_MODEL };
  };
}

/**
 * 分類した結果を 1 回分の取り込みとして入れる。返り値は入れた票の数。
 * 票はページの固定の語彙のタグへ up で入れる（タグが通報で消えていれば作り直す）。
 */
export async function importClassified(
  env: Env,
  source: MangaSource,
  episode: MangaEpisode,
  sample: CommentSample,
  result: Classification,
  now: Date,
): Promise<number> {
  const counts = new Map<VocabTag, number>();
  for (const label of result.labels) if (label) counts.set(label, (counts.get(label) ?? 0) + 1);
  const votes = [...counts.values()].reduce((a, b) => a + b, 0);

  const { results: tagRows } = await env.DB.prepare("SELECT id, tag_text FROM tags WHERE entity_id = ?")
    .bind(episode.entity_id)
    .all<{ id: string; tag_text: string }>();
  const tagIds = new Map(tagRows.map((t) => [t.tag_text, t.id]));

  const importId = crypto.randomUUID();
  const created = now.toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const tag of counts.keys()) {
    if (!tagIds.has(tag)) {
      const id = crypto.randomUUID();
      tagIds.set(tag, id);
      stmts.push(env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(id, episode.entity_id, tag));
    }
  }
  stmts.push(
    env.DB.prepare(
      `INSERT INTO vote_imports (id, source_id, entity_id, source_url, method, model, sample_size, total_comments, votes, fetched_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      importId, source.id, episode.entity_id, sample.sourceUrl, sample.method, result.model,
      sample.texts.length, sample.total, votes, sample.fetchedAt,
    ),
  );
  for (const [tag, n] of counts) {
    for (let i = 0; i < n; i++) {
      stmts.push(
        env.DB.prepare(
          "INSERT INTO votes (id, tag_id, vote_type, is_bot, import_id, created_at) VALUES (?, ?, 'up', 1, ?, ?)",
        ).bind(crypto.randomUUID(), tagIds.get(tag), importId, created),
      );
    }
  }
  stmts.push(
    env.DB.prepare("UPDATE manga_episodes SET comments_done_at = ? WHERE entity_id = ?").bind(created, episode.entity_id),
  );
  await env.DB.batch(stmts);
  return votes;
}

/**
 * 取得元の規約が、確かめた時の版のままか。terms_marker（例「2025年5月25日（現規約」）が規約のページに無ければ、
 * その取得元の感想の取り込みを止めて理由を残す（comments_enabled = 0）。読めなかった時も止める側に倒す。
 */
export async function termsStillCurrent(env: Env, source: MangaSource, fetchFn: typeof fetch): Promise<boolean> {
  let ok = false;
  let reason = "";
  try {
    const res = await fetchFn(source.terms_url, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) reason = `規約のページが ${res.status} を返した`;
    else if (!(await res.text()).includes(source.terms_marker)) reason = `規約のページに「${source.terms_marker}」が無い（改定の可能性）`;
    else ok = true;
  } catch (e) {
    reason = `規約のページを読めなかった: ${e instanceof Error ? e.message : String(e)}`;
  }
  if (!ok) {
    await env.DB.prepare("UPDATE manga_sources SET comments_enabled = 0, stopped_reason = ? WHERE id = ?")
      .bind(`${new Date().toISOString()} ${reason}`, source.id)
      .run();
  }
  return ok;
}

/** 取得元へ出す User-Agent。どこの誰が読んでいるかを名乗る。 */
export const USER_AGENT = "metagmo-bot/0.1 (+https://metagmo.com/about)";
