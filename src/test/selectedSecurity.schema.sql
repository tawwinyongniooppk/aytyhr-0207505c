CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE ROLE authenticated;
CREATE TABLE profiles(id uuid PRIMARY KEY, role text, work_day text, check_in_time text, work_schedule jsonb);
INSERT INTO profiles(id,role) VALUES ('00000000-0000-4000-8000-000000000001','admin'),('00000000-0000-4000-8000-000000000002','assistant'),('00000000-0000-4000-8000-000000000003','staff'),('00000000-0000-4000-8000-000000000004','it_manager');
CREATE TABLE app_settings(key text,value text);
CREATE TABLE leave_balances(user_id uuid PRIMARY KEY,balance numeric,period_start date,updated_at timestamptz DEFAULT now());
CREATE TABLE leave_requests(id int GENERATED ALWAYS AS IDENTITY,user_id uuid,type text DEFAULT 'leave',status text DEFAULT 'pending',payment_type text DEFAULT 'paid',balance_deducted boolean DEFAULT false,unpaid_salary_deducted int DEFAULT 0,reviewed_by uuid,reviewed_at timestamptz,date date,half_period text);
CREATE TABLE leave_manual_deductions(id int GENERATED ALWAYS AS IDENTITY,user_id uuid,days numeric);
CREATE TABLE tasks(id int GENERATED ALWAYS AS IDENTITY,assignee_id uuid,assigned_by uuid,submission_status text DEFAULT 'submitted',approved_at timestamptz,approved_by uuid,rejected_by uuid,rejected_at timestamptz,rejection_reason text,auto_approved boolean DEFAULT false,due_date date,created_at timestamptz DEFAULT now());
CREATE TABLE calendar_events(id uuid DEFAULT gen_random_uuid(),created_by uuid,end_date date);
CREATE TABLE calendar_event_assignments(id int GENERATED ALWAYS AS IDENTITY,event_id uuid,user_id uuid,submission_status text DEFAULT 'submitted',approved_at timestamptz,approved_by uuid,rejected_by uuid,rejected_at timestamptz,rejection_reason text,auto_approved boolean DEFAULT false,submitted_at timestamptz);
CREATE TABLE attendance(user_id uuid,date date,check_in_time timestamptz,late_minutes int DEFAULT 0,early_minutes int DEFAULT 0,deduction_applied boolean DEFAULT false);
CREATE TABLE overtime_requests(user_id uuid,status text DEFAULT 'pending',start_at timestamptz,end_at timestamptz,minutes int,rate_per_minute int,amount int,reviewed_by uuid,reviewed_at timestamptz);
CREATE TABLE notifications(id int GENERATED ALWAYS AS IDENTITY,status text DEFAULT 'draft',sent_at timestamptz,sent_count int DEFAULT 0,failed_count int DEFAULT 0,last_error text,title text);
CREATE TABLE yearly_bonus_progress(user_id uuid,assigned_units int);
CREATE TABLE salaries(user_id uuid,base_salary int);
ALTER TABLE yearly_bonus_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE salaries ENABLE ROW LEVEL SECURITY;
CREATE POLICY yearly_bonus_progress_select ON yearly_bonus_progress FOR SELECT TO authenticated USING (true);
CREATE POLICY "Read own salary or admin or it manager" ON salaries FOR SELECT TO authenticated USING (true);
GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT SELECT ON profiles,yearly_bonus_progress,salaries TO authenticated;
CREATE TABLE fcm_tokens(user_id uuid,token text);
CREATE OR REPLACE FUNCTION public.apply_leave_balance_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_current_period date;
  v_units numeric;
BEGIN
  IF NEW.type NOT IN ('leave','half_leave') THEN
    RETURN NEW;
  END IF;
  v_units := CASE WHEN NEW.type = 'leave' THEN 1 ELSE 0.5 END;

  v_current_period := make_date(
    CASE WHEN extract(month FROM CURRENT_DATE)::int >= 6 THEN extract(year FROM CURRENT_DATE)::int ELSE extract(year FROM CURRENT_DATE)::int - 1 END,
    6, 1
  );

  IF (
       (TG_OP = 'UPDATE' AND OLD.status <> 'approved' AND NEW.status = 'approved')
    OR (TG_OP = 'INSERT' AND NEW.status = 'approved')
  ) AND COALESCE(NEW.payment_type, 'paid') = 'paid' AND NOT COALESCE(NEW.balance_deducted, false) THEN
    INSERT INTO public.leave_balances (user_id, balance, period_start)
    VALUES (NEW.user_id, 10, v_current_period)
    ON CONFLICT (user_id) DO NOTHING;

    UPDATE public.leave_balances
    SET balance = GREATEST(balance - v_units, 0),
        updated_at = now()
    WHERE user_id = NEW.user_id;

    NEW.balance_deducted := true;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.status = 'approved' AND NEW.status <> 'approved' AND OLD.balance_deducted THEN
    UPDATE public.leave_balances
    SET balance = balance + v_units, updated_at = now()
    WHERE user_id = NEW.user_id;
    NEW.balance_deducted := false;
  END IF;

  RETURN NEW;
END;
$function$;
CREATE TRIGGER leave_balance_change BEFORE INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION public.apply_leave_balance_change();
CREATE TRIGGER leave_requests_balance_trigger BEFORE INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION public.apply_leave_balance_change();
CREATE TRIGGER trg_apply_leave_balance AFTER INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION public.apply_leave_balance_change();
CREATE TRIGGER trg_apply_leave_balance_change BEFORE INSERT OR UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION public.apply_leave_balance_change();
