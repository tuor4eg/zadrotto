INSERT INTO provider_settings (media_type, provider_code, enabled, title_search_mode, cover_search_enabled, priority)
VALUES ('music', 'fanart-tv', false, 'off', true, 20)
ON CONFLICT (media_type, provider_code) DO NOTHING;
--> statement-breakpoint
INSERT INTO provider_rate_limits (provider_code) VALUES ('fanart-tv')
ON CONFLICT (provider_code) DO NOTHING;
--> statement-breakpoint
INSERT INTO provider_image_settings (provider_code, proxy_images_enabled) VALUES ('fanart-tv', false)
ON CONFLICT (provider_code) DO NOTHING;
