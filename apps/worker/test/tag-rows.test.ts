// 票の行をそのまま図にする（src/tag-rows.ts）と、レンズの行列（src/lens-matrix.ts）。2026-12-20。
import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { currentColumn, renderLensMatrix } from "../src/lens-matrix";
import { barMax, heroFontSize, isDominant, orderByVotes, renderTagRows } from "../src/tag-rows";
import { DEFAULT_VIEW, listLensCounts, type ViewTag } from "../src/views";

const BASE = "https://example.com";
const tag = (tag_text: string, up: number, down = 0): ViewTag => ({
  id: `id-${tag_text}`,
  entity_id: "e",
  tag_text,
  created_at: "2026-12-01T00:00:00.000Z",
  up,
  down,
  score: up - down,
});
const names = (html: string) => [...html.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
const rowOf = (html: string, name: string) =>
  html.split("<article").find((part) => part.includes(`<h3>${name}</h3>`)) ?? "";

describe("行の並びと帯", () => {
  it("票の総数（賛成 + 反対）の多い順で、「その他」は票が多くても最後", () => {
    expect(orderByVotes([tag("a", 3), tag("その他", 90), tag("b", 2, 5), tag("c", 7)]).map((t) => t.tag_text)).toEqual([
      "b", "c", "a", "その他",
    ]);
  });

  it("帯の分母は「その他」を除いた最大で、20 票を下回らない", () => {
    expect(barMax([tag("a", 50, 10), tag("その他", 90)])).toBe(60);
    expect(barMax([tag("a", 3)])).toBe(20);
    const html = renderTagRows([tag("a", 3), tag("その他", 90)]);
    expect(rowOf(html, "a")).toContain("--w: 0.15;");
    expect(rowOf(html, "その他")).toContain("--w: 1;");
  });

  it("文字の大きさを票数で変えない。0 票のタグに帯は出ない", () => {
    const html = renderTagRows([tag("多い", 300), tag("並ぶ", 290), tag("少ない", 1), tag("無い", 0)]);
    expect(html).not.toContain("--fs");
    expect(rowOf(html, "少ない")).toContain('class="row-fill"');
    expect(rowOf(html, "無い")).not.toContain('class="row-fill"');
  });

  it("view-transition-name はページの中で重ならない（重なると切り替えの動きが丸ごと止まる）", () => {
    const html = renderTagRows([tag("a", 9), tag("b", 5), tag("無い", 0)], { sunk: [tag("c", 4)], sunkIsZero: true });
    const vt = [...html.matchAll(/view-transition-name: ([^;"]+)/g)].map((m) => m[1]);
    expect(vt).toHaveLength(6); // 行 4 つ + 帯 2 つ
    expect(new Set(vt).size).toBe(vt.length);
  });
});

describe("主役の条件（isDominant）", () => {
  it("突出した賛成のタグだけが主役になり、「全体の何 %」が出る", () => {
    const tags = [tag("尊い", 682), tag("次が気になる", 42), tag("その他", 93)];
    expect(isDominant(tags)).toBe(true);
    const html = renderTagRows(tags);
    expect(rowOf(html, "尊い")).toContain('class="tag-row is-lead is-hero"');
    expect(rowOf(html, "尊い")).toContain("--fs: 72px");
    expect(rowOf(html, "尊い")).toContain("<b>83%</b>全 817 票のうち 682 票");
    expect(html.match(/is-hero/g)).toHaveLength(1);
  });

  // 1 つずつ条件の境目の外に置く。
  it.each([
    ["20 票に足りない", [tag("a", 19)], [tag("a", 20)]],
    ["全体の 40% に足りない", [tag("a", 39), tag("b", 21), tag("c", 20), tag("d", 20)], [tag("a", 40), tag("b", 20), tag("c", 20), tag("d", 20)]],
    ["2 位の 1.5 倍に足りない", [tag("a", 29), tag("b", 20)], [tag("a", 30), tag("b", 20)]],
    ["賛成と反対が割れている", [tag("a", 59, 41)], [tag("a", 65, 35)]],
    ["反対が圧倒的", [tag("a", 0, 100)], [tag("a", 100, 0)]],
  ])("%s時は主役にしない", (_, outside, inside) => {
    expect(isDominant(outside)).toBe(false);
    expect(isDominant(inside)).toBe(true);
    expect(renderTagRows(outside)).toContain("is-lead");
    expect(renderTagRows(outside)).not.toContain("is-hero");
  });

  it("「その他」は多くても主役にも先頭の強い行にもならない", () => {
    expect(isDominant([tag("その他", 500), tag("a", 30)])).toBe(false);
    expect(renderTagRows([tag("その他", 500)])).not.toContain("is-lead");
  });

  it("主役の大きさは字数で決まり、長いタグほど小さい", () => {
    expect(["尊い", "次が気になる", "設定に無理がありすぎる", "俺たちの戦いはこれからだって言いたいだけの回"].map(heroFontSize)).toEqual([72, 56, 40, 30]);
  });
});

describe("レンズで沈んだタグ", () => {
  const actions = (t: ViewTag) => `<div class="tag-actions">賛成 ${t.up}</div>`;
  it("期間・本家のレンズでは 0 票の投票ボタンを、合意・論争では全体の票数だけを出す", () => {
    const zero = renderTagRows([tag("a", 9)], { actions, sunk: [tag("b", 4)], sunkIsZero: true });
    expect(names(zero)).toEqual(["a", "b"]);
    expect(rowOf(zero, "b")).toContain("is-sunk");
    expect(rowOf(zero, "b")).toContain("賛成 0");
    const filtered = renderTagRows([tag("a", 9)], { actions, sunk: [tag("b", 4)], sunkIsZero: false });
    expect(rowOf(filtered, "b")).toContain("全体 4 票");
    expect(rowOf(filtered, "b")).not.toContain("tag-actions");
  });
});

/** ページを 1 つ作り、票を [賛成/反対, 何日前, 本家の票か, 数] で入れる。 */
async function pageWithVotes(tags: Record<string, ["up" | "down", number, 0 | 1, number][]>) {
  const entityId = crypto.randomUUID();
  await env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, 'レンズ', '確かめる')").bind(entityId).run();
  for (const [text, votes] of Object.entries(tags)) {
    const tagId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text) VALUES (?, ?, ?)").bind(tagId, entityId, text).run();
    const insert = env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, created_at, is_bot) VALUES (?, ?, ?, ?, ?)");
    const rows = votes.flatMap(([type, days, bot, n]) =>
      Array.from({ length: n }, () =>
        insert.bind(crypto.randomUUID(), tagId, type, new Date(Date.now() - days * 86_400_000).toISOString(), bot),
      ),
    );
    if (rows.length > 0) await env.DB.batch(rows);
  }
  return entityId;
}

describe("レンズの行列", () => {
  it("listLensCounts は期間と本家を除いた票を一度に数え、以内 + より前 = 全期間になる", async () => {
    const id = await pageWithVotes({ a: [["up", 1, 1, 3], ["up", 20, 1, 5], ["down", 20, 0, 2]], b: [] });
    const [a, b] = (await listLensCounts(env.DB, id)).sort((x, y) => x.tag_text.localeCompare(y.tag_text));
    expect(a.counts).toEqual({
      all: { up: 8, down: 2 },
      recent: { up: 3, down: 0 },
      older: { up: 5, down: 2 },
      site: { up: 0, down: 2 },
    });
    expect(b.counts.all).toEqual({ up: 0, down: 0 });
  });

  it("行は全期間の多い順に固定し、濃さは列ごとの比、20 票に満たない列は数字だけ", async () => {
    const id = await pageWithVotes({
      王道: [["up", 20, 1, 30], ["up", 1, 0, 2]],
      最近の語: [["up", 1, 1, 20], ["up", 20, 1, 1]],
    });
    const counts = await listLensCounts(env.DB, id);
    const html = renderLensMatrix(counts, { ...DEFAULT_VIEW, recent: 1 }, "/p/x");
    expect([...html.matchAll(/<th scope="row"><span>([^<]+)</g)].map((m) => m[1])).toEqual(["王道", "最近の語"]);
    const cells = [...html.matchAll(/<td( [^>]*)?>(\d+)<\/td>/g)].map((m) => [Number(m[2]), m[1] ?? ""] as const);
    expect(cells.map(([n]) => n)).toEqual([32, 2, 30, 2, 21, 20, 1, 0]);
    expect(cells[0][1]).toContain("--h: 0.88"); // 列の最大
    expect(cells[1][1]).toContain("--h: 0.09"); // 7 日以内の列では薄い
    expect(cells[5][1]).toContain("is-now");
    expect(cells[3][1]).not.toContain("--h"); // 本家を除く列は 2 票だけ
  });

  it("見出しは合意・論争を保ったまま期間と本家だけを切り替える", () => {
    const counts = [{ id: "a", tag_text: "a", counts: { all: { up: 3, down: 1 }, recent: { up: 3, down: 0 }, older: { up: 0, down: 1 }, site: { up: 1, down: 0 } } }];
    const html = renderLensMatrix(counts, { recent: 1, consensus: 2, controversy: 0, nobot: 0 }, "/p/x");
    const href = (key: string) => new RegExp(`href="([^"]+)" data-lens-col="${key}"`).exec(html)?.[1];
    expect(href("all")).toBe("/p/x?consensus=2#tag-experience");
    expect(href("older")).toBe("/p/x?recent=2&amp;consensus=2#tag-experience");
    expect(href("site")).toBe("/p/x?consensus=2&amp;nobot=1#tag-experience");
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  describe("列を出す条件", () => {
    const none = { up: 0, down: 0 };
    const three = { up: 3, down: 0 };
    const tag = (counts: object) => [{ id: "a", tag_text: "a", counts: { all: three, recent: three, older: none, site: none, ...counts } }];
    const shown = (counts: object, view: object = {}) =>
      [...renderLensMatrix(tag(counts), { ...DEFAULT_VIEW, ...view }, "/p/x").matchAll(/data-lens-col="(\w+)"/g)].map((m) => m[1]);

    it("票が 0 の列と、全期間と同じ数の列は出さず、差が出たら出る", () => {
      expect(shown({ site: { up: 0, down: 1 } })).toEqual(["all", "site"]);
      expect(shown({ recent: { up: 2, down: 0 }, older: { up: 1, down: 0 } })).toEqual(["all", "recent", "older"]);
      expect(shown({ recent: { up: 2, down: 0 }, older: { up: 1, down: 0 }, site: three })).toEqual(["all", "recent", "older"]);
    });

    it("マスの数は見出しと同じ", () => {
      const html = renderLensMatrix(tag({ site: { up: 0, down: 1 } }), DEFAULT_VIEW, "/p/x");
      expect(html.match(/<td[^>]*>\d+<\/td>/g)).toHaveLength(2);
    });

    it("比べる列が無ければ表ごと出さない", () => {
      expect(renderLensMatrix(tag({}), DEFAULT_VIEW, "/p/x")).toBe("");
      expect(renderLensMatrix(tag({ recent: none, older: three, site: three }), DEFAULT_VIEW, "/p/x")).toBe("");
    });

    it("今見ているレンズの列は残し、両方かけた URL でも全期間へ戻れる", () => {
      expect(shown({}, { nobot: 1 })).toEqual(["all", "site"]);
      expect(shown({}, { recent: 1 })).toEqual(["all", "recent"]);
      expect(shown({}, { recent: 1, nobot: 1 })).toEqual(["all"]);
    });

    it("ページ: 表を出さない時も、期間と本家のボタンへは戻らず、合意と論争だけを残す", async () => {
      const id = await pageWithVotes({ a: [["up", 1, 1, 5]] });
      const html = await (await SELF.fetch(`${BASE}/p/${id}`)).text();
      expect(html).not.toContain('<table class="lens-matrix"');
      expect(html).toContain('data-view="consensus"');
      expect(html).toContain('data-view="controversy"');
      expect(html).not.toContain('data-view="recent"');
      expect(html).not.toContain('data-view="nobot"');
    });
  });

  it("今の列は期間か本家の 1 つ。両方かけた URL では当たる列が無い", () => {
    expect(currentColumn(DEFAULT_VIEW)).toBe("all");
    expect(currentColumn({ ...DEFAULT_VIEW, consensus: 1 })).toBe("all");
    expect(currentColumn({ ...DEFAULT_VIEW, nobot: 1 })).toBe("site");
    expect(currentColumn({ ...DEFAULT_VIEW, recent: 1, nobot: 1 })).toBeNull();
  });

  it("ページ: レンズを切り替えると行が並び替わり、行列の順は変わらない。合意と論争のボタンは残る", async () => {
    const id = await pageWithVotes({
      王道: [["up", 20, 1, 30], ["up", 1, 1, 2]],
      最近の語: [["up", 1, 1, 20]],
      昔だけ: [["up", 20, 1, 5]],
    });
    const load = async (q = "") => (await SELF.fetch(`${BASE}/p/${id}${q}`)).text();
    const base = await load();
    const recent = await load("?recent=1");
    const list = (html: string) => names(html.slice(html.indexOf('class="tag-list"')));
    const matrix = (html: string) => [...html.matchAll(/<th scope="row"><span>([^<]+)</g)].map((m) => m[1]);
    expect(list(base)).toEqual(["王道", "最近の語", "昔だけ"]);
    expect(list(recent)).toEqual(["最近の語", "王道", "昔だけ"]);
    expect(rowOf(recent, "昔だけ")).toContain("is-sunk");
    expect(matrix(base)).toEqual(["王道", "最近の語", "昔だけ"]);
    expect(matrix(recent)).toEqual(matrix(base));
    for (const html of [base, recent]) {
      expect(html).toContain('data-view="consensus"');
      expect(html).toContain('data-view="controversy"');
      expect(html).not.toContain('data-view="recent"');
      expect(html).not.toContain('data-view="nobot"');
    }
  });

  it("本家を除くレンズで 0 票になるタグは行に薄く残し、「票のないタグ」のボタン群へ二重に出さない", async () => {
    const id = await pageWithVotes({ 本家だけ: [["up", 1, 1, 5]], 人も: [["up", 1, 0, 2]], まだ: [] });
    const html = await (await SELF.fetch(`${BASE}/p/${id}?nobot=1`)).text();
    expect(names(html)).toEqual(["人も", "本家だけ"]);
    expect(rowOf(html, "本家だけ")).toContain("賛成 0");
    const chips = html.slice(html.indexOf('class="zero-chips"'), html.indexOf("</div>", html.indexOf('class="zero-chips"')));
    expect(chips).toContain("まだ");
    expect(chips).not.toContain("本家だけ");
  });
});
