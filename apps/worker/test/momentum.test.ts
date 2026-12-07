// Q-022・D-017: 票の勢いの帯。
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  movingAverage,
  renderMomentum,
  stageCounts,
  stageOfWeekly,
  weeklyCounts,
  type StageCounts,
  type VoteTime,
} from "../src/momentum";
import { DEFAULT_VIEW, type ViewState, type ViewTag } from "../src/views";

const BASE = "https://example.com";
const NOW = new Date("2026-12-02T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const NOBOT: ViewState = { ...DEFAULT_VIEW, nobot: 1 };

const counts = (c: Partial<StageCounts>): StageCounts => ({ rising: 0, peak: 0, revived: 0, fading: 0, few: 0, ...c });
const classes = (html: string) => [...html.matchAll(/<rect class="([^"]+)"/g)].map((m) => m[1]);

/** 週ごとの票数（古い週から今週まで）を、その週の中ほどの時刻の票にする。 */
function votesFromWeekly(tagId: string, weekly: number[], bot = false): VoteTime[] {
  const out: VoteTime[] = [];
  weekly.forEach((c, i) => {
    const weeksAgo = weekly.length - 1 - i;
    for (let k = 0; k < c; k++) out.push({ tag_id: tagId, created_at: daysAgo(weeksAgo * 7 + 3), is_bot: bot ? 1 : 0 });
  });
  return out;
}

const viewTag = (id: string): ViewTag => ({ id, entity_id: "e", tag_text: id, created_at: daysAgo(90), up: 0, down: 0, score: 0 });

describe("段階の分け方（D-017）", () => {
  it("① 週ごとの票数の見本で 5 つの段階が期待どおりに分かれる", () => {
    expect(stageOfWeekly([1, 2, 4, 8])).toBe("rising");
    expect(stageOfWeekly([6, 6, 6, 6, 6])).toBe("peak");
    expect(stageOfWeekly([2, 10, 10, 8, 6])).toBe("peak");
    expect(stageOfWeekly([10, 10, 2, 1, 0, 0])).toBe("fading");
    expect(stageOfWeekly([10, 10, 0, 0, 0, 0, 10, 10])).toBe("revived");
    expect(stageOfWeekly([1, 1, 1, 1])).toBe("few");
  });

  it("② 票 5 未満は形に関係なく「まだ少ない」", () => {
    expect(stageOfWeekly([4])).toBe("few");
    expect(stageOfWeekly([0, 0, 1, 3])).toBe("few");
    expect(stageOfWeekly([3, 0, 0, 0, 1])).toBe("few");
    expect(stageOfWeekly([5])).toBe("rising");
  });

  it("③ 1 週だけ票が跳ねた・落ちたタグは、移動平均で段階が飛ばない", () => {
    // 毎週 4 票の後に 1 週だけ 12 票: 生の票数なら最大の後で 4 < 6 の「下火」になるが、移動平均では 8 の週が続き「盛り」のまま。
    const spike = [4, 4, 4, 4, 4, 4, 12, 4];
    expect(movingAverage(spike)).toEqual([4, 4, 4, 4, 4, 4, 8, 8]);
    expect(stageOfWeekly(spike)).toBe("peak");
    // 毎週 10 票の中で 1 週だけ 1 票: 生の票数なら一度 50% を割って「再燃」になるが、移動平均は 5.5 で割らない。
    expect(stageOfWeekly([10, 10, 10, 10, 1, 10])).toBe("peak");
  });

  it("週は今から 7 日ごとに区切り、系列は最初の票の週から今週まで", () => {
    expect(weeklyCounts([daysAgo(1), daysAgo(2), daysAgo(8), daysAgo(22)], NOW)).toEqual([1, 0, 1, 2]);
    expect(weeklyCounts([new Date(NOW.getTime() + DAY).toISOString()], NOW)).toEqual([1]);
    expect(weeklyCounts([], NOW)).toEqual([]);
  });
});

describe("帯の描き方（D-017）", () => {
  it("④ 票のあるタグが 3 つ未満なら出さない", () => {
    expect(renderMomentum(counts({ peak: 1, rising: 1 }), null)).toBe("");
    expect(renderMomentum(counts({ peak: 1, rising: 1, few: 1 }), null)).not.toBe("");
  });

  it("段階の順に積み、幅はタグの割合、無い段階は描かない", () => {
    const svg = renderMomentum(counts({ fading: 1, rising: 2, few: 1 }), null);
    expect(classes(svg)).toEqual(["momentum-rising", "momentum-fading", "momentum-few"]);
    expect(/class="momentum-rising"[^>]*width="([^"]+)"/.exec(svg)![1]).toBe("120");
    expect(svg).toContain("伸びている 2");
    expect(svg).toContain("まだ少ない 1");
    const inner = svg.slice(svg.indexOf("<svg"), svg.indexOf("</svg>"));
    expect(inner).not.toMatch(/<text|<title/);
  });

  it("視界を押すと全体の区切りを薄い枠で重ね、視界に票が無ければ枠だけ", () => {
    const all = counts({ peak: 2, fading: 2 });
    const html = renderMomentum(all, counts({ peak: 1 }));
    expect(classes(html)).toEqual(["momentum-peak", "momentum-all", "momentum-all"]);
    expect(html).toContain("薄い枠は全体です。");
    const empty = renderMomentum(all, counts({}));
    expect(classes(empty)).toEqual(["momentum-all", "momentum-all"]);
    expect(empty).toContain("この視界には票がありません。");
  });

  it("⑤ ?nobot=1 では BOT の票を除いて分け直す", () => {
    // 人の票は古く衰えていて、最近は BOT の票だけが入っているタグ。
    const votes = [...votesFromWeekly("a", [6, 6, 0, 0, 0, 0]), ...votesFromWeekly("a", [0, 0, 0, 0, 6, 6], true)];
    const tags = [viewTag("a")];
    expect(stageCounts(votes, tags, DEFAULT_VIEW, NOW)).toEqual(counts({ revived: 1 }));
    expect(stageCounts(votes, tags, NOBOT, NOW)).toEqual(counts({ fading: 1 }));
  });

  it("票の無いタグ・視界から外れたタグは数えない", () => {
    const votes = votesFromWeekly("a", [6]);
    expect(stageCounts(votes, [viewTag("a"), viewTag("b")], DEFAULT_VIEW, NOW)).toEqual(counts({ rising: 1 }));
    expect(stageCounts(votes, [viewTag("b")], DEFAULT_VIEW, NOW)).toEqual(counts({}));
  });
});

