import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { WRITE_HEADERS } from "./write-headers";
import { certainty, cloudScale, diffSize, escapeHtml, factLabel, wordSize } from "../src/page";

const BASE = "https://example.com";

const get = (path: string, init?: RequestInit) => SELF.fetch(`${BASE}${path}`, init);
const post = (path: string, body: unknown) =>
  SELF.fetch(`${BASE}${path}`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify(body),
  });

async function newEntity(title: string, summary: string) {
  const res = await post("/api/entities", { title, summary });
  expect(res.status).toBe(201);
  return ((await res.json()) as { entity: { id: string } }).entity.id;
}

async function newTag(entityId: string, tagText: string, ups: number, downs: number) {
  const res = await post(`/api/entities/${entityId}/tags`, { tag_text: tagText });
  const tagId = ((await res.json()) as { tag: { id: string } }).tag.id;
  for (let i = 0; i < ups; i++) await post(`/api/tags/${tagId}/vote`, { vote_type: "up" });
  for (let i = 0; i < downs; i++) await post(`/api/tags/${tagId}/vote`, { vote_type: "down" });
  return tagId;
}

async function newFact(entityId: string, content: string, status?: string) {
  const res = await post(`/api/entities/${entityId}/facts`, { content, source_url: "https://www.mext.go.jp/" });
  const factId = ((await res.json()) as { fact: { id: string } }).fact.id;
  if (status) await env.DB.prepare("UPDATE facts SET status = ? WHERE id = ?").bind(status, factId).run();
  return factId;
}

