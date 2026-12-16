-- Shared rate-limit buckets so limits hold across every edge-function instance.
-- Used by _shared/rate-limiter.ts sharedRateLimit() for sensitive actions such as
-- M-Pesa deposits. Only the service role can read or call these objects.

CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket text PRIMARY KEY,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  hits integer NOT NULL DEFAULT 0
);

ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.api_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.api_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.consume_rate_limit(
  p_bucket text,
  p_window_seconds integer,
  p_max integer
)
RETURNS TABLE (allowed boolean, remaining integer, retry_after_seconds integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_now timestamptz := now();
  v_window interval := make_interval(secs => GREATEST(COALESCE(p_window_seconds, 60), 1));
  v_max integer := GREATEST(COALESCE(p_max, 1), 1);
  v_row public.api_rate_limits%ROWTYPE;
BEGIN
  IF p_bucket IS NULL OR length(p_bucket) < 3 OR length(p_bucket) > 300 THEN
    RAISE EXCEPTION 'invalid rate limit bucket';
  END IF;

  INSERT INTO public.api_rate_limits AS r (bucket, window_started_at, hits)
  VALUES (left(p_bucket, 300), v_now, 1)
  ON CONFLICT (bucket) DO UPDATE
    SET hits = CASE
          WHEN r.window_started_at + v_window <= v_now THEN 1
          ELSE r.hits + 1
        END,
        window_started_at = CASE
          WHEN r.window_started_at + v_window <= v_now THEN v_now
          ELSE r.window_started_at
        END
  RETURNING * INTO v_row;

  allowed := v_row.hits <= v_max;
  remaining := GREATEST(v_max - v_row.hits, 0);
  retry_after_seconds := GREATEST(
    CEIL(EXTRACT(EPOCH FROM (v_row.window_started_at + v_window - v_now)))::integer,
    0
  );
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_rate_limit(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_rate_limit(text, integer, integer) TO service_role;

-- Housekeeping: drop buckets that have been idle for more than a day.
CREATE OR REPLACE FUNCTION public.prune_api_rate_limits()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted integer;
BEGIN
  DELETE FROM public.api_rate_limits WHERE window_started_at < now() - interval '1 day';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.prune_api_rate_limits() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.prune_api_rate_limits() TO service_role;
