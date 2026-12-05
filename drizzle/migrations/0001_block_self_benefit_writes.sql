CREATE OR REPLACE FUNCTION public.guard_no_self_financial_write()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_col text := TG_ARGV[0];
  v_target uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_admin_or_assistant() THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    v_target := (to_jsonb(OLD) ->> v_col)::uuid;
  ELSE
    v_target := (to_jsonb(NEW) ->> v_col)::uuid;
    IF TG_OP = 'UPDATE' AND (to_jsonb(OLD) ->> v_col)::uuid = v_uid THEN
      v_target := v_uid;
    END IF;
  END IF;
  IF v_target = v_uid THEN
    RAISE EXCEPTION 'SELF_CHANGE_FORBIDDEN: another manager must make changes to your own pay, bonus or leave records';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER trg_no_self_write_sma BEFORE INSERT OR UPDATE OR DELETE ON public.salary_manual_additions
  FOR EACH ROW EXECUTE FUNCTION public.guard_no_self_financial_write('user_id');
CREATE TRIGGER trg_no_self_write_smd BEFORE INSERT OR UPDATE OR DELETE ON public.salary_manual_deductions
  FOR EACH ROW EXECUTE FUNCTION public.guard_no_self_financial_write('user_id');
CREATE TRIGGER trg_no_self_write_bonus BEFORE INSERT OR UPDATE OR DELETE ON public.bonus_transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_no_self_financial_write('user_id');
CREATE TRIGGER trg_no_self_write_lmd BEFORE INSERT OR UPDATE OR DELETE ON public.leave_manual_deductions
  FOR EACH ROW EXECUTE FUNCTION public.guard_no_self_financial_write('user_id');
CREATE TRIGGER trg_no_self_write_tasks BEFORE INSERT OR UPDATE ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.guard_no_self_financial_write('assignee_id');

-- Leave balance: privileged users may not raise their own balance.
CREATE OR REPLACE FUNCTION public.guard_leave_balance_self_increase()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.user_id = auth.uid() AND public.is_admin_or_assistant()
     AND (TG_OP = 'INSERT' OR NEW.balance > OLD.balance OR NEW.period_start IS DISTINCT FROM OLD.period_start) THEN
    RAISE EXCEPTION 'SELF_CHANGE_FORBIDDEN: another manager must change your own leave balance';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_guard_leave_balance_self BEFORE INSERT OR UPDATE ON public.leave_balances
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_balance_self_increase();

-- Deductions may not be negative (validation trigger; existing rows untouched).
CREATE OR REPLACE FUNCTION public.guard_manual_deduction_non_negative()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.amount IS NULL OR NEW.amount < 0 THEN
    RAISE EXCEPTION 'INVALID_AMOUNT: deduction amount must be zero or more';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER trg_smd_non_negative BEFORE INSERT OR UPDATE OF amount ON public.salary_manual_deductions
  FOR EACH ROW EXECUTE FUNCTION public.guard_manual_deduction_non_negative();

-- Salaries: an admin may not change financial fields of their own row.
CREATE OR REPLACE FUNCTION public.guard_salary_financial_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  is_admin boolean;
BEGIN
  IF auth.uid() IS NULL AND current_user IN ('service_role','postgres','supabase_admin') THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  ) INTO is_admin;

  IF is_admin AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.bonus,0) <> 0
       OR COALESCE(NEW.manual_deduction,0) <> 0
       OR COALESCE(NEW.deduction_reason,'') <> '' THEN
      RAISE EXCEPTION 'Only another admin can set bonus, manual_deduction, or deduction_reason';
    END IF;
    IF is_admin THEN
      RAISE EXCEPTION 'SELF_CHANGE_FORBIDDEN: another admin must create your own salary row';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.bonus IS DISTINCT FROM OLD.bonus
     OR NEW.manual_deduction IS DISTINCT FROM OLD.manual_deduction
     OR NEW.deduction_reason IS DISTINCT FROM OLD.deduction_reason
     OR NEW.base_salary IS DISTINCT FROM OLD.base_salary
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Only another admin can change financial fields (bonus, manual_deduction, deduction_reason, base_salary)';
  END IF;
  RETURN NEW;
