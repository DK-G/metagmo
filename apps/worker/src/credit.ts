import type { Env } from "./index";
import { isBotUserAgent } from "./related";

// Three fixed buckets. No work title, visitor identifier, URL or referrer stored.
export function credit(slot: "work_01153" | "work_other" | "about"): string {
  return `<p style="margin:4px auto;max-width:1160px;padding-inline:${slot === "about" ? "0" : "clamp(18px, 4vw, 40px)"};font-size:16px;line-height:1.6">
<a id="dk-credit" href="https://omotesite.com/?utm_source=metagmo&amp;utm_medium=referral&amp;utm_content=${slot}" style="display:inline-flex;min-height:44px;align-items:center;text-decoration:underline;text-underline-offset:4px">開発：DK</a></p>
<script>
(() => {
  const a = document.getElementById("dk-credit");
  const test = new URLSearchParams(location.search).get("dk_test") === "1";
  if (test) a.href += "&dk_test=1";
  function send(event) {
    fetch("/dk-count/${slot}/" + event + (test ? "/test" : ""), {
      method:"POST", credentials:"omit", keepalive:true, referrerPolicy:"origin"
    }).catch(() => {});
  }
  function shown() {
    if (document.visibilityState !== "visible") return;
    document.removeEventListener("visibilitychange", shown);
    send("view");
  }
  document.addEventListener("visibilitychange", shown);
  shown();
  a.addEventListener("click", () => send("click"));
})();
</script>`;
}

export async function creditEvent(req: Request, env: Env): Promise<Response> {
  const m = /^\/dk-count\/(work_01153|work_other|about)\/(view|click|arrival)(\/test)?$/.exec(new URL(req.url).pathname);
  if (!m || req.method !== "POST") return new Response(null, { status: 404 });
  const origin = m[2] === "arrival" ? "https://omotesite.com" : "https://metagmo.com";
  if (req.headers.get("Origin") !== origin || isBotUserAgent(req.headers.get("User-Agent"))) {
    return new Response(null, { status: 403 });
  }
  await env.DB.prepare(
    "INSERT INTO dk_counts(day,slot,event,testing,n) VALUES(date('now','+9 hours'),?,?,?,1) " +
    "ON CONFLICT(day,slot,event,testing) DO UPDATE SET n=n+1"
  ).bind(m[1], m[2], m[3] ? 1 : 0).run();
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}
