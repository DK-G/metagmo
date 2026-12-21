import { env } from "cloudflare:test";

// D-038（2026-12-21）: サイトの中（一覧・前後の話・フィード・検索）に出る話は、本家の票が入った話か、作って 3 日たった話だけ。
// 話が出る前提のテストは、ここで票の出どころ（vote_imports）の行を 1 つ足して「本家の票が入った」扱いにする。票そのものは足さない。

const insertImport = (where: string) =>
  `INSERT INTO vote_imports (id, source_id, entity_id, source_url, method, model, sample_size, votes, fetched_at)
   SELECT lower(hex(randomblob(16))), w.source_id, e.entity_id, 'https://pocket.example/comments', 'test', 'test', 0, 0, '2026-12-01T00:00:00.000Z'
     FROM manga_episodes e JOIN manga_works w ON w.id = e.work_id
    WHERE ${where} AND NOT EXISTS (SELECT 1 FROM vote_imports i WHERE i.entity_id = e.entity_id)`;

/** 指定した話を、本家の票が入った扱いにする。 */
export async function markImported(...entityIds: string[]): Promise<void> {
  for (const id of entityIds) await env.DB.prepare(insertImport("e.entity_id = ?")).bind(id).run();
}

/** 作品の話を全部、本家の票が入った扱いにする。 */
export async function markWorkImported(workId: string): Promise<void> {
  await env.DB.prepare(insertImport("e.work_id = ?")).bind(workId).run();
}
