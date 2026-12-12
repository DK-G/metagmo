import { SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import { renderShareNote, shareText, xIntentUrl } from "../src/share";
import { WRITE_HEADERS } from "./write-headers";

// Q-025（D-023）: 票を入れた直後に「X で共有」のリンクを出す。

const BASE = "https://example.com";

async function newEntity(title: string) {
  const res = await SELF.fetch(`${BASE}/api/entities`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify({ title, summary: "共有の試験ページ" }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { entity: { id: string } }).entity.id;
}

async function newTag(entityId: string, tagText: string) {
  const res = await SELF.fetch(`${BASE}/api/entities/${entityId}/tags`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify({ tag_text: tagText }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { tag: { id: string } }).tag.id;
}

describe("共有の部品（share.ts）", () => {
  it("文面は「『題』に『タグ』で 1 票」", () => {
    expect(shareText("作品 第3話", "熱い")).toBe("『作品 第3話』に『熱い』で 1 票");
  });

  it("X の投稿画面の URL に文面とページの URL を符号化して載せる", () => {
    const url = new URL(xIntentUrl("『a&b』に『c』で 1 票", "https://metagmo.com/manga/w/1"));
    expect(url.origin + url.pathname).toBe("https://x.com/intent/post");
    expect(url.searchParams.get("text")).toBe("『a&b』に『c』で 1 票");
    expect(url.searchParams.get("url")).toBe("https://metagmo.com/manga/w/1");
  });

  it("タグの文字は HTML として逃がす", () => {
    const html = renderShareNote("題", "<b>", "https://example.com/p/x");
    expect(html).toContain("「&lt;b&gt;」に 1 票入れました。");
    expect(html).not.toContain("<b>");
    expect(html).toContain('target="_blank" rel="noopener">X で共有</a>');
  });
});

describe("票の後のページ（/p/:id?voted=<タグ id>）", () => {
  it("票を入れて戻った先に「X で共有」が出て、共有の URL は視界の項目を含まない正の URL", async () => {
    const id = await newEntity("共有される題");
    const tagId = await newTag(id, "面白い");
    const vote = await SELF.fetch(`${BASE}/p/${id}/tags/${tagId}/vote?consensus=1`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": crypto.randomUUID() },
      body: new URLSearchParams({ tag_text: "", vote_type: "up", "cf-turnstile-response": "pass" }).toString(),
      redirect: "manual",
    });
    expect(vote.status).toBe(303);
    const html = await (await SELF.fetch(`${BASE}${vote.headers.get("Location")}`)).text();
    const href = /<a href="([^"]+)" target="_blank" rel="noopener">X で共有<\/a>/.exec(html)?.[1];
    expect(href).toBeDefined();
    const intent = new URL(href!.replace(/&amp;/g, "&"));
    expect(intent.searchParams.get("text")).toBe("『共有される題』に『面白い』で 1 票");
    expect(intent.searchParams.get("url")).toBe(`${BASE}/p/${id}`);
  });

  it("voted が無い・別ページのタグ・知らない id なら出さない", async () => {
    const id = await newEntity("出さない");
    await newTag(id, "ふつう");
    const other = await newEntity("別のページ");
    const otherTag = await newTag(other, "よそ");
    for (const q of ["", `?voted=${otherTag}`, "?voted=nope"]) {
      const html = await (await SELF.fetch(`${BASE}/p/${id}${q}`)).text();
      expect(html).not.toContain("X で共有");
    }
  });
});
