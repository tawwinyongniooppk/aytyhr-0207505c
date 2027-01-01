DO $migration$
DECLARE
  original_definition text;
  safe_definition text;
BEGIN
  SELECT pg_get_functiondef('public.refresh_auto_checkout_schedule()'::regprocedure)
    INTO original_definition;
  safe_definition := regexp_replace(original_definition,
    '(fn_url,\s*)''[^'']+''(\s*\))', E'\\1cron_secret\\2', 'g');
  IF safe_definition = original_definition THEN
    RAISE EXCEPTION 'LEGACY_SCHEDULE_LITERAL_REPLACEMENT_UNAVAILABLE';
  END IF;
  EXECUTE safe_definition;
END;
$migration$;