// メタグモの夜の列の枝を、条件を満たせば本番まで出す（毎晩 02:30、Windows のタスク metagmo-auto-ship）。
// 2026-12-13 Kira 決定: 範囲は「メタグモの夜の列だけ」、条件は「検証が全部通ったら」。根拠は D:\dev\AGENTS.md の例外（2026-12-13）。
//
// 夜の列（Claude）は今までどおり枝に commit するだけで、merge・push・deploy はしない。それをするのはこのスクリプトだけ。
// 本番へ出す枝の条件（1 つでも欠ければ出さず、決裁を待つ）:
//   - 列ファイルの「採否待ち」に載っていて、「未了」と書かれていない（夜の列が終えた的）
//   - [AI-PROPOSED] の commit を含まない（仮の答えで作った枝は Kira の採否を待つ）
//   - apps/worker/migrations/ を変えない（D1 の表の変更は人が当てる）
//   - main へ fast-forward で入る
//   - npm test・typecheck・lint が通る（collector を変えていれば collector の npm test も）
// 出す手順: main へ fast-forward → push → wrangler deploy → 主なページが 200 か確かめる。200 でなければ直前の版へ戻す。
// 1 晩に 1 枝だけ（古い順）。canonical clone（D:\dev\repos\metagmo）で動き、終わったら main に戻す。
//
// 使い方: node ops/auto-ship.mjs [--dry-run]   （--dry-run は検証まで行い、merge・push・deploy・列ファイルの書き換えをしない）

