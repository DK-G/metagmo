import { env, SELF } from "cloudflare:test";
import { it, expect } from "vitest";
import { credit } from "../src/credit";

it("keeps test events out of production counts and validates origins", async () => {
  const post = (path: string, origin = "https://metagmo.com") =>
    SELF.fetch("https://metagmo.com/dk-count/" + path, {
      method: "POST", headers: { Origin: origin, "User-Agent": "Mozilla/5.0 Mobile Safari" },
    });
  expect((await post("about/view/test")).status).toBe(204);
  expect((await post("about/click/test")).status).toBe(204);
  expect((await post("about/arrival/test")).status).toBe(403);
  expect((await post("about/arrival/test", "https://omotesite.com")).status).toBe(204);
  expect((await post("invalid/view")).status).toBe(404);
  expect((await post("about/view", "https://example.org")).status).toBe(403);
  const sum = (test: number) => env.DB.prepare("SELECT COALESCE(SUM(n),0) AS total FROM dk_counts WHERE testing=?").bind(test).first("total");
  expect(await sum(1)).toBe(3);
  expect(await sum(0)).toBe(0);
  await post("work_other/view");
  await post("work_other/view");
  expect(await sum(0)).toBe(2);
  expect(credit("work_other")).toContain("utm_content=work_other");
});