/** ワードクラウドの中の語ごとの大きさ（px）を、出てくる順に返す。 */
function cloudSizes(html: string): Array<[string, number]> {
  const cloud = html.slice(html.indexOf('class="cloud"'), html.indexOf('class="tag-list"'));
  return [...cloud.matchAll(/--size: (\d+)px"[^>]*>([^<]+)<small>/g)].map((m) => [m[2], Number(m[1])]);
}

describe("ページ表示（/p/:id）", () => {
  it("タイトル・要約・ファクト・タグが HTML に入る", async () => {
    const id = await newEntity("生成AIと学習", "事実と印象を分けて見えるようにする試験ページ。");
    await newFact(id, "文部科学省は利用場面に応じた扱いを求めている。");
    await newTag(id, "出典確認が前提", 3, 1);

    const res = await get(`/p/${id}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    const html = await res.text();
    expect(html).toContain("<h1>生成AIと学習</h1>");
    expect(html).toContain("事実と印象を分けて見えるようにする試験ページ。");
    expect(html).toContain("文部科学省は利用場面に応じた扱いを求めている。");
    expect(html).toContain('href="https://www.mext.go.jp/"');
    expect(html).toContain("出典確認が前提");
    expect(html).toContain("<title>生成AIと学習 | メタグモ</title>");
  });

  it("検索結果と X のカード向けの meta が入る", async () => {
    const id = await newEntity("地方観光とSNS", "利益と負担を分けて眺めるページ。");
    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain('<meta property="og:title" content="地方観光とSNS">');
    expect(html).toContain('<meta property="og:description" content="利益と負担を分けて眺めるページ。">');
    expect(html).toContain(`<link rel="canonical" href="${BASE}/p/${id}">`);
    expect(html).toContain('<meta name="twitter:card" content="summary">');
  });

  it("審査待ちのファクトは出し、却下は出さない", async () => {
    const id = await newEntity("審査", "ファクトの出し分け");
    await newFact(id, "審査待ちのファクト");
    await newFact(id, "承認済みのファクト", "approved");
    await newFact(id, "却下されたファクト", "rejected");

    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain("審査待ちのファクト");
    expect(html).toContain("承認済みのファクト");
    expect(html).not.toContain("却下されたファクト");
    expect(html.match(/class="fact-item"/g)).toHaveLength(2);
  });

  it("ファクトは項目名だけを見せ、押すと中身と出典が開く（2026-12-14）", async () => {
    const id = await newEntity("畳む", "ファクトを畳む");
    await newFact(id, "2025 年度に指針が改訂された。翌年から適用。");
    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain('<details class="fact-item"><summary><span class="fact-label">2025 年度に指針が改訂された</span></summary>');
    expect(html).not.toMatch(/<details class="fact-item" open/);
    expect(html).toMatch(/<div class="fact-body"><p>2025 年度に指針が改訂された。翌年から適用。<\/p>/);
  });

  it("ワードクラウドの語の大きさは総票数、濃さは偏りの確かさで決まり、反対寄りは別の色（D-012）", async () => {
    const id = await newEntity("大きさ", "総票数で語の大きさが変わる");
    await newTag(id, "割れている", 3, 3); // 6 票・z 0
    await newTag(id, "賛成寄り", 4, 0); // 4 票・z 2
    await newTag(id, "反対寄り", 0, 2); // 2 票・z 1.41
    await newTag(id, "票なし", 0, 0); // 0 票

    const html = await (await get(`/p/${id}`)).text();
    const sizes = Object.fromEntries(cloudSizes(html));
    // 0 票のタグは雲には出さず、下のボタン群に置く（2026-12-14）。
    expect(sizes).toEqual({ 割れている: 56, 賛成寄り: 43, 反対寄り: 31 });
    expect(html).toMatch(/class="cloud-word" style="--sure: 0;[^>]*>割れている/);
    expect(html).toMatch(/class="cloud-word" style="--sure: 0.67;[^>]*>賛成寄り/);
    expect(html).toMatch(/class="cloud-word negative" style="--sure: 0.47;[^>]*>反対寄り/);
    // 読み方の説明は「詳しい図」の中に畳む（2026-12-14 ミニマル案）。
    expect(html).toMatch(/<details class="analysis-fold"><summary>詳しい図<\/summary>\n<p class="cloud-legend">雲の語の大きさは票の総数（賛成 \+ 反対）/);
  });

  it("入力の文字は HTML として解釈させない", async () => {
    const id = await newEntity('<script>alert("x")</script>', "a & b");
    await newTag(id, "<b>太字</b>", 1, 0);
    const html = await (await get(`/p/${id}`)).text();
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<b>太字</b>");
    expect(html).toContain("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(html).toContain("a &amp; b");
  });

  it("http(s) でない出典はリンクにしない", async () => {
    const id = await newEntity("出典", "古い値が入っていても");
    const factId = await newFact(id, "変な出典");
    await env.DB.prepare("UPDATE facts SET source_url = ? WHERE id = ?").bind("javascript:alert(1)", factId).run();
    const html = await (await get(`/p/${id}`)).text();
    expect(html).not.toContain("javascript:");
  });

  it("タグもファクトも無いページは空の案内を出す", async () => {
    const id = await newEntity("空", "まだ何も無い");
    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain("ファクトはまだありません。");
    expect(html).toContain("この視界に一致するタグはまだありません。");
  });

  it("無いページは 404、GET 以外は 405", async () => {
    expect((await get("/p/no-such-page")).status).toBe(404);
    expect((await get("/p/%E0%A4%A")).status).toBe(404);
    const id = await newEntity("メソッド", "GET だけ");
    const res = await get(`/p/${id}`, { method: "POST" });
    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET");
  });
});

describe("部品", () => {
  it("cloudScale は 1 語が突出したページで大きく、長いタグが拮抗するページで今までの大きさに収める", () => {
    // 本番の話のページの形: 2 字の語が最大、残り 9 語は小さい。
    const skewed = [{ chars: 2, size: 56 }, ...Array.from({ length: 9 }, () => ({ chars: 6, size: 20 }))];
    expect(cloudScale(skewed)).toBe(1.7);
    // 見本のページの形: 9 字前後の語が 8 つ、どれも大きい。
    const even = Array.from({ length: 8 }, () => ({ chars: 9, size: 46 }));
    expect(cloudScale(even)).toBe(0.85);
    // 間は広さに応じて連続に決まり、語が無ければ 1。
    expect(cloudScale([{ chars: 8, size: 50 }, { chars: 6, size: 40 }, { chars: 6, size: 36 }, { chars: 5, size: 30 }])).toBe(1.42);
    expect(cloudScale([])).toBe(1);
  });

  it("wordSize は総票数を 18〜56 に写す", () => {
    expect(wordSize(0, 10)).toBe(18);
    expect(wordSize(10, 10)).toBe(56);
    expect(wordSize(5, 10)).toBe(37);
    expect(wordSize(0, 0)).toBe(18);
  });

  it("certainty は z = |up − down| ÷ √(up + down) を 0〜3 で 0〜1 に写す", () => {
    expect(certainty(10, 10)).toBe(0);
    expect(certainty(18, 2)).toBe(1); // z 3.58 → 上限
    expect(certainty(1, 0)).toBe(0.33);
    expect(certainty(0, 9)).toBe(1); // z 3 ちょうど
    expect(certainty(0, 0)).toBe(0);
  });

  it("escapeHtml は 5 文字を置き換える", () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });
});

/** タグ一覧（.tag-list）に出たタグ名を、出てくる順に返す。 */
function listedTags(html: string): string[] {
  const list = html.slice(html.indexOf('class="tag-list"'));
  return [...list.matchAll(/<h3>([^<]+)<\/h3>/g)].map((m) => m[1]);
}

/** 視界グループ 1 つ分の HTML を返す。 */
function viewGroup(html: string, id: string): string {
  const m = new RegExp(`<div class="view-group[^>]*data-view="${id}"[^>]*>[\\s\\S]*?<\\/div>\\n<\\/div>`).exec(html);
  expect(m).not.toBeNull();
  return m![0];
}

describe("ページの視界ボタン（/p/:id?consensus= など）", () => {
  it("既定ではボタン 3 つが未押しで、各選択肢への直接リンクを持つ", async () => {
    const id = await newEntity("視界ボタンの既定", "未押しの確認。");
    await newTag(id, "合意される語", 4, 0);
    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain('<nav class="view-controls" aria-label="視界ボタン">');
    for (const view of ["recent", "consensus", "controversy"]) {
      expect(viewGroup(html, view)).toContain('data-state="0"');
    }
    expect(viewGroup(html, "consensus")).toContain(`href="/p/${id}?consensus=1#tag-experience"`);
    expect(viewGroup(html, "consensus")).toContain(`href="/p/${id}?consensus=2#tag-experience"`);
    expect(html).toContain('data-lens="default"');
  });

  it("?consensus=1 で合意が state-1 になり、表示タグと背景に沈むゴーストタグが分かれる", async () => {
    const id = await newEntity("視界ボタンの合意", "合意の確認。");
    await newTag(id, "合意される語", 4, 0);
    await newTag(id, "拒否される語", 0, 4);
    await newTag(id, "割れる語", 2, 2);

    const base = await (await get(`/p/${id}`)).text();
    expect(listedTags(base).sort()).toEqual(["割れる語", "合意される語", "拒否される語"].sort());

    const res = await get(`/p/${id}?consensus=1`);
    expect(res.status).toBe(200);
    const html = await res.text();
    const consensus = viewGroup(html, "consensus");
    expect(consensus).toContain("view-group state-1 is-engaged");
    expect(consensus).toContain(`href="/p/${id}?consensus=2#tag-experience"`);
    expect(consensus).toContain('<strong class="view-group-current">合意</strong>');
    // 他の軸のセグメントは今の視界を保ったまま、自分だけ切り替える。
    expect(viewGroup(html, "recent")).toContain(`href="/p/${id}?recent=1&amp;consensus=1#tag-experience"`);
    expect(listedTags(html)).toEqual(["合意される語"]);
    // アクティブ視界バーとファインダー演出、および背景に沈んだゴーストタグが出る。
    expect(html).toContain('data-lens="active"');
    expect(html).toContain('data-remove-view="consensus"');
    expect(html).toContain('class="cloud-ghosts"');
    expect(html).toContain('class="cloud-word is-ghost"');
    // canonical は視界の値を付けない。
    expect(html).toContain(`<link rel="canonical" href="${BASE}/p/${id}">`);
  });

  it("?consensus=2・?controversy=1 もそれぞれのタグに絞る", async () => {
    const id = await newEntity("視界ボタンの拒否と論争", "2 回目と論争の確認。");
    await newTag(id, "合意される語", 4, 0);
    await newTag(id, "拒否される語", 0, 4);
    await newTag(id, "割れる語", 2, 2);

    const rejected = await (await get(`/p/${id}?consensus=2`)).text();
    expect(viewGroup(rejected, "consensus")).toContain("state-2 is-engaged");
    expect(viewGroup(rejected, "consensus")).toContain(`href="/p/${id}#tag-experience"`);
    expect(listedTags(rejected)).toEqual(["拒否される語"]);

    const disputed = await (await get(`/p/${id}?controversy=1`)).text();
    expect(viewGroup(disputed, "controversy")).toContain("state-1 is-engaged");
    expect(listedTags(disputed)).toEqual(["割れる語"]);
  });

  it("不正な視界の値は 400", async () => {
    const id = await newEntity("視界ボタンの不正値", "400 の確認。");
    for (const q of ["?consensus=3", "?recent=x", "?controversy="]) {
      const res = await get(`/p/${id}${q}`);
      expect(res.status).toBe(400);
      expect(res.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    }
  });
});

/** 差の 1 段（diff-up / diff-down）に出たタグ名と大きさ（px）を、出てくる順に返す。 */
function diffRow(html: string, row: "diff-up" | "diff-down"): Array<[string, number]> {
  const start = html.indexOf(`class="diff-row ${row}"`);
  expect(start).toBeGreaterThan(-1);
  const end = html.indexOf("</div></div>", start);
  return [...html.slice(start, end).matchAll(/--size: (\d+)px"[^>]*>([^<]+)<em>/g)].map((m) => [m[2], Number(m[1])]);
}

describe("ページの「全体との差」（Q-011）", () => {
  it("既定の表示はワードクラウドのままで、差は閉じた <details> に入り、ボタンを押すよう 1 行出す", async () => {
    const id = await newEntity("差の既定", "未押しの確認。");
    await newTag(id, "合意される語", 4, 0);
    const html = await (await get(`/p/${id}`)).text();
    expect(html).toContain('<div class="cloud" aria-label="タグワードクラウド">');
    expect(html).toContain('<details class="view-diff">');
    expect(html).not.toContain('<details class="view-diff" open');
    expect(html).toContain("視界ボタンを押すと");
    expect(html).not.toContain('class="diff-row');
  });

  it("視界で上がったタグが上段、下がったタグが下段に入り、変わらないタグは出ない", async () => {
    const id = await newEntity("差の 2 段", "合意の視界との差。");
    // 全体の票は 4 + 4 + 4 = 12。合意の視界に残るのは「合意される語」だけ。
    await newTag(id, "合意される語", 4, 0);
    await newTag(id, "拒否される語", 0, 4);
    await newTag(id, "割れる語", 2, 2);

    const html = await (await get(`/p/${id}?consensus=1`)).text();
    expect(diffRow(html, "diff-up").map(([t]) => t)).toEqual(["合意される語"]);
    expect(diffRow(html, "diff-down").map(([t]) => t).sort()).toEqual(["割れる語", "拒否される語"].sort());
    expect(html).toContain("33% → 100%");
    expect(html).toContain("33% → 0%");
  });

  it("語の大きさは差の大きさで、差の大きい語ほど大きい", async () => {
    const id = await newEntity("差の大きさ", "論争の視界との差。");
    // 全体: 大 8 票・中 4 票・小 4 票 = 16。論争の視界（30〜70%）に残るのは「割れる大」と「割れる小」。
    await newTag(id, "割れる大", 4, 4);
    await newTag(id, "合意の中", 4, 0);
    await newTag(id, "割れる小", 2, 2);

    const html = await (await get(`/p/${id}?controversy=1`)).text();
    // 視界: 大 8/12・小 4/12。差は 大 +0.167・小 +0.083・中 −0.25。
    const up = Object.fromEntries(diffRow(html, "diff-up"));
    const down = Object.fromEntries(diffRow(html, "diff-down"));
    expect(Object.keys(up).sort()).toEqual(["割れる大", "割れる小"].sort());
    expect(Object.keys(down)).toEqual(["合意の中"]);
    expect(down["合意の中"]).toBe(56);
    expect(up["割れる大"]).toBeGreaterThan(up["割れる小"]);
    expect(down["合意の中"]).toBeGreaterThan(up["割れる大"]);
  });

  it("比率が全く変わらなければ、2 段とも「ありません」を出す", async () => {
    const id = await newEntity("差なし", "全タグが視界に残る。");
    await newTag(id, "合意 A", 4, 0);
    await newTag(id, "合意 B", 3, 0);
    const html = await (await get(`/p/${id}?consensus=1`)).text();
    expect(diffRow(html, "diff-up")).toEqual([]);
    expect(diffRow(html, "diff-down")).toEqual([]);
    expect(html).toContain("この視界で比率の上がったタグはありません。");
    expect(html).toContain("この視界で比率の下がったタグはありません。");
  });

  it("視界に票が 1 つも無ければ、2 段を出さず比べられない旨の 1 行だけ出す（D-007）", async () => {
    const id = await newEntity("票が新しいだけ", "一週間より前の票が無い。");
    await newTag(id, "新しい票", 3, 0);
    // 票はすべて今入れたので、?recent=2（一週間より前の票だけ）には票が無い。
    const html = await (await get(`/p/${id}?recent=2`)).text();
    expect(html).toContain("この視界には票が 1 つも無いので、全体と比べられません。");
    expect(html).not.toContain('class="diff-row');
    expect(html).not.toContain("下がったタグはありません");
  });

  it("直近一週間の視界だけ、大きさが偶然の揺れで割った差だと書き添える（D-008）", async () => {
    const id = await newEntity("書き添え", "直近とそれ以外。");
    await newTag(id, "タグ", 2, 0);
    const recent = await (await get(`/p/${id}?recent=1`)).text();
    const consensus = await (await get(`/p/${id}?consensus=1`)).text();
    expect(recent).toContain("偶然に出る揺れで差を割った値です。");
    expect(consensus).not.toContain("偶然に出る揺れ");
  });
});

describe("diffSize", () => {
  it("差の大きさを 18〜56 に写し、最大が 0 なら 18", () => {
    expect(diffSize(0.25, 0.25)).toBe(56);
    expect(diffSize(-0.25, 0.25)).toBe(56);
    expect(diffSize(0.125, 0.25)).toBe(37);
    expect(diffSize(0, 0)).toBe(18);
  });
});

describe("factLabel（畳んだファクトの項目名）", () => {
  it("最初の文を取り、20 字を超えたら切って … を付ける", () => {
    expect(factLabel("短い。続き")).toBe("短い");
    expect(factLabel("あいうえおかきくけこさしすせそたちつてとなにぬ")).toBe("あいうえおかきくけこさしすせそたちつてと…");
    expect(factLabel("句点なし")).toBe("句点なし");
  });
});