import { execFileSync, execSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(here, "..");
const WORKER = join(REPO, "apps", "worker");
const QUEUE = process.env.METAGMO_QUEUE || "D:\\dev\\agents\\queue\\metagmo.md";
const REPORT_DIR = process.env.METAGMO_SHIP_REPORTS || "D:\\dev\\agents\\reports\\metagmo-auto-ship";
const SITE = "https://metagmo.com";
const HEALTH = ["/", "/manga", "/about", "/sitemap.xml"];
const dryRun = process.argv.includes("--dry-run");

const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
mkdirSync(REPORT_DIR, { recursive: true });
const reportFile = join(REPORT_DIR, `${today}.md`);
const log = (msg) => {
  const line = `- ${new Date().toISOString()} ${dryRun ? "[dry-run] " : ""}${msg}`;
  console.log(line);
  appendFileSync(reportFile, line + "\n");
};

const git = (...args) => execFileSync("git", ["-C", REPO, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const bin = (name) => join(dirname(process.execPath), process.platform === "win32" ? `${name}.cmd` : name);
const sh = (cmd, cwd = REPO) =>
  execSync(cmd, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
const tail = (e) => String(e.stdout || "") + String(e.stderr || e.message || "");
const short = (text, n = 6) => text.split("\n").map((l) => l.trim()).filter(Boolean).slice(-n).join(" / ");

/** 列ファイルの「採否待ち」の節の行。 */
function pendingLines() {
  const text = readFileSync(QUEUE, "utf8");
  const m = /## 採否待ち（枝）\r?\n([\s\S]*?)(?=\r?\n## )/.exec(text);
  return m ? m[1].split(/\r?\n/).filter((l) => l.startsWith("- ")) : [];
}

/** 本番へ出せる枝か。出せない理由（文字列）か null を返す。 */
function reasonToSkip(branch, lines) {
  const line = lines.find((l) => l.includes(branch));
  if (!line) return "列ファイルの採否待ちに無い";
  if (line.includes("未了")) return "採否待ちで「未了」";
  if (Number(git("rev-list", "--count", `main..${branch}`)) === 0) return "main より先の commit が無い";
  try {
    git("merge-base", "--is-ancestor", "main", branch);
  } catch {
    return "main へ fast-forward で入らない（main が先に進んでいる）";
  }
  if (git("log", "--format=%s", `main..${branch}`).split("\n").some((s) => s.includes("[AI-PROPOSED]"))) return "[AI-PROPOSED]（仮の答えの枝。Kira の採否待ち）";
  if (git("diff", "--name-only", `main...${branch}`).split("\n").some((f) => f.startsWith("apps/worker/migrations/"))) return "migration を含む（人が当てる）";
  return null;
}

/** いま本番に出ている版（deployments list の一番新しいもの）。 */
function currentVersion() {
  const out = sh(`"${bin("npx")}" --no-install wrangler deployments list --json`, WORKER);
  const list = JSON.parse(out.slice(out.indexOf("[")));
  return list.sort((a, b) => a.created_on.localeCompare(b.created_on)).at(-1).versions[0].version_id;
}

async function healthy() {
  const bad = [];
  for (const path of HEALTH) {
    try {
      const res = await fetch(`${SITE}${path}?auto-ship=${Date.now()}`, { headers: { "User-Agent": "metagmo-auto-ship" } });
      if (res.status !== 200) bad.push(`${path} ${res.status}`);
    } catch (e) {
      bad.push(`${path} ${e.message}`);
    }
  }
  return bad;
}

/** 列ファイルで、採否待ちの行を「自動で本番へ」の節へ移す。 */
function recordInQueue(branch, sha, version) {
  const text = readFileSync(QUEUE, "utf8");
  const nl = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const i = lines.findIndex((l) => l.startsWith("- ") && l.includes(branch));
  if (i < 0) return;
  const [moved] = lines.splice(i, 1);
  const head = "## 自動で本番へ（2026-12-13 Kira 決定。ops/auto-ship.mjs が出した枝）";
  let h = lines.indexOf(head);
  if (h < 0) {
    const at = lines.findIndex((l) => l.startsWith("## 統合済み"));
    lines.splice(at < 0 ? lines.length : at, 0, head, "");
    h = lines.indexOf(head);
  }
  lines.splice(h + 1, 0, `- ${today} 自動で本番へ（main ${sha}・Worker ${version}）— ${moved.slice(2)}`);
  // 採否待ちが空になったら「（なし）」を置く。
  const p = lines.indexOf("## 採否待ち（枝）");
  if (p >= 0 && !(lines[p + 1] ?? "").startsWith("- ")) lines.splice(p + 1, 0, "- （なし）");
  writeFileSync(QUEUE, lines.join(nl));
}

async function main() {
  if (git("status", "--porcelain")) return log("止めた: canonical clone に未コミットの差分がある（人の作業かもしれないので触らない）");
  if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") return log("止めた: canonical clone が main にいない");
  git("fetch", "origin", "--quiet");
  try {
    git("merge", "--ff-only", "origin/main", "--quiet");
  } catch {
    return log("止めた: 手元の main が origin/main と分岐している（fast-forward できない）");
  }

  const lines = pendingLines();
  const branches = git("for-each-ref", "refs/heads/agent/metagmo", "--sort=committerdate", "--format=%(refname:short)").split("\n").filter(Boolean);
  let target = null;
  for (const b of branches) {
    const why = reasonToSkip(b, lines);
    if (why) {
      if (lines.some((l) => l.includes(b))) log(`出さない: ${b} — ${why}`);
    } else if (!target) target = b;
  }
  if (!target) return log(`出す枝なし（採否待ち ${lines.filter((l) => !l.includes("（なし）")).length} 件）`);

  const sha = git("rev-parse", "--short", target);
  const files = git("diff", "--name-only", `main...${target}`).split("\n");
  log(`候補: ${target} @${sha}（変わるファイル ${files.length}）`);

  // 検証は枝の先で行う。終わったら必ず main に戻す。
  git("switch", "--detach", target, "--quiet");
  try {
    if (files.some((f) => f.endsWith("package-lock.json") || f.endsWith("package.json"))) sh(`"${bin("npm")}" ci --no-audit --no-fund`);
    for (const [name, cmd, cwd] of [
      ["npm test", `"${bin("npm")}" test`, REPO],
      ["typecheck", `"${bin("npm")}" run typecheck`, REPO],
      ["lint", `"${bin("npm")}" run lint`, REPO],
      ...(files.some((f) => f.startsWith("collector/")) ? [["collector の npm test", `"${bin("npm")}" test`, join(REPO, "collector")]] : []),
    ]) {
      try {
        const out = sh(cmd, cwd);
        log(`検証 ${name}: 通過（${short(out, 2)}）`);
      } catch (e) {
        log(`出さない: ${target} — 検証 ${name} が落ちた（${short(tail(e))}）`);
        return;
      }
    }
  } finally {
    git("switch", "main", "--quiet");
  }

  if (dryRun) return log(`ここで ${target} を main へ fast-forward・push・deploy する（dry-run なので止める）`);

  git("merge", "--ff-only", target, "--quiet");
  git("push", "origin", "main", "--quiet");
  log(`main へ統合して push した（${sha}）`);

  let before;
  try {
    before = currentVersion();
  } catch (e) {
    return log(`⚠ deploy しなかった: 今の版を読めない（main は push 済み。${short(tail(e))}）`);
  }
  try {
    sh(`"${bin("npx")}" --no-install wrangler deploy`, WORKER);
  } catch (e) {
    process.exitCode = 1;
    return log(`⚠ deploy が失敗した（main は push 済み・本番は ${before} のまま。${short(tail(e))}）`);
  }
  const after = currentVersion();
  await new Promise((r) => setTimeout(r, 10000));
  const bad = await healthy();
  if (bad.length) {
    try {
      sh(`"${bin("npx")}" --no-install wrangler rollback ${before} -y -m "auto-ship: ${target} のあと ${bad.join(", ")}"`, WORKER);
      log(`⚠ deploy 後に ${bad.join("・")} → 前の版 ${before} へ戻した（main には ${sha} が入ったまま。決裁で直す）`);
    } catch (e) {
      log(`⚠⚠ deploy 後に ${bad.join("・")}、戻すのも失敗した（${short(tail(e))}）。人が見ること`);
    }
    process.exitCode = 1;
    return;
  }
  log(`本番へ出した: Worker ${after}（前は ${before}）。${HEALTH.join("・")} が 200`);
  recordInQueue(target, sha, after);
}

main().catch((e) => {
  try {
    if (git("rev-parse", "--abbrev-ref", "HEAD") !== "main") git("switch", "main", "--quiet");
  } catch {}
  log(`⚠ 失敗: ${short(tail(e))}`);
  process.exitCode = 1;
});
