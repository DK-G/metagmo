// 書く側の画面の部品（Q-013〜）。HTML とその見た目だけを置き、経路は form-routes.ts。
// フォームは JS なしで送れる形（action と method だけ）。JS は Turnstile のウィジェットだけ。
// ウィジェットはフォームの中に項目 cf-turnstile-response を足し、送信で一緒に届く。

import type { WriteRejection } from "./guard";
import { LIMITS } from "./validate";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);

/** フォームの項目名。Turnstile のウィジェットが入れる名前に合わせる。 */
export const TURNSTILE_FIELD = "cf-turnstile-response";

export const TURNSTILE_SCRIPT = `<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>`;

/**
 * 送った後に同じページで出す 1 行と、入力欄に戻す値。
 * form が "fact" ならファクトのフォーム（Q-015）の位置に出し、入力値は fields に入れる。無ければタグのフォーム。
 */
export interface FormNotice {
  message: string;
  value?: string;
  form?: "tag" | "fact";
  fields?: Record<string, string>;
}

/** 書き込みの拒否を、画面に出す 1 行にする。 */
export function rejectionMessage(rejected: WriteRejection): string {
  switch (rejected.error) {
    case "rate_limited": {
      const minutes = Math.max(1, Math.ceil((rejected.retryAfter ?? 60) / 60));
      return `短い間に送った回数が上限を超えました。${minutes} 分ほど待ってからもう一度送ってください。`;
    }
    case "turnstile_failed":
      return "ロボットでないことの確認が済んでいないか、期限が切れました。確認をやり直してから送ってください。";
    case "ip_hash_not_configured":
    case "turnstile_not_configured":
      return "いまは書き込みを受け付けていません（サイトの設定の準備中です）。";
  }
}

/** 入力の誤りを、画面に出す 1 行にする。 */
export function tagInputMessage(reason: string): string {
  if (reason === "too_long") return `タグは ${LIMITS.tagText} 字までです。`;
  return "タグを入力してください。";
}

/** 票の種類が up・down 以外だった時の 1 行。 */
export const VOTE_INPUT_MESSAGE = "賛成か反対のボタンを押して送ってください。";

/**
 * タグ 1 つの賛成・反対ボタン（Q-014）。フォームの外に置き、form 属性でタグのフォーム（id="tag-form"）を送る。
 * こうすると Turnstile のウィジェットはページに 1 つで足りる（押したボタンの formaction が送り先を決める）。
 * formnovalidate で、タグの入力欄が空でも送れる。query は押した時の視界（`?consensus=1` など。無ければ空）。
 */
export function renderVoteButtons(
  entityId: string,
  tag: { id: string; tag_text: string; up: number; down: number },
  query: string,
): string {
  const action = esc(`/p/${encodeURIComponent(entityId)}/tags/${encodeURIComponent(tag.id)}/vote${query}`);
  const name = esc(tag.tag_text);
  const button = (type: "up" | "down", label: string, count: number) =>
    `<button type="submit" form="tag-form" formaction="${action}" formnovalidate name="vote_type" value="${type}" aria-label="「${name}」に${label}（いま ${count} 票）" class="vote-${type}${count === 0 ? " is-zero" : ""}">${label} ${count}</button>`;
  return `<div class="vote-buttons">${button("up", "賛成", tag.up)}${button("down", "反対", tag.down)}</div>`;
}

/** 通報の対象の値が読めなかった時の 1 行（Q-021）。 */
export const REPORT_INPUT_MESSAGE = "通報する対象が分かりませんでした。タグかファクトの「通報」ボタンから送ってください。";

/** 通報を受けた後、`/p/:id?reported=1` の上に出す 1 行（Q-021）。 */
export const REPORT_DONE_NOTE = `<p class="form-done" role="status">通報を受け付けました。別々の接続元から 3 件集まると、確かめるまで隠れます。</p>`;

/**
 * タグかファクト 1 つの「通報」ボタン（Q-021）。投票と同じく form 属性でフォームを送り、Turnstile を借りる。
 * タグはタグのフォーム（id="tag-form"）、ファクトはファクトのフォーム（id="fact-form"）。formnovalidate で入力欄が空でも送れる。
 */
