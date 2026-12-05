// HTML に埋める文字列の逃がし。page.ts から再び書き出していて、どこから読んでも同じ関数。
// 漫画の区画（manga-lead.ts）が page.ts と互いに読み合わないよう、ここに分けた。

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ESCAPES[c]);
