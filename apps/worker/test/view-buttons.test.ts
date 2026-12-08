import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import {
  currentLensTab,
  nextMode,
  renderLensNote,
  renderLensTabs,
  renderViewButtons,
  viewButtonLinks,
  viewQuery,
  viewSegmentGroups,
  VIEW_BUTTONS,
} from "../src/view-buttons";
import { DEFAULT_VIEW, listTagsByView, parseViewState, type ViewState } from "../src/views";

const NOW = new Date("2026-10-16T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();
const PATH = "/p/abc";

/** リンクの href を、Worker が受け取る時と同じように読み直す。 */
function follow(href: string): ViewState {
  const parsed = parseViewState(new URL(href, "https://example.test").searchParams);
  if (!parsed.ok) throw new Error(`bad view in ${href}`);
  return parsed.view;
}

const linkOf = (view: ViewState, id: keyof ViewState) => viewButtonLinks(view, PATH).find((b) => b.id === id)!;

describe("nextMode", () => {
  it("未押し → 1 回目 → 2 回目 → 未押し を循環する", () => {
    expect(nextMode(0)).toBe(1);
    expect(nextMode(1)).toBe(2);
    expect(nextMode(2)).toBe(0);
  });

  it("状態が 2 つのボタンは 未押し → 1 回目 → 未押し", () => {
    expect(nextMode(0, 2)).toBe(1);
    expect(nextMode(1, 2)).toBe(0);
  });
});

describe("viewQuery", () => {
  it("全部未押しなら値を付けない", () => {
    expect(viewQuery(DEFAULT_VIEW)).toBe("");
  });

  it("未押しの項目は書かず、押された項目だけ書く", () => {
    expect(viewQuery({ recent: 1, consensus: 0, controversy: 2, nobot: 0 })).toBe("?recent=1&controversy=2");
    expect(viewQuery({ ...DEFAULT_VIEW, consensus: 1, nobot: 1 })).toBe("?consensus=1&nobot=1");
  });
});

describe("viewButtonLinks", () => {
  it("試作と同じ 3 ボタンに、BOT の票のボタンを 4 つ目に並べる", () => {
    expect(VIEW_BUTTONS.map((b) => b.label)).toEqual(["直近一週間", "合意", "論争", "BOT の票"]);
    expect(viewButtonLinks(DEFAULT_VIEW, PATH).map((b) => b.stateLabel)).toEqual(["全期間", "すべて", "すべて", "含める"]);
  });

  it("ボタンを状態の数だけ押すと、状態を回って未押しへ戻る", () => {
    for (const { id, states } of VIEW_BUTTONS) {
      let view = DEFAULT_VIEW;
      const seen: string[] = [];
      for (let i = 0; i < states.length; i++) {
        seen.push(linkOf(view, id).stateLabel);
        view = follow(linkOf(view, id).href);
      }
      expect(seen).toEqual([...states]);
      expect(view).toEqual(DEFAULT_VIEW);
      expect(linkOf(view, id).href).toBe(`${PATH}?${id}=1`);
    }
  });

  it("押したボタンだけが進み、他のボタンの状態は保たれる", () => {
    const view: ViewState = { recent: 1, consensus: 2, controversy: 0, nobot: 1 };
    expect(follow(linkOf(view, "controversy").href)).toEqual({ recent: 1, consensus: 2, controversy: 1, nobot: 1 });
    expect(follow(linkOf(view, "consensus").href)).toEqual({ recent: 1, consensus: 0, controversy: 0, nobot: 1 });
    expect(follow(linkOf(view, "nobot").href)).toEqual({ recent: 1, consensus: 2, controversy: 0, nobot: 0 });
  });
});

describe("renderViewButtons（セグメント型）", () => {
  it("4 軸すべての選択肢をセグメントで並べ、現在の視界に is-active と aria-current を付ける", () => {
    const html = renderViewButtons({ recent: 0, consensus: 1, controversy: 2, nobot: 0 }, PATH);
    expect(html).toContain('aria-label="視界ボタン"');
    expect(html.match(/<div class="view-group /g)).toHaveLength(4);
    expect(html).toContain('data-view="recent" data-state="0"');
    expect(html).toContain('class="view-seg is-active state-0" href="/p/abc?consensus=1&amp;controversy=2#tag-experience" data-view="recent" data-option="0" aria-current="true">全期間</a>');
    expect(html).toContain('class="view-seg state-1" href="/p/abc?recent=1&amp;consensus=1&amp;controversy=2#tag-experience" data-view="recent" data-option="1">7日以内</a>');
    expect(html).toContain('class="view-seg state-2" href="/p/abc?recent=2&amp;consensus=1&amp;controversy=2#tag-experience" data-view="recent" data-option="2">7日より前</a>');
    expect(html).toContain('class="view-seg is-active state-1" href="/p/abc?consensus=1&amp;controversy=2#tag-experience" data-view="consensus" data-option="1" aria-current="true">合意</a>');
    expect(html).toContain('class="view-seg is-active state-2" href="/p/abc?consensus=1&amp;controversy=2#tag-experience" data-view="controversy" data-option="2" aria-current="true">決着済み</a>');
    expect(html).toContain('class="view-seg state-1" href="/p/abc?consensus=1&amp;controversy=2&amp;nobot=1#tag-experience" data-view="nobot" data-option="1">除く</a>');
  });

  it("viewSegmentGroups は 1 クリックで任意の状態へ直接飛ぶリンクを返す", () => {
    const groups = viewSegmentGroups({ recent: 0, consensus: 1, controversy: 0, nobot: 0 }, PATH);
    const recent = groups.find((g) => g.id === "recent")!;
    expect(recent.options.map((o) => o.href)).toEqual([
      "/p/abc?consensus=1",
      "/p/abc?recent=1&consensus=1",
      "/p/abc?recent=2&consensus=1",
    ]);
  });

  it("パスに混じった記号はエスケープする", () => {
    expect(renderViewButtons(DEFAULT_VIEW, '/p/"x<')).toContain('href="/p/&quot;x&lt;?recent=1#tag-experience"');
  });
});

describe("雲の上の視界のタブ（2026-12-08）", () => {
  it("4 つのタブを出し、今の視界のタブに印を付ける。BOT の票の状態は保つ", () => {
    const html = renderLensTabs({ recent: 0, consensus: 0, controversy: 1, nobot: 1 }, PATH);
    expect(html).toContain('href="/p/abc?nobot=1#tag-experience" data-tab="all"');
    expect(html).toContain('href="/p/abc?recent=1&amp;nobot=1#tag-experience" data-tab="recent"');
    expect(html).toContain('href="/p/abc?controversy=1&amp;nobot=1#tag-experience" data-tab="controversy" aria-current="true"');
    expect(html.match(/aria-current/g)).toHaveLength(1);
  });

  it("どのタブとも違う組み合わせなら、どのタブにも印を付けない", () => {
    const view: ViewState = { recent: 2, consensus: 1, controversy: 0, nobot: 0 };
    expect(currentLensTab(view)).toBeNull();
    expect(renderLensTabs(view, PATH)).not.toContain("aria-current");
    expect(renderLensNote(view, PATH, 2, 5, "")).toContain("細かい条件で数えています（2 / 5）");
  });

  it("タブを選んだ時は意味と数・すべてに戻すリンク、素の視界では投票の案内を出す", () => {
    const note = renderLensNote({ recent: 0, consensus: 0, controversy: 1, nobot: 0 }, PATH, 3, 8, "x");
    expect(note).toContain("論争：");
    expect(note).toContain("（3 / 8）");
    expect(note).toContain('href="/p/abc#tag-experience">すべてに戻す</a>');
    expect(note).toContain('href="/p/abc?controversy=1&amp;nobot=1#tag-experience">人の票だけで見る</a>');
    const plain = renderLensNote(DEFAULT_VIEW, PATH, 8, 8, "語を押すと 👍・👎 できます。");
    expect(plain).toContain("語を押すと 👍・👎 できます。");
    expect(plain).not.toContain("すべてに戻す");
  });
});

describe("押した後に表示タグが変わる", () => {
  it("ボタンのリンク先の視界で集計すると、タグの組が変わる", async () => {
    const entityId = crypto.randomUUID();
    await env.DB.prepare("INSERT INTO entities (id, title, summary) VALUES (?, 't', 's')").bind(entityId).run();
    const tag = async (text: string, votes: ["up" | "down", string][]) => {
      const id = crypto.randomUUID();
      await env.DB.batch([
        env.DB.prepare("INSERT INTO tags (id, entity_id, tag_text, created_at) VALUES (?, ?, ?, ?)").bind(
          id,
          entityId,
          text,
          daysAgo(30),
        ),
        ...votes.map(([type, at]) =>
          env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type, created_at) VALUES (?, ?, ?, ?)").bind(
            crypto.randomUUID(),
            id,
            type,
            at,
          ),
        ),
      ]);
    };
    // 合意: 全期間で 3 票すべて up（うち 1 票だけ直近）。論争: 2 up 2 down（すべて古い）。
    await tag("合意", [
      ["up", daysAgo(1)],
      ["up", daysAgo(20)],
      ["up", daysAgo(20)],
    ]);
    await tag("論争", [
      ["up", daysAgo(20)],
      ["up", daysAgo(20)],
      ["down", daysAgo(20)],
      ["down", daysAgo(20)],
    ]);
    const texts = async (view: ViewState) =>
      (await listTagsByView(env.DB, entityId, view, NOW)).map((t) => t.tag_text).sort();

    expect(await texts(DEFAULT_VIEW)).toEqual(["合意", "論争"]);
    const consensus = follow(linkOf(DEFAULT_VIEW, "consensus").href);
    expect(await texts(consensus)).toEqual(["合意"]);
    const controversy = follow(linkOf(DEFAULT_VIEW, "controversy").href);
    expect(await texts(controversy)).toEqual(["論争"]);
    const recent = follow(linkOf(DEFAULT_VIEW, "recent").href);
    expect(await texts(recent)).toEqual(["合意"]);
    // 3 回押して未押しへ戻ると、元の組に戻る。
    const back = follow(linkOf(follow(linkOf(consensus, "consensus").href), "consensus").href);
    expect(await texts(back)).toEqual(["合意", "論争"]);
  });
});
