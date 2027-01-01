CREATE OR REPLACE FUNCTION public.create_task_with_assignments(p_title text, p_description text, p_start date, p_end date, p_assigned_to_all boolean, p_user_ids uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid; v_event uuid; v_errors text[] := '{}'; v_name text; v_count int;
  v_ms date := date_trunc('month', p_start)::date;
  v_nms date := (date_trunc('month', p_start) + interval '1 month')::date;
BEGIN
  IF NOT public.is_admin_or_assistant() THEN RAISE EXCEPTION 'NOT_AUTHORIZED'; END IF;
  IF p_user_ids IS NULL OR array_length(p_user_ids, 1) IS NULL THEN RAISE EXCEPTION 'NO_ASSIGNEES'; END IF;
  IF coalesce(trim(p_title), '') = '' THEN RAISE EXCEPTION 'TITLE_REQUIRED'; END IF;
  IF auth.uid() = ANY(p_user_ids) THEN
    RAISE EXCEPTION 'SELF_ASSIGNMENT_FORBIDDEN: another manager must assign your tasks';
  END IF;

  FOREACH v_uid IN ARRAY (SELECT array_agg(DISTINCT x) FROM unnest(p_user_ids) x) LOOP
    PERFORM pg_advisory_xact_lock(hashtext('task_window:' || v_uid::text || ':' || p_start::text || ':' || p_end::text));
    SELECT full_name INTO v_name FROM public.profiles WHERE id = v_uid;
    IF EXISTS (SELECT 1 FROM public.calendar_event_assignments a JOIN public.calendar_events e ON e.id = a.event_id
               WHERE a.user_id = v_uid AND e.event_type = 'task' AND e.start_date = p_start AND e.end_date = p_end) THEN
      v_errors := v_errors || (coalesce(v_name, 'Staff') || ' — already has an assignment for ' || p_start || ' → ' || p_end);
      CONTINUE;
    END IF;
    SELECT count(*) INTO v_count FROM public.calendar_event_assignments a JOIN public.calendar_events e ON e.id = a.event_id
      WHERE a.user_id = v_uid AND e.event_type = 'task' AND e.start_date >= v_ms AND e.start_date < v_nms;
    IF v_count + 1 > 4 THEN
      v_errors := v_errors || (coalesce(v_name, 'Staff') || ' — already has ' || v_count || '/4 Units this month');
    END IF;
  END LOOP;

  IF array_length(v_errors, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'TASK_VALIDATION_FAILED|%', array_to_string(v_errors, '||');
  END IF;

  INSERT INTO public.calendar_events (title, description, start_date, end_date, event_type, visibility, created_by, assigned_to_all)
  VALUES (p_title, coalesce(p_description, ''), p_start, p_end, 'task', 'private', auth.uid(), coalesce(p_assigned_to_all, false))
  RETURNING id INTO v_event;

  INSERT INTO public.calendar_event_assignments (event_id, user_id, submission_status)
  SELECT v_event, x, 'not_started' FROM (SELECT DISTINCT unnest(p_user_ids) x) s;

  RETURN v_event;
END $function$;

CREATE OR REPLACE FUNCTION public.guard_manager_self_assignment()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF auth.uid() = NEW.user_id AND public.is_admin_or_assistant()
     AND (TG_OP = 'INSERT' OR NEW.user_id IS DISTINCT FROM OLD.user_id OR NEW.event_id IS DISTINCT FROM OLD.event_id) THEN
    RAISE EXCEPTION 'SELF_ASSIGNMENT_FORBIDDEN: another manager must assign your tasks';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_manager_self_assignment BEFORE INSERT OR UPDATE OF user_id, event_id
ON public.calendar_event_assignments FOR EACH ROW EXECUTE FUNCTION public.guard_manager_self_assignment();