export function renderReportButton(entityId: string, type: "tag" | "fact", id: string, label: string): string {
  const action = esc(`/p/${encodeURIComponent(entityId)}/report`);
  const form = type === "tag" ? "tag-form" : "fact-form";
  const what = type === "tag" ? "タグ" : "ファクト";
  return `<button type="submit" class="report-button" form="${form}" formaction="${action}" formnovalidate name="target" value="${esc(`${type}:${id}`)}" aria-label="${what}「${esc(label)}」を通報する" title="不適切な${what}を通報する（3 件で隠れます）">通報</button>`;
}

/**
 * 票の手間を最少にする確認欄（D-027、2026-12-13 Kira「手間は最少に」）。タグの一覧のすぐ上に置く。
 * - Turnstile は interaction-only: ふつうは見えないまま裏で済み、人の操作が要る時だけここにチェック欄が出る。
 * - トークンは callback でフォームの外の hidden（form="tag-form"）へ入れる。賛成・反対・0 票のタグ・通報・タグの投稿の全部が借りる。
 * - 確認が済む前に押されたら送信を止め、済んだ時に押したボタンのまま送り直す（押し直しは要らない）。
 * - 先頭の見えない「投稿」ボタンは、タグの入力欄で Enter を押した時の既定のボタン（D-030）。これが無いと、
 *   木の順で最初の送信ボタン＝先頭のタグの賛成が押される。
 */
export function renderVoteCheck(siteKey: string | undefined): string {
  const implicit = `<button type="submit" form="tag-form" class="implicit-submit" tabindex="-1" aria-hidden="true">投稿</button>`;
  if (!siteKey) return implicit;
  return `${implicit}<input type="hidden" id="tag-token" name="${TURNSTILE_FIELD}" form="tag-form">
<div class="vote-check" id="vote-check">
<div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-language="ja" data-appearance="interaction-only" data-response-field="false" data-callback="mgTagToken" data-expired-callback="mgTagExpired" data-error-callback="mgTagExpired"></div>
<p class="vote-wait" role="status">確認が済むと、そのまま送ります。</p>
</div>
${VOTE_CHECK_SCRIPT}`;
}

const VOTE_CHECK_SCRIPT = `<script>
(function () {
  var pending = null;
  function token() { return document.getElementById("tag-token"); }
  window.mgTagToken = function (t) {
    var input = token();
    var form = document.getElementById("tag-form");
    if (input) input.value = t;
    if (pending && form) {
      var by = pending;
      pending = null;
      form.requestSubmit(by === true ? undefined : by);
    }
  };
  window.mgTagExpired = function () { var input = token(); if (input) input.value = ""; };
  document.addEventListener("submit", function (e) {
    if (!e.target || e.target.id !== "tag-form") return;
    var input = token();
    if (!input || input.value) return;
    e.preventDefault();
    pending = e.submitter || true;
    var box = document.getElementById("vote-check");
    if (box) { box.classList.add("waiting"); box.scrollIntoView({ block: "center", behavior: "smooth" }); }
  });
})();
</script>`;

/** Turnstile のウィジェット。サイトキーが無ければ置かない（送っても 403 になる）。 */
export function turnstileWidget(siteKey: string | undefined): string {
  if (!siteKey) return "";
  return `<div class="cf-turnstile" data-sitekey="${esc(siteKey)}" data-language="ja"></div>`;
}

/** `/p/:id` の下に置く、タグを足すフォーム。確認欄はタグの一覧の上の renderVoteCheck が持つ（D-027）。 */
export function renderTagForm(
  entityId: string,
  siteKey: string | undefined,
  notice: FormNotice | null = null,
  placeholder = "例: 出典確認が前提",
): string {
  const action = `/p/${encodeURIComponent(entityId)}/tags`;
  const error = notice ? `<p class="form-error" role="alert">${esc(notice.message)}</p>` : "";
  const value = notice?.value ? ` value="${esc(notice.value)}"` : "";
  return `<form class="tag-form" id="tag-form" method="post" action="${esc(action)}">
<label for="tag-input">タグを追加</label>
${error}<div>
<input id="tag-input" name="tag_text" maxlength="${LIMITS.tagText}" required placeholder="${esc(placeholder)}"${value}>
<button type="submit">投稿</button>
</div>
</form>
${siteKey ? TURNSTILE_SCRIPT : ""}`;
}

