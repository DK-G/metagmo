// Q-023・D-018: 票の漏斗図。
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { funnelBounds, funnelPoints, renderFunnel } from "../src/funnel";
import type { ViewTag } from "../src/views";

const BASE = "https://example.com";
const tag = (text: string, up: number, down: number): ViewTag => ({
  id: text,
  entity_id: "e",
  tag_text: text,
  created_at: "2026-11-01T00:00:00.000Z",
  up,
  down,
  score: up - down,
});
const circles = (html: string) => [...html.matchAll(/<circle class="([^"]+)"/g)].map((m) => m[1]);

/** 二項分布の裾の確率（素朴に足す。小さな n の検算用）。 */
function tails(n: number, p: number, k: number): { le: number; ge: number } {
  let le = 0;
  let ge = 0;
  let c = 1;
  for (let j = 0; j <= n; j++) {
    const pr = c * p ** j * (1 - p) ** (n - j);
    if (j <= k) le += pr;
    if (j >= k) ge += pr;
    c = (c * (n - j)) / (j + 1);
  }
  return { le, ge };
}

describe("線の引き方（D-018）", () => {
  it("境は二項分布の裾の確率で決まる（Wald の式ではない）", () => {
    for (const [n, p] of [
      [10, 0.5],
      [20, 0.7],
      [7, 0.9],
    ] as const) {
      const { lowMax, highMin } = funnelBounds(n, p, 0.95);
      if (highMin <= n) expect(tails(n, p, highMin).ge).toBeLessThan(0.025);
      expect(tails(n, p, highMin - 1).ge).toBeGreaterThanOrEqual(0.025);
      if (lowMax >= 0) expect(tails(n, p, lowMax).le).toBeLessThan(0.025);
      expect(tails(n, p, lowMax + 1).le).toBeGreaterThanOrEqual(0.025);
    }
    // n=20・p=0.7: P(X ≥ 19) ≈ 0.0076 < 0.025、P(X ≥ 18) ≈ 0.035 なので境は 19 票。
    expect(funnelBounds(20, 0.7, 0.95).highMin).toBe(19);
    // 票 3 で 3/3（p=0.7）は P = 0.343 で内側（Wald の線 0.7 ± 0.52 は 1 を超え、意味を持たない）。
    expect(funnelBounds(3, 0.7, 0.95).highMin).toBe(4);
  });

  it("99.8% の線は 95% の線より外にある", () => {
    const inner = funnelBounds(200, 0.6, 0.95);
    const outer = funnelBounds(200, 0.6, 0.998);
    expect(outer.highMin).toBeGreaterThan(inner.highMin);
    expect(outer.lowMax).toBeLessThan(inner.lowMax);
  });

  it("大きな票数でも桁あふれしない", () => {
    const { lowMax, highMin } = funnelBounds(5000, 0.5, 0.95);
    expect(lowMax).toBeGreaterThan(2400);
    expect(highMin).toBeLessThan(2600);
  });
});

