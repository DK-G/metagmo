// 作品のページに出す感想の票の部品（src/work-votes.ts）。DB を使わない形の確認だけ。
import { describe, expect, it } from "vitest";
import type { EpisodeVotes, MangaEpisode, MangaWork } from "../src/manga";
import { LATEST_TAGS, latestVoted, renderLatestVotes, votesSentence } from "../src/work-votes";

const work = { id: "w1", title: "作品" } as MangaWork;
const ep = (n: number, day: string) =>
  ({ entity_id: `e${n}`, work_id: "w1", source_episode_id: String(n), title: `【第${n}話】題${n}`, published_at: `${day}T15:00:00.000Z` }) as MangaEpisode;
const newer = ep(2, "2026-12-15");
const older = ep(1, "2026-12-08");
const votes = (tags: [string, number][]): EpisodeVotes => ({
  total: tags.reduce((a, [, n]) => a + n, 0),
  tags: tags.map(([text, count]) => ({ text, count, up: count, down: 0 })),
});
/** 出ている行を「タグ 票 帯の幅」で並べる。 */
const rows = (html: string) =>
  [...html.matchAll(/--w: ([\d.]+);.*?"mini-text">([^<]+)<\/span><b>([\d,]+)<\/b>/g)].map((m) => `${m[2]} ${m[3]} ${m[1]}`);

describe("作品のページの感想の票", () => {
  it("票の入った話が無ければ何も出さない", () => {
    const none = new Map<string, EpisodeVotes>();
    expect(latestVoted([newer, older], none)).toBeNull();
    expect(renderLatestVotes(work, [newer, older], none)).toBe("");
    expect(votesSentence(null)).toBe("");
  });

  it("一番新しい話に票があれば、その話の内訳を出し、「まだ集まっていません」は書かない", () => {
    const map = new Map([[newer.entity_id, votes([["神回", 6], ["その他", 3], ["泣ける", 1]])]]);
    const html = renderLatestVotes(work, [newer, older], map);
    expect(html).toContain("<h2>【第2話】題2 の感想</h2>");
    expect(html).toContain("・10 票。");
    expect(html).not.toContain("まだ集まっていません");
    // 帯の分母の下限は 20 票（話のページ・カードと同じ）。「その他」は最後。
    expect(rows(html)).toEqual(["神回 6 0.3", "泣ける 1 0.05", "その他 3 0.15"]);
    expect(html).toContain('<a href="/manga/w1/2">');
  });

  it("一番新しい話に票がまだ無ければ、その旨を書いて、票の入った一番新しい話を出す", () => {
    const map = new Map([[older.entity_id, votes([["神回", 2]])]]);
    const html = renderLatestVotes(work, [newer, older], map);
    expect(html).toContain("【第2話】題2（2026年12月16日公開）の感想は、まだ集まっていません。");
    expect(html).toContain("<h2>【第1話】題1 の感想</h2>");
    expect(html).toContain('<a href="/manga/w1/1">');
  });

  it("タグが多い時は上位だけ並べ、残りの種類の数を書く", () => {
    const many = votes(Array.from({ length: LATEST_TAGS + 3 }, (_, i): [string, number] => [`タグ${i}`, 20 - i]));
    const html = renderLatestVotes(work, [newer], new Map([[newer.entity_id, many]]));
    expect(rows(html).map((r) => r.split(" ")[0])).toEqual(Array.from({ length: LATEST_TAGS }, (_, i) => `タグ${i}`));
    expect(html).toContain("ほかに 3 種類の感想があります。");
  });

  it("説明文の 1 文は「その他」を除いた上位 2 つと票の総数。タグの文字は HTML として出さない", () => {
    const v = votes([["その他", 9], ["神回", 6], ["<b>", 2], ["泣ける", 1]]);
    expect(votesSentence({ episode: newer, votes: v })).toBe("【第2話】題2の感想は「神回」6 票・「<b>」2 票など 18 票。");
    expect(votesSentence({ episode: newer, votes: v }, newer)).toBe("感想は「神回」6 票・「<b>」2 票など 18 票。");
    expect(votesSentence({ episode: older, votes: votes([["神回", 1200], ["その他", 34]]) }, newer)).toBe("【第1話】題1の感想は「神回」1,200 票など 1,234 票。");
    // 名前を出したタグで票が全部なら「など N 票」は付けない。
    expect(votesSentence({ episode: newer, votes: votes([["不穏", 1]]) }, newer)).toBe("感想は「不穏」1 票。");
    expect(votesSentence({ episode: newer, votes: votes([["神回", 2], ["不穏", 1]]) }, newer)).toBe("感想は「神回」2 票・「不穏」1 票。");
    expect(votesSentence({ episode: newer, votes: votes([["その他", 4]]) })).toBe("【第2話】題2の感想は 4 票。");
    const html = renderLatestVotes(work, [newer], new Map([[newer.entity_id, v]]));
    expect(html).toContain("&lt;b&gt;");
    expect(html).not.toContain('"mini-text"><b>');
  });
});
