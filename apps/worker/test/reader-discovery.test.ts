import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { boundaries } from "../src/work-raster";
import { markWorkImported } from "./listed";

async function read(path: string) {
  const response = await SELF.fetch("https://example.com" + path);
  expect(response.status).toBe(200);
  return response.text();
}

describe("漫画を探して感想を比べる", () => {
  it("同じ傾向が続けば切らず、まとまって変わるところに線を引く", () => {
    expect([...boundaries([[1], [1], [1], [1]])]).toEqual([]);
    expect([...boundaries([[1, 0], [1, 0], [0, 1], [0, 1]])]).toEqual([2]);
  });

  it("検索、話の投票欄、作品の比較表まで実際のルートで確認する", async () => {
    const sql = (s: string) => env.DB.prepare(s);
    await env.DB.batch([
      sql("INSERT INTO manga_sources (id,name,site_url,terms_url,terms_marker) VALUES ('reader','マガポケ','https://example.com','https://example.com/terms','x')"),
      sql("INSERT INTO manga_works (id,source_id,source_title_id,title,title_url,feed_url) VALUES ('rw','reader','1','第七王子と魔術','https://example.com/w','https://example.com/rss')"),
    ]);
    for (const [i, number] of ["２３０", "231", "232", "233", "1230"].entries()) {
      const id = "reader-" + i;
      const title = `【第${number}話】試験`;
      const date = `2026-12-0${i + 1}T00:00:00Z`;
      const tag = i < 2 ? "笑える" : "不穏";
      const n = i === 4 ? 4 : 5;
      await env.DB.batch([
        sql("INSERT INTO entities (id,title,summary) VALUES (?,?,'あらすじ')").bind(id, "第七王子と魔術 " + title),
        sql("INSERT INTO manga_episodes (entity_id,work_id,source_episode_id,title,episode_url,published_at,comments_due_at) VALUES (?,'rw',?,?,'https://example.com/e',?,?)").bind(id, String(i + 1), title, date, date),
        sql("INSERT INTO tags (id,entity_id,tag_text) VALUES (?,?,?)").bind(id, id, tag),
        ...Array.from({ length: n }, (_, j) =>
          sql("INSERT INTO votes (id,tag_id,vote_type,is_bot,ip_address) VALUES (?,?,'up',?,?)").bind(id + "-" + j, id, j < 2 ? 0 : 1, j < 2 ? "secret-reader" : "bot")),
      ]);
      await markWorkImported("rw");
      if (i === 2) expect(await read("/manga/rw")).not.toContain('class="work-raster"');
    }

    for (const term of ["第七王子 230", "第七王子　２３０話", "第230話 笑える", "笑える 230 第七王子"]) {
      const query = "?q=" + encodeURIComponent(term);
      const html = await read("/" + query);
      expect(html).toContain('href="/manga/rw/1"');
      expect(html).toContain('href="/manga/rw"');
      expect(html).not.toContain('href="/manga/rw/5"');
      const result = JSON.parse(await read("/api/entities" + query));
      expect(result.entities.map((e: { id: string }) => e.id)).toEqual(["reader-0"]);
    }
    expect(await read("/?q=" + encodeURIComponent("第七王子 230 不穏"))).toContain("当たるページはありません");
    expect(await read("/manga")).toContain('role="search"');
    const home = await read("/");
    expect(home).toContain("あの話、");
    expect(home.indexOf('role="search"')).toBeLessThan(home.indexOf("漫画の新しい話"));
    const ep = await read("/manga/rw/1");
    expect(ep).toMatch(/<h1>【第２３０話】試験<\/h1>[\s\S]*?id="tag-experience"[\s\S]*?class="vote-up"[\s\S]*?aria-label="ファクト"/);
    const html = await read("/manga/rw");
    expect(html).toContain('class="work-raster"');
    const table = html.split('class="work-raster"')[1].split("</table>")[0];
    expect(table.indexOf("第２３０話")).toBeLessThan(table.indexOf("第233話"));
    expect(table).toContain("中央値 50%");
    expect(table).toContain("↑100%");
    expect(table).toContain("↓0%");
    expect(table).toContain('class="few"');
    expect(table).toContain('class="cut"');
    expect(table.match(/<td>1<meter/g)).toHaveLength(5);
    expect(html).not.toContain("secret-reader");
  });
});
