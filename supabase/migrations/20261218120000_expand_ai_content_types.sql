-- Expand the ai_content_type enum to match the content types the marketing
-- studio and analysis helpers can generate. Safe to re-run.
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'social_post';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'poster_flyer';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'promo_offer';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'product_launch';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'video_script';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'google_business_post';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'content_plan';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'forecast';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'analysis';
ALTER TYPE public.ai_content_type ADD VALUE IF NOT EXISTS 'photo_tips';
