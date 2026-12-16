-- 媒體：衍生圖規格加入首頁主視覺高解析版（只改 media_variants 的 CHECK）。
-- hero-{焦點四位數}-{寬}：依焦點裁成 4:3 的寬螢幕橫幅；hero-full-{寬}：高解析整張圖。
-- 名稱格式與 apps/api/src/modules/content/public-image.ts 的 parseHeroVariant 相同
ALTER TABLE "media_variants" DROP CONSTRAINT "media_variants_variant_check";
ALTER TABLE "media_variants"
  ADD CONSTRAINT "media_variants_variant_check" CHECK (
    "variant" IN ('w400', 'w960', 'w1600', 'w2400')
    OR "variant" ~ '^hero-(full|[0-9]{4})-[0-9]{3,5}$'
  );
