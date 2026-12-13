-- 話のページの固定の語彙に、批判の 2 つと「その他」を足す（2026-12-13 Kira「苦情も何も全ての意見は我々が選別する必要はない」）。
-- 新しい話は src/manga.ts の TAG_VOCAB で作られる。ここでは既にある話のページに同じタグを置く（あれば置かない）。
-- タグの id は他の表と同じく UUID の形にする。
INSERT INTO tags (id, entity_id, tag_text)
SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
       e.entity_id, v.tag_text
FROM manga_episodes e
CROSS JOIN (SELECT '設定に無理がある' AS tag_text UNION ALL SELECT 'ありきたり' UNION ALL SELECT 'その他') v
WHERE NOT EXISTS (SELECT 1 FROM tags t WHERE t.entity_id = e.entity_id AND t.tag_text = v.tag_text);
