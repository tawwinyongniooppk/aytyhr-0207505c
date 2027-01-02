-- The attendance checkout sweep now runs as a managed schedule
-- (payroll-auto-checkout-managed, 15 9 * * * UTC). The old generator rebuilt the
-- same fixed schedule with the legacy vault credential on every profile/settings
-- change, which would recreate an unmanaged job. It becomes a no-op; the existing
-- triggers keep calling it harmlessly.
CREATE OR REPLACE FUNCTION public.refresh_auto_checkout_schedule()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Intentionally empty: schedule is fixed and owned by the managed scheduler.
  RETURN;
END;
$function$;