describe("点の打ち方（D-018）", () => {
  // 全体は賛成 50% 前後。
  const base = [tag("ふつう1", 50, 50), tag("ふつう2", 48, 52), tag("ふつう3", 52, 48)];

  it("① 票の多い偏ったタグは線の外に出て名前が付く", () => {
    const tags = [...base, tag("賛成ばかり", 80, 20), tag("反対ばかり", 20, 80)];
    const f = funnelPoints(tags);
    expect(f.points.find((p) => p.tag.tag_text === "賛成ばかり")!.side).toBe("up");
    expect(f.points.find((p) => p.tag.tag_text === "反対ばかり")!.side).toBe("down");
    const html = renderFunnel(tags, null);
    expect(html).toContain("全体より賛成寄り");
    expect(html).toContain("賛成ばかり（80/100）");
    expect(html).toContain("全体より反対寄り");
    expect(html).toContain("反対ばかり（20/100）");
    expect(html).not.toContain("ふつう1（");
    expect(circles(html).filter((c) => c.startsWith("funnel-up"))).toHaveLength(1);
    expect(circles(html).filter((c) => c.startsWith("funnel-down"))).toHaveLength(1);
    // 外に出たことを「合意」と呼ばない（呼ばないと断る 1 文だけがある）。
    expect(html.match(/合意/g)).toHaveLength(1);
    expect(html).toContain("外に出ても「合意」という意味ではなく");
  });

  it("② 票の少ないタグは同じ割合でも線の内側", () => {
    const tags = [...base, tag("賛成ばかり・少ない", 4, 1)];
    const f = funnelPoints(tags);
    expect(f.points.find((p) => p.tag.tag_text === "賛成ばかり・少ない")!.side).toBe("in");
    const many = funnelPoints([...base, tag("賛成ばかり・多い", 80, 20)]);
    expect(many.points.find((p) => p.tag.tag_text === "賛成ばかり・多い")!.side).toBe("up");
    const html = renderFunnel(tags, null);
    expect(html).not.toContain("賛成ばかり・少ない");
    expect(html).toContain("どのタグも線の内側");
  });

  it("③ 票 3 未満は打たず数だけ", () => {
    const tags = [...base, tag("二票", 2, 0), tag("一票", 0, 1), tag("票なし", 0, 0)];
    const f = funnelPoints(tags);
    expect(f.points).toHaveLength(3);
    expect(f.few).toBe(2);
    const html = renderFunnel(tags, null);
    expect(circles(html)).toHaveLength(3);
    expect(html).toContain("票が少ないタグ 2 件（3 票未満）は打っていません。");
    // 打たないタグの票も全体の割合には入る。
    expect(f.p0).toBeCloseTo((150 + 2) / (300 + 3));
  });

  it("④ 票のあるタグが 3 つ未満なら出さない", () => {
    expect(renderFunnel([tag("a", 10, 0), tag("b", 0, 10), tag("c", 0, 0)], null)).toBe("");
    expect(renderFunnel([tag("a", 10, 0), tag("b", 0, 10), tag("c", 1, 0)], null)).not.toBe("");
  });

  it("線の外の点と名前の付く点が一致し、SVG の中に文字が無い", () => {
    const tags = [...base, tag("賛成ばかり", 80, 20), tag("少し賛成", 60, 40)];
    const html = renderFunnel(tags, null);
    const inner = html.slice(html.indexOf("<svg"), html.indexOf("</svg>"));
    expect(inner).not.toMatch(/<text|<title/);
    expect(inner.match(/class="funnel-limit"/g)).toHaveLength(2);
    expect(inner.match(/class="funnel-limit funnel-limit-outer"/g)).toHaveLength(2);
    expect(inner).toContain('class="funnel-center"');
    const named = (html.match(/class="funnel-name /g) ?? []).length;
    expect(named).toBe(circles(html).filter((c) => c !== "funnel-in").length);
  });

  it("視界に打てる点が無ければ文だけ", () => {
    const html = renderFunnel(base, [tag("二票", 2, 0)]);
    expect(html).toContain("この視界: 票の漏斗図に打てるタグがありません。");
    expect(html).not.toContain("<svg");
  });
});

async function newEntity(): Promise<string> {
  const id = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, '漏斗', '図の確認')").bind(id).run();
  return id;
}

async function tagWithVotes(entityId: string, text: string, up: number, down: number, bot = false): Promise<void> {
  const id = crypto.randomUUID();
  const vote = (type: "up" | "down") =>
    env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, ?, ?)").bind(
      crypto.randomUUID(),
      id,
      type,
      bot ? 1 : 0,
    );
  await env.DB.batch([
    env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(id, entityId, text),
    ...Array.from({ length: up }, () => vote("up")),
    ...Array.from({ length: down }, () => vote("down")),
  ]);
}

const figure = (html: string) => {
  const start = html.indexOf('<figure class="vote-funnel">');
  return start < 0 ? "" : html.slice(start, html.indexOf("</figure>", start));
};

describe("票の漏斗図（/p/:id）", () => {
  it("票の行の下、勢いの帯の次に 1 枚出る", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "ふつう1", 10, 10);
    await tagWithVotes(id, "ふつう2", 10, 10);
    await tagWithVotes(id, "賛成ばかり", 40, 0);
    await tagWithVotes(id, "ふつう3", 5, 25);
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    const momentum = html.indexOf('<figure class="vote-momentum">');
    const at = html.indexOf('<figure class="vote-funnel">');
    expect(momentum).toBeGreaterThan(0);
    expect(at).toBeGreaterThan(momentum);
    expect(at).toBeGreaterThan(html.indexOf('<div class="tag-list"'));
    expect(figure(html)).toContain("賛成ばかり（40/40）");
  });

  it("④ 票のあるタグが 2 つなら出さない", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "a", 10, 0);
    await tagWithVotes(id, "b", 0, 10);
    const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
    expect(html).not.toContain('vote-funnel">');
  });

  it("⑤ ?nobot=1 では BOT の票を除いて数え直す", async () => {
    const id = await newEntity();
    await tagWithVotes(id, "ふつう1", 15, 15);
    await tagWithVotes(id, "ふつう2", 15, 15);
    await tagWithVotes(id, "ふつう3", 15, 15);
    // 人の票は五分五分、BOT が賛成を 40 票押したタグ。
    await tagWithVotes(id, "BOT が押した", 10, 10);
    const tagId = (await env.DB.prepare("SELECT id FROM tags WHERE entity_id = ? AND tag_text = 'BOT が押した'")
      .bind(id)
      .first<{ id: string }>())!.id;
    await env.DB.batch(
      Array.from({ length: 40 }, () =>
        env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, is_bot) VALUES (?, ?, 'up', 1)").bind(crypto.randomUUID(), tagId),
      ),
    );
    const all = figure(await (await SELF.fetch(`${BASE}/p/${id}`)).text());
    expect(all).toContain("BOT が押した（50/60）");
    const nobot = figure(await (await SELF.fetch(`${BASE}/p/${id}?nobot=1`)).text());
    expect(nobot).toContain("この視界: ");
    expect(nobot).not.toContain("BOT が押した（");
    expect(nobot).toContain("この視界の賛成 50%");
  });
});