async function newEntity(): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, '勢い', '帯の確認')").bind(id).run();
  return id;
}

async function tagWithVotes(entityId: string, text: string, n: number, bot = false): Promise<void> {
  const id = crypto.randomUUID();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(id, entityId, text),
    ...Array.from({ length: n }, () =>
      env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, 'up', ?)").bind(
        crypto.randomUUID(),
        id,
        bot ? 1 : 0,
      ),
    ),
  ]);
}

describe("票の勢い（/p/:id）", () => {
  it("雲の下で集まり方の帯の次に 1 本出る", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "多い", 6);
    await tagWithVotes(id, "少ない", 2);
    await tagWithVotes(id, "もう一つ", 1);
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    const spread = html.indexOf('<figure class="vote-spread">');
    const at = html.indexOf('<figure class="vote-momentum">');
    expect(spread).toBeGreaterThan(0);
    expect(at).toBeGreaterThan(spread);
    expect(at).toBeGreaterThan(html.indexOf('<div class="cloud"'));
    expect(html).toContain("伸びている 1");
    expect(html).toContain("まだ少ない 2");
  });

  it("票のあるタグが 2 つなら出さない", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "多い", 6);
    await tagWithVotes(id, "少ない", 2);
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    expect(html).not.toContain('vote-momentum">');
  });

  it("?nobot=1 では人の票だけで分け直し、全体の枠を重ねる", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "BOT が押した", 6, true);
    await tagWithVotes(id, "人", 6);
    await tagWithVotes(id, "少ない", 1);
    const html = await (await SELF.fetch(`${BASE}/p/${id}?nobot=1`)).text();
    const start = html.indexOf('<figure class="vote-momentum">');
    const fig = html.slice(start, html.indexOf("</figure>", start));
    expect(fig).toContain("この視界: 票のあるタグ 2 個");
    expect(fig).toContain("momentum-all");
  });

  it("/about に BOT を除いても残る票の 1 行がある", async () => {
    const html = await (await SELF.fetch(`${BASE}/about`)).text();
    expect(html).toContain("BOT を除いても、BOT の票を見て入った人の票は残ります。");
  });
});