END;
$function$;

-- Attendance: privileged users are treated like staff on their own rows.
CREATE OR REPLACE FUNCTION public.guard_attendance_protected_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  IF is_privileged AND NEW.user_id IS DISTINCT FROM auth.uid()
     AND (TG_OP = 'INSERT' OR OLD.user_id IS DISTINCT FROM auth.uid()) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF COALESCE(NEW.deduction_applied, false) <> false
       OR COALESCE(NEW.late_minutes, 0) <> 0
       OR COALESCE(NEW.early_minutes, 0) <> 0 THEN
      RAISE EXCEPTION 'Staff cannot set deduction_applied / late_minutes / early_minutes on insert';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.late_minutes IS DISTINCT FROM OLD.late_minutes
     OR NEW.early_minutes IS DISTINCT FROM OLD.early_minutes
     OR NEW.deduction_applied IS DISTINCT FROM OLD.deduction_applied
     OR NEW.check_in_time IS DISTINCT FROM OLD.check_in_time
     OR NEW.check_in_lat IS DISTINCT FROM OLD.check_in_lat
     OR NEW.check_in_lng IS DISTINCT FROM OLD.check_in_lng
     OR NEW.check_in_distance IS DISTINCT FROM OLD.check_in_distance
     OR NEW.location_status IS DISTINCT FROM OLD.location_status
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.date IS DISTINCT FROM OLD.date THEN
    RAISE EXCEPTION 'You can only update your own check-out fields';
  END IF;

  IF NEW.check_out_time IS DISTINCT FROM OLD.check_out_time THEN
    NEW.check_out_time := now();
  END IF;
  RETURN NEW;
END;
$function$;

-- Leave requests: no self review.
CREATE OR REPLACE FUNCTION public.guard_leave_request_protected_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  IF is_privileged AND OLD.user_id IS DISTINCT FROM auth.uid() AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RETURN NEW;
  END IF;
  IF NEW.unpaid_salary_deducted IS DISTINCT FROM OLD.unpaid_salary_deducted
     OR NEW.balance_deducted IS DISTINCT FROM OLD.balance_deducted
     OR NEW.status IS DISTINCT FROM OLD.status
     OR NEW.payment_type IS DISTINCT FROM OLD.payment_type
     OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
     OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'Another admin/assistant must review this leave request';
  END IF;
  RETURN NEW;
END;
$function$;

-- Task assignments: no self approval.
CREATE OR REPLACE FUNCTION public.guard_event_assignment_protected_fields()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  is_privileged boolean;
  v_end_date date;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin','assistant')
  ) INTO is_privileged;
  IF is_privileged AND OLD.user_id IS DISTINCT FROM auth.uid() AND NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RETURN NEW;
  END IF;
  IF NEW.approved_by IS DISTINCT FROM OLD.approved_by
     OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
     OR NEW.rejected_by IS DISTINCT FROM OLD.rejected_by
     OR NEW.rejected_at IS DISTINCT FROM OLD.rejected_at
     OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
     OR NEW.auto_approved IS DISTINCT FROM OLD.auto_approved
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.event_id IS DISTINCT FROM OLD.event_id THEN
    RAISE EXCEPTION 'Only another admin/assistant can change assignment review fields';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('approved','rejected') THEN
    RAISE EXCEPTION 'Only another admin/assistant can approve or reject an assignment';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND OLD.submission_status = 'submitted'
     AND NEW.submission_status IN ('not_started','not_submitted','in_progress','overdue') THEN
    RAISE EXCEPTION 'INVALID_TRANSITION: a submitted assignment cannot be moved back';
  END IF;
  IF NEW.submission_status IS DISTINCT FROM OLD.submission_status
     AND NEW.submission_status IN ('in_progress','submitted') THEN
    SELECT ce.end_date INTO v_end_date FROM public.calendar_events ce WHERE ce.id = NEW.event_id;
    IF v_end_date IS NOT NULL AND v_end_date < (now() AT TIME ZONE 'Asia/Yangon')::date THEN
      RAISE EXCEPTION 'DEADLINE_PASSED: Deadline exceeded; this task can no longer be updated';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;