/** 出典の種別の選択肢（migrations/0001_init.sql の source_type の例）。空は「選ばない」。 */
export const SOURCE_TYPES = ["公式", "一次", "二次"] as const;

/** ファクトの入力の誤りを、画面に出す 1 行にする（Q-015）。field は InputError の項目名。 */
export function factInputMessage(field: string, reason: string): string {
  if (field === "content") {
    return reason === "too_long" ? `ファクトは ${LIMITS.factContent} 字までです。` : "ファクトの本文を入力してください。";
  }
  if (field === "source_url") {
    if (reason === "too_long") return `出典 URL は ${LIMITS.sourceUrl} 字までです。`;
    if (reason === "invalid_url") return "出典 URL は http:// か https:// で始まる URL にしてください。";
    return "出典 URL を入力してください（出典の無いファクトは載せません）。";
  }
  return "出典の種別の指定が正しくありません。";
}

/**
 * `/p/:id` の Facts の下に置く、ファクトを足すフォーム（Q-015）。
 * Turnstile の読み込みはタグのフォームの script に任せ、ここはウィジェットだけ置く（同じページに 2 つ目の script を置かない）。
 */
export function renderFactForm(entityId: string, siteKey: string | undefined, notice: FormNotice | null = null): string {
  const action = `/p/${encodeURIComponent(entityId)}/facts`;
  const error = notice ? `<p class="form-error" role="alert">${esc(notice.message)}</p>` : "";
  const fields = notice?.fields ?? {};
  const url = fields.source_url ? ` value="${esc(fields.source_url)}"` : "";
  const chosen = fields.source_type ?? "";
  const options = ["", ...SOURCE_TYPES]
    .map((t) => `<option value="${esc(t)}"${t === chosen ? " selected" : ""}>${t === "" ? "種別を選ばない" : esc(t)}</option>`)
    .join("");
  return `<form class="fact-form" id="fact-form" method="post" action="${esc(action)}">
<label for="fact-content">ファクトを追加</label>
<p class="form-note">確かめられる事実だけを書き、良い・悪いの判断や推測は書かないでください（それはタグで表します）。</p>
${error}<textarea id="fact-content" name="content" rows="3" maxlength="${LIMITS.factContent}" required placeholder="検証可能な事実を短く入力">${esc(fields.content ?? "")}</textarea>
<input id="fact-source-url" name="source_url" type="url" maxlength="${LIMITS.sourceUrl}" required placeholder="出典 URL（必須）" aria-label="出典 URL"${url}>
<select id="fact-source-type" name="source_type" aria-label="出典の種別">${options}</select>
<button type="submit">追加</button>
${turnstileWidget(siteKey)}
</form>`;
}

/** 書く側の画面の見た目。page-css.ts の .tag-form に足す分だけ。 */
export const FORM_CSS = `
.tag-form {
  display: grid;
  gap: 10px;
  padding: 22px;
  border-top: 1px solid var(--line);
  scroll-margin-top: 96px;
}

.form-error {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--red);
  border-radius: 8px;
  background: #fbf1f1;
  color: var(--red);
  font-size: 14px;
  font-weight: 700;
}

.cf-turnstile {
  min-height: 65px;
}

/* D-027: 確認欄はふつう見えない（interaction-only）。操作が要る時と、確認待ちで押された時だけ場所を取る。 */
.vote-check .cf-turnstile {
  min-height: 0;
}

.vote-check {
  padding-inline: 22px;
}

.vote-wait {
  display: none;
  margin: 0;
  padding: 10px 0;
  color: var(--muted);
  font-size: 13px;
  font-weight: 700;
}

.vote-check.waiting .vote-wait {
  display: block;
}

.implicit-submit {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
  border: 0;
  padding: 0;
}

.fact-form {
  margin-top: 18px;
}

.fact-form select {
  width: 100%;
  padding: 11px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
  color: var(--ink);
}

.form-done {
  margin: 0;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 14px;
  font-weight: 700;
}

.tag-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.report-button {
  flex-shrink: 0;
  min-height: 36px;
  padding: 0 6px;
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
  text-decoration: underline;
  cursor: pointer;
}

.fact-item .report-button {
  margin-left: 12px;
  padding: 0;
}

.form-note {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
}
`;
