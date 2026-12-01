import { env, SELF } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import worker from "../src/index";
import { listTagsByView } from "../src/views";
import { WRITE_HEADERS } from "./write-headers";

// Q-021 の残り・D-019: 通報で隠れたタグ・ファクトを確かめて戻す・消すページ（/admin/reports）。
// 守りは Cloudflare Access（Worker の外）。テストでは ADMIN_REQUIRE_ACCESS="0"（vitest.config.ts）。

const BASE = "https://example.com";

async function newEntity(title: string) {
  const res = await SELF.fetch(`${BASE}/api/entities`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify({ title, summary: "管理ページの試験" }),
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

async function newFact(entityId: string, content: string) {
  const res = await SELF.fetch(`${BASE}/api/entities/${entityId}/facts`, {
    method: "POST",
    headers: WRITE_HEADERS(),
    body: JSON.stringify({ content, source_url: "https://example.org/source" }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as { fact: { id: string } }).fact.id;
}

/** 別々の接続元から n 件の通報を入れる（cleared を渡すと戻し済みにする）。 */
async function addReports(type: "tag" | "fact", id: string, n: number, cleared = false) {
  await env.DB.batch(
    Array.from({ length: n }, () =>
      env.DB.prepare("INSERT INTO reports (id, target_type, target_id, reporter_hash, cleared_at) VALUES (?, ?, ?, ?, ?)").bind(
        crypto.randomUUID(),
        type,
        id,
        crypto.randomUUID(),
        cleared ? "2026-11-01T00:00:00.000Z" : null,
      ),
    ),
  );
}

async function addVotes(tagId: string, up: number) {
  await env.DB.batch(
    Array.from({ length: up }, () =>
      env.DB.prepare("INSERT INTO votes (id, tag_id, vote_type) VALUES (?, ?, 'up')").bind(crypto.randomUUID(), tagId),
    ),
  );
}

const adminHtml = async () => {
  const res = await SELF.fetch(`${BASE}/admin/reports`);
  expect(res.status).toBe(200);
  return res.text();
};

const post = (action: "clear" | "delete", target: string, headers: Record<string, string> = {}) =>
  SELF.fetch(`${BASE}/admin/reports/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
    body: new URLSearchParams({ target }).toString(),
    redirect: "manual",
  });

describe("/admin/reports（Q-021 の残り）", () => {
  it("① 隠れた対象だけが一覧に出る（3 件未満・戻し済みは出ない）", async () => {
    const id = await newEntity("一覧のページ");
    const hiddenTag = await newTag(id, "隠れたタグ一覧");
    const twoTag = await newTag(id, "通報二件のタグ");
    const clearedTag = await newTag(id, "戻し済みのタグ");
    const hiddenFact = await newFact(id, "隠れたファクトの本文");
    await addReports("tag", hiddenTag, 3);
    await addReports("tag", twoTag, 2);
    await addReports("tag", clearedTag, 3, true);
    await addReports("tag", clearedTag, 1);
    await addReports("fact", hiddenFact, 4);

    const html = await adminHtml();
    expect(html).toContain("隠れたタグ一覧");
    expect(html).toContain("隠れたファクトの本文");
    expect(html).toContain("通報 4 件");
    expect(html).toContain("一覧のページ");
    expect(html).toContain(`href="/p/${id}"`);
    expect(html).toContain(`value="tag:${hiddenTag}"`);
    expect(html).toContain(`value="fact:${hiddenFact}"`);
    expect(html).not.toContain("通報二件のタグ");
    expect(html).not.toContain("戻し済みのタグ");
  });

  it("② 「戻す」で cleared_at が入り、/p/:id と視界の集計に再び出る", async () => {
    const id = await newEntity("戻すページ");
    const tagId = await newTag(id, "戻されるタグ");
    await addVotes(tagId, 3);
    await addReports("tag", tagId, 3);
    expect(await (await SELF.fetch(`${BASE}/p/${id}`)).text()).not.toContain("戻されるタグ");
    expect((await listTagsByView(env.DB, id)).map((t) => t.id)).not.toContain(tagId);

    const res = await post("clear", `tag:${tagId}`);
    expect(res.status).toBe(303);
    expect(res.headers.get("Location")).toBe("/admin/reports?done=cleared");

    const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE target_id = ? AND cleared_at IS NULL")
      .bind(tagId)
      .first<{ n: number }>();
    expect(left?.n).toBe(0);
    expect(await (await SELF.fetch(`${BASE}/p/${id}`)).text()).toContain("戻されるタグ");
    expect((await listTagsByView(env.DB, id)).map((t) => t.id)).toContain(tagId);
    expect(await adminHtml()).not.toContain("戻されるタグ");
    expect(await (await SELF.fetch(`${BASE}/admin/reports?done=cleared`)).text()).toContain("戻しました");
  });

  it("③ 「消す」で対象が消える（タグの票も一緒に）", async () => {
    const id = await newEntity("消すページ");
    const tagId = await newTag(id, "消されるタグ");
    const factId = await newFact(id, "消されるファクト");
    await addVotes(tagId, 2);
    await addReports("tag", tagId, 3);
    await addReports("fact", factId, 3);

    expect((await post("delete", `tag:${tagId}`)).status).toBe(303);
    expect((await post("delete", `fact:${factId}`)).status).toBe(303);

    expect(await env.DB.prepare("SELECT 1 FROM tags WHERE id = ?").bind(tagId).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM facts WHERE id = ?").bind(factId).first()).toBeNull();
    expect(await env.DB.prepare("SELECT 1 FROM votes WHERE tag_id = ?").bind(tagId).first()).toBeNull();
    const html = await adminHtml();
    expect(html).not.toContain("消されるタグ");
    expect(html).not.toContain("消されるファクト");
  });

  it("④ ADMIN_REQUIRE_ACCESS=\"1\" では Access のヘッダー無しは 403、有りは 200", async () => {
    const strict = { ...env, ADMIN_REQUIRE_ACCESS: "1" };
    const call = (headers: Record<string, string> = {}) =>
      worker.fetch(new Request(`${BASE}/admin/reports`, { headers }), strict);
    expect((await call()).status).toBe(403);
    expect((await call({ "Cf-Access-Jwt-Assertion": "eyJ.test.jwt" })).status).toBe(200);
    // 値が無い（設定し忘れ）ときも守る側に倒す。
    const { ADMIN_REQUIRE_ACCESS: _drop, ...unset } = strict;
    void _drop;
    expect((await worker.fetch(new Request(`${BASE}/admin/reports`), unset)).status).toBe(403);
    // 書き込みも同じ。
    const del = new Request(`${BASE}/admin/reports/delete`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: "target=tag%3Ax",
    });
    expect((await worker.fetch(del, strict)).status).toBe(403);
  });

  it("⑤ /admin/ は robots.txt で外れ、ページは noindex", async () => {
    const robots = await (await SELF.fetch(`${BASE}/robots.txt`)).text();
    expect(robots).toContain("Disallow: /admin/");
    const res = await SELF.fetch(`${BASE}/admin/reports`);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(await res.text()).toContain('<meta name="robots" content="noindex">');
  });

  it("不正な対象は 400、メソッド違いは 405、別のサイトからの送信は 403、知らない経路は 404", async () => {
    expect((await post("clear", "nope")).status).toBe(400);
    expect((await SELF.fetch(`${BASE}/admin/reports/clear`)).status).toBe(405);
    expect((await SELF.fetch(`${BASE}/admin/reports`, { method: "POST" })).status).toBe(405);
    expect((await post("delete", "tag:x", { Origin: "https://evil.example" })).status).toBe(403);
    expect((await post("clear", "tag:x", { Origin: BASE })).status).toBe(303);
    expect((await SELF.fetch(`${BASE}/admin/nope`)).status).toBe(404);
  });
});