-- Attendance settings: require a known role and no self edits.
CREATE OR REPLACE FUNCTION public.update_staff_attendance_settings(p_staff_id uuid, p_join_date date, p_check_in_time text, p_check_out_time text, p_work_day text, p_work_schedule jsonb)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_role text;
  v_updated_count integer;
BEGIN
  SELECT role INTO v_caller_role FROM public.profiles WHERE id = auth.uid();

  IF auth.uid() IS NULL OR v_caller_role IS NULL OR v_caller_role NOT IN ('admin', 'assistant') THEN
    RAISE EXCEPTION 'Only Admin or Assistant Admin can update staff attendance settings';
  END IF;
  IF p_staff_id = auth.uid() THEN
    RAISE EXCEPTION 'SELF_CHANGE_FORBIDDEN: another manager must change your own attendance settings';
  END IF;

  IF p_check_in_time !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
     OR p_check_out_time !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' THEN
    RAISE EXCEPTION 'Invalid attendance time';
  END IF;

  IF p_work_day NOT IN ('Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')
     OR jsonb_typeof(p_work_schedule) <> 'object' THEN
    RAISE EXCEPTION 'Invalid work schedule';
  END IF;

  UPDATE public.profiles
  SET join_date = p_join_date, check_in_time = p_check_in_time, check_out_time = p_check_out_time,
      work_day = p_work_day, work_schedule = p_work_schedule
  WHERE id = p_staff_id AND role IN ('staff', 'assistant');

  GET DIAGNOSTICS v_updated_count = ROW_COUNT;
  RETURN v_updated_count = 1;
END;
$function$;

-- Profile listings: non-managers see only managers (for alerts) and themselves.
CREATE OR REPLACE FUNCTION public.list_public_profiles()
 RETURNS TABLE(id uuid, full_name text, role text)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY SELECT p.id, p.full_name, p.role FROM public.profiles p
   WHERE public.is_privileged_user() OR p.id = auth.uid() OR p.role IN ('admin','assistant');
END;
$function$;

CREATE OR REPLACE FUNCTION public.list_staff_directory()
 RETURNS TABLE(id uuid, full_name text, role text, sequence integer, class text, work_schedule jsonb, work_day text, check_in_time text, check_out_time text, avatar_url text, join_date date)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH me AS (SELECT public.is_privileged_user() AS priv)
  SELECT p.id, p.full_name, p.role, p.sequence, p.class,
         CASE WHEN me.priv OR p.id = auth.uid() THEN p.work_schedule ELSE '{}'::jsonb END,
         CASE WHEN me.priv OR p.id = auth.uid() THEN p.work_day ELSE NULL END,
         CASE WHEN me.priv OR p.id = auth.uid() THEN p.check_in_time ELSE NULL END,
         CASE WHEN me.priv OR p.id = auth.uid() THEN p.check_out_time ELSE NULL END,
         p.avatar_url,
         CASE WHEN me.priv OR p.id = auth.uid() THEN p.join_date ELSE NULL END
  FROM public.profiles p CROSS JOIN me
  WHERE auth.uid() IS NOT NULL
  ORDER BY p.sequence NULLS LAST, p.full_name;
$function$;

-- Task monitor: non-managers see only their own row.
ALTER FUNCTION public.get_task_status_monitor(date) RENAME TO _task_status_monitor_all;
REVOKE EXECUTE ON FUNCTION public._task_status_monitor_all(date) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.get_task_status_monitor(p_month_start date)
 RETURNS TABLE(user_id uuid, full_name text, sequence integer, new_task integer, in_progress integer, submitted integer, approved integer, overdue integer, reject integer, all_done integer)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT m.* FROM public._task_status_monitor_all(p_month_start) m
  WHERE auth.uid() IS NOT NULL AND (public.is_privileged_user() OR m.user_id = auth.uid());
$function$;
REVOKE EXECUTE ON FUNCTION public.get_task_status_monitor(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_task_status_monitor(date) TO authenticated, service_role;