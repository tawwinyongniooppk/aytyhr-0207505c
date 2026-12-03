-- PROPOSED ONLY — NOT APPLIED. Awaiting explicit approval.
-- Phase 2: persistent Bonus Amount. Does not touch any existing rows.

-- 1) Unpaid-leave fallback salary row: carry persistent config instead of default 0.
CREATE OR REPLACE FUNCTION public.apply_unpaid_leave_salary()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_month_start date; v_base int; v_bonus int; v_day_amount int; v_existing record;
BEGIN
  IF NEW.type <> 'leave' THEN RETURN NEW; END IF;
  v_month_start := date_trunc('month', NEW.date)::date;
  IF NEW.status = 'approved' AND NEW.payment_type = 'unpaid'
     AND COALESCE(NEW.unpaid_salary_deducted,0) = 0 THEN
    SELECT base_salary, bonus_amount INTO v_base, v_bonus FROM public.profiles WHERE id = NEW.user_id;
    v_base := COALESCE(v_base, 300000);
    v_day_amount := GREATEST(0, (v_base / 30)::int);
    SELECT * INTO v_existing FROM public.salaries WHERE user_id = NEW.user_id AND month = v_month_start;
    IF NOT FOUND THEN
      IF v_bonus IS NULL THEN RAISE EXCEPTION 'Bonus configuration unavailable'; END IF;
      INSERT INTO public.salaries (user_id, month, base_salary, current_salary, total_deductions, bonus)
      VALUES (NEW.user_id, v_month_start, v_base, GREATEST(0, v_base - v_day_amount), v_day_amount, v_bonus);
    ELSE
      UPDATE public.salaries SET current_salary = GREATEST(0, current_salary - v_day_amount),
        total_deductions = total_deductions + v_day_amount, last_updated = now()
      WHERE user_id = NEW.user_id AND month = v_month_start;
    END IF;
    NEW.unpaid_salary_deducted := v_day_amount;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND OLD.payment_type = 'unpaid'
     AND COALESCE(OLD.unpaid_salary_deducted,0) > 0
     AND (NEW.status <> 'approved' OR NEW.payment_type <> 'unpaid') THEN
    UPDATE public.salaries SET current_salary = current_salary + OLD.unpaid_salary_deducted,
      total_deductions = GREATEST(0, total_deductions - OLD.unpaid_salary_deducted), last_updated = now()
    WHERE user_id = OLD.user_id AND month = v_month_start;
    NEW.unpaid_salary_deducted := 0;
  END IF;
  RETURN NEW;
END;
$function$;

-- 2) Only genuine current-month Admin edits update the persistent config.
--    Automation (no auth.uid()) and past/future-month rows never overwrite it.
CREATE OR REPLACE FUNCTION public.sync_profile_bonus_amount()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_current_month date := date_trunc('month', (now() AT TIME ZONE 'Asia/Yangon'))::date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin_or_assistant() THEN RETURN NEW; END IF;
  IF NEW.month <> v_current_month OR NEW.bonus IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW.bonus IS DISTINCT FROM OLD.bonus THEN
    UPDATE public.profiles SET bonus_amount = NEW.bonus WHERE id = NEW.user_id;
  END IF;
  RETURN NEW;
END;
$function$;

-- 3) Seeding: new month takes the persistent configured amount (genuine zero stays zero).
CREATE OR REPLACE FUNCTION public.seed_monthly_salaries(p_month date)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_inserted int := 0;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role IN ('admin','it_manager')
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  WITH ins AS (
    INSERT INTO public.salaries (user_id, month, base_salary, current_salary, total_deductions, bonus, manual_deduction)
    SELECT p.id, p_month, COALESCE(p.base_salary, 0),
           COALESCE(p.base_salary, 0) + COALESCE(p.bonus_amount, 0), 0, COALESCE(p.bonus_amount, 0), 0
    FROM public.profiles p
    WHERE p.role = 'staff'
      AND NOT EXISTS (SELECT 1 FROM public.salaries s WHERE s.user_id = p.id AND s.month = p_month)
    RETURNING 1)
  SELECT count(*) INTO v_inserted FROM ins;
  RETURN v_inserted;
END;
$function$;

-- 4) Expose own configured bonus to the staff Salary page fallback (own row only).
DROP FUNCTION IF EXISTS public.get_my_salary_fields();
CREATE FUNCTION public.get_my_salary_fields()
 RETURNS TABLE(base_salary integer, deduction_rate_per_minute integer, late_deduction_per_minute integer,
   early_deduction_per_minute integer, partial_leave_deduction_per_minute integer, overtime_rate_per_minute integer,
   bonus_amount integer)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_role text;
BEGIN
  SELECT role INTO v_role FROM public.profiles WHERE id = auth.uid();
  IF v_role IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_role = 'it_manager' THEN
    RETURN QUERY SELECT NULL::integer, NULL::integer, NULL::integer, NULL::integer, NULL::integer, NULL::integer, NULL::integer;
    RETURN;
  END IF;
  RETURN QUERY SELECT p.base_salary, p.deduction_rate_per_minute, p.late_deduction_per_minute,
    p.early_deduction_per_minute, p.partial_leave_deduction_per_minute, p.overtime_rate_per_minute, p.bonus_amount
    FROM public.profiles p WHERE p.id = auth.uid();
END;
$function$;
REVOKE ALL ON FUNCTION public.get_my_salary_fields() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_salary_fields() TO authenticated;
