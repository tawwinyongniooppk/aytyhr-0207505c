import { useState, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Phone, Wallet, TrendingDown, DollarSign, UserPlus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { useProfile } from "@/hooks/useProfile";
import { useToast } from "@/hooks/use-toast";
import { STAFF_DIRECTORY_KEY } from "@/hooks/useStaffDirectory";
import { formatMMTMonthLabel, getMMTMonthStartISO } from "@/lib/mmt";
import { parseNonNegativeInteger } from "@/lib/financialInput";
import type { Json } from "@/integrations/supabase/types";

interface DaySchedule {
  active: boolean;
  check_in: string;
  check_out: string;
}
type WeekSchedule = Record<string, DaySchedule>;

interface StaffProfile {
  id: string;
  full_name: string;
  role: string;
  base_salary: number;
  bonus_amount?: number | null;
  phone: string;
  emergency_phone?: string;
  join_date: string;
  check_in_time: string;
  check_out_time: string;
  work_day: string;
  work_schedule?: WeekSchedule | null;
  avatar_url?: string | null;
  sequence?: number;
  deduction_rate_per_minute?: number;
  late_deduction_per_minute?: number;
  early_deduction_per_minute?: number;
  partial_leave_deduction_per_minute?: number;
  overtime_rate_per_minute?: number;
  class?: string;
}

const WORK_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const CHECK_IN_GRACE_MINUTES = 5;

const defaultSchedule = (): WeekSchedule => {
  const sched: WeekSchedule = {} as WeekSchedule;
  WORK_DAYS.forEach((d) => {
    const weekend = d === "Saturday" || d === "Sunday";
    sched[d] = { active: !weekend, check_in: "09:00", check_out: "16:00" };
  });
  return sched;
};

const normalizeSchedule = (s: any): WeekSchedule => {
  const base = defaultSchedule();
  if (s && typeof s === "object") {
    WORK_DAYS.forEach((d) => {
      if (s[d]) {
        base[d] = {
          active: !!s[d].active,
          check_in: s[d].check_in || "09:00",
          check_out: s[d].check_out || "16:00",
        };
      }
    });
  }
  return base;
};

interface SalaryRecord {
  base_salary: number;
  current_salary: number;
  total_deductions: number;
  bonus: number;
  manual_deduction: number;
  deduction_reason: string;
}

function getMonthStart(): string {
  return getMMTMonthStartISO();
}

export default function Staff() {
  const { user } = useAuth();
  const { isAdmin, canViewSalary, profile: currentProfile } = useProfile();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  const [salaryMap, setSalaryMap] = useState<Record<string, SalaryRecord>>({});
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({
    full_name: "", role: "staff", base_salary: "300000",
    phone: "", emergency_phone: "", join_date: "",
    bonus: "0", manual_deduction: "0", deduction_reason: "",
    late_rate: "200", early_rate: "200", partial_rate: "200", overtime_rate: "200",
  });
  const [schedule, setSchedule] = useState<WeekSchedule>(defaultSchedule());
  const [addForm, setAddForm] = useState({ full_name: "", email: "", password: "", role: "staff", base_salary: "300000", phone: "" });
  const [addLoading, setAddLoading] = useState(false);

  const currentUserRole = currentProfile?.role || "";
  const isAdminRole = currentUserRole === "admin";

  useEffect(() => {
    if (!user) return;
    loadData();
  }, [user]);

  const loadData = async () => {
    setLoading(true);
    const monthStart = getMonthStart();

    const [profilesRes, salariesRes] = await Promise.all([
      supabase.rpc("admin_list_profiles"),
      supabase.from("salaries").select("*").eq("month", monthStart),
    ]);

    if (profilesRes.data) {
      const filtered = (profilesRes.data as unknown as StaffProfile[]).filter(
        p => p.role !== "it_manager" && p.role !== "admin" && p.id !== user?.id
      );
      setStaff(filtered);
    }

    if (salariesRes.data) {
      const map: Record<string, SalaryRecord> = {};
      (salariesRes.data as unknown as (SalaryRecord & { user_id: string })[]).forEach((s) => {
        map[s.user_id] = s;
      });
      setSalaryMap(map);
    }

    setLoading(false);
  };

  const handleSave = async () => {
    if (!user) return;
    if (!editId) {
      toast({ title: "No staff selected", description: "Please reopen the staff card and try again.", variant: "destructive" });
      return;
    }

    const bonus = isAdminRole ? parseNonNegativeInteger(form.bonus) : 0;
    if (bonus === null) {
      toast({ title: "Invalid Bonus Amount", description: "Enter a non-negative whole MMK amount, including 0.", variant: "destructive" });
      return;
    }

    // Derive legacy single-day fields from the first active day for back-compat.
    const firstActive = WORK_DAYS.find((d) => schedule[d]?.active) || "Monday";
    const legacyDay = schedule[firstActive] || { active: true, check_in: "09:00", check_out: "16:00" };
    const updateData = {
      join_date: form.join_date || null,
      check_in_time: legacyDay.check_in,
      check_out_time: legacyDay.check_out,
      work_day: firstActive,
      work_schedule: schedule,
    };

    // Both management roles use the existing narrow, server-side attendance RPC.
    const scheduleResult = await supabase.rpc("update_staff_attendance_settings", {
      p_staff_id: editId,
      p_join_date: form.join_date || null,
      p_check_in_time: legacyDay.check_in,
      p_check_out_time: legacyDay.check_out,
      p_work_day: firstActive,
      p_work_schedule: schedule as unknown as Json,
    });

    if (scheduleResult.error) {
      console.error("Attendance settings update failed", scheduleResult.error);
      toast({ title: "Save failed", description: scheduleResult.error.message, variant: "destructive" });
      return;
    }
    if (scheduleResult.data !== true) {
      toast({
        title: "Save failed",
        description: "No staff record was updated. You may not have permission to modify this profile.",
        variant: "destructive",
      });
      return;
    }

    // Admin-only financial profile fields use a separate restricted RPC.
    if (isAdminRole) {
      const baseSalary = Number(form.base_salary) || 300000;
      const financialResult = await (supabase as any).rpc("update_staff_financial_settings", {
        p_staff_id: editId,
        p_base_salary: baseSalary,
        p_late_deduction_per_minute: Math.max(0, Number(form.late_rate) || 0),
        p_early_deduction_per_minute: Math.max(0, Number(form.early_rate) || 0),
        p_partial_leave_deduction_per_minute: Math.max(0, Number(form.partial_rate) || 0),
        p_overtime_rate_per_minute: Math.max(0, Number(form.overtime_rate) || 0),
      });
      if (financialResult.error) {
        console.error("Financial settings update failed", financialResult.error);
        toast({ title: "Schedule saved, financial settings not updated", description: financialResult.error.message, variant: "destructive" });
        return;
      }
      if (financialResult.data !== true) {
        toast({ title: "Financial settings not updated", description: "No eligible staff record was updated.", variant: "destructive" });
        return;
      }

      // Admin: upsert monthly salary financial fields (bonus, manual deduction, reason).
      const monthStart = getMonthStart();
      const manualDeduction = Number(form.manual_deduction) || 0;
      const existing = salaryMap[editId];
      const autoDeductions = existing?.total_deductions ?? 0;
      const current = Math.max(0, baseSalary + bonus - autoDeductions - manualDeduction);

      const payload: any = {
        user_id: editId,
        month: monthStart,
        base_salary: baseSalary,
        bonus,
        manual_deduction: manualDeduction,
        deduction_reason: form.deduction_reason,
        total_deductions: autoDeductions,
        current_salary: current,
        last_updated: new Date().toISOString(),
      };
      const salRes = existing
        ? await supabase.from("salaries").update(payload).eq("user_id", editId).eq("month", monthStart)
        : await supabase.from("salaries").insert(payload);
      if (salRes.error) {
        console.error("Salary upsert failed", salRes.error);
        toast({
          title: "Profile settings saved, salary not updated",
          description: salRes.error.message,
          variant: "destructive",
        });
        return;
      }
    }

    // Optimistically reflect the saved schedule on the selected staff card.
    setStaff((prev) =>
      prev.map((m) =>
        m.id === editId
          ? {
              ...m,
              join_date: updateData.join_date,
              check_in_time: updateData.check_in_time,
              check_out_time: updateData.check_out_time,
              work_day: updateData.work_day,
              work_schedule: schedule,
              ...(isAdminRole ? { base_salary: Number(form.base_salary) || 300000 } : {}),
            }
          : m
      )
    );

    // Schedule/work_day changed → refresh the shared staff directory cache.
    queryClient.invalidateQueries({ queryKey: STAFF_DIRECTORY_KEY });

    toast({
      title: "Saved",
      description: isAdminRole
        ? `Updated settings and salary for ${form.full_name || "staff member"}.`
        : `Updated schedule for ${form.full_name || "staff member"}.`,
    });

    setForm({ full_name: "", role: "staff", base_salary: "300000", phone: "", emergency_phone: "", join_date: "", bonus: "0", manual_deduction: "0", deduction_reason: "", late_rate: "200", early_rate: "200", partial_rate: "200", overtime_rate: "200" });
    setSchedule(defaultSchedule());
    setEditId(null);
    setOpen(false);
    loadData();
  };

  const handleAddStaff = async () => {
    if (!addForm.full_name || !addForm.email || !addForm.password) {
      toast({ title: "Missing fields", description: "Name, email, and password are required.", variant: "destructive" });
      return;
    }
    if (addForm.password.length < 6) {
      toast({ title: "Password too short", description: "Minimum 6 characters required.", variant: "destructive" });
      return;
    }
    setAddLoading(true);
    try {
      const res = await supabase.functions.invoke("create-staff", {
        body: {
          email: addForm.email,
          password: addForm.password,
          full_name: addForm.full_name,
          role: addForm.role,
          base_salary: Number(addForm.base_salary) || 300000,
          phone: addForm.phone,
        },
      });

      if (res.error) {
        toast({ title: "Failed to create staff", description: res.error.message, variant: "destructive" });
      } else if (res.data?.error) {
        toast({ title: "Failed to create staff", description: res.data.error, variant: "destructive" });
      } else {
        toast({ title: "Account created!", description: `${addForm.full_name} can now log in.` });
        setAddOpen(false);
        setAddForm({ full_name: "", email: "", password: "", role: "staff", base_salary: "300000", phone: "" });
        loadData();
      }
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    }
    setAddLoading(false);
  };

  const openEdit = (member: StaffProfile) => {
    setEditId(member.id);
    const sal = salaryMap[member.id];
    setForm({
      full_name: member.full_name,
      role: member.role,
      base_salary: String(member.base_salary),
      phone: member.phone || "",
      emergency_phone: (member as any).emergency_phone || "",
      join_date: member.join_date || "",
      bonus: String(sal ? sal.bonus : (member.bonus_amount ?? 0)),
      manual_deduction: String(sal?.manual_deduction ?? 0),
      deduction_reason: sal?.deduction_reason ?? "",
      late_rate: String(member.late_deduction_per_minute ?? member.deduction_rate_per_minute ?? 200),
      early_rate: String(member.early_deduction_per_minute ?? member.deduction_rate_per_minute ?? 200),
      partial_rate: String(member.partial_leave_deduction_per_minute ?? member.deduction_rate_per_minute ?? 200),
      overtime_rate: String((member as any).overtime_rate_per_minute ?? 200),
    });
    setSchedule(normalizeSchedule(member.work_schedule));
    setOpen(true);
  };

  const currentMonth = formatMMTMonthLabel(new Date());

  if (loading) {
    return (
      <div className="space-y-6">
        <div><h1 className="text-2xl font-bold font-display">Staff</h1></div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-40 bg-muted animate-pulse rounded-lg" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold font-display">Staff</h1>
          <p className="text-muted-foreground text-sm mt-1">{staff.length} members · {currentMonth}</p>
        </div>
        {/* Account creation moved to IT Manager */}
      </div>

      {/* Staff Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {staff.map((member) => {
          const sal = salaryMap[member.id];
          const baseSalary = sal?.base_salary ?? member.base_salary;
          const totalDeductions = sal?.total_deductions ?? 0;
          const remaining = sal?.current_salary ?? baseSalary;
          const hasDeductions = totalDeductions > 0;

          return (
            <Card
              key={member.id}
              className="border border-border shadow-sm cursor-pointer hover:shadow-md hover:border-primary/30 transition-all duration-200"
              onClick={() => isAdmin && openEdit(member)}
            >
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center text-primary text-sm font-bold shrink-0 overflow-hidden">
                    {member.avatar_url ? (
                      <img src={member.avatar_url} alt={member.full_name} className="h-full w-full object-cover" />
                    ) : (
                      member.full_name.split(" ").map((n) => n[0]).join("").slice(0, 2)
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm truncate">{member.full_name || "Unnamed"}</h3>
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground font-medium">
                        {member.class || "Neutral"}
                      </span>
                      {member.phone && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Phone className="h-3 w-3" />{member.phone}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-xs border-t border-border pt-2 space-y-1">
                  {(() => {
                    const sched = normalizeSchedule(member.work_schedule);
                    return WORK_DAYS.map((d) => {
                      const day = sched[d];
                      return (
                        <div
                          key={d}
                          className={`flex justify-between items-center px-2 py-1 rounded ${
                            day.active
                              ? "bg-accent/10 text-black font-bold"
                              : "bg-destructive/10 text-destructive"
                          }`}
                        >
                          <span className="font-bold">{d.slice(0, 3)}</span>
                          <span className="font-bold">
                            {day.active ? `${day.check_in} – ${day.check_out}` : "Off"}
                          </span>
                        </div>
                      );
                    });
                  })()}
                </div>

                {/* Only show salary info to admin */}
                {canViewSalary && (
                  <div className="border-t border-border pt-3 space-y-1.5">
                    <div className="flex justify-between text-xs">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <DollarSign className="h-3 w-3" /> Base
                      </span>
                      <span className="font-medium">{baseSalary.toLocaleString()} kyats</span>
                    </div>
                    {hasDeductions && (
                      <div className="flex justify-between text-xs">
                        <span className="text-destructive flex items-center gap-1">
                          <TrendingDown className="h-3 w-3" /> Deductions
                        </span>
                        <span className="font-medium text-destructive">-{totalDeductions.toLocaleString()} kyats</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm pt-1 border-t border-border">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <Wallet className="h-3.5 w-3.5 text-primary" /> Remaining
                      </span>
                      <span className="font-bold text-primary">{remaining.toLocaleString()} kyats</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5">
                  <div className={`h-2 w-2 rounded-full ${hasDeductions ? "bg-destructive" : "bg-accent"}`} />
                  <span className="text-xs text-muted-foreground">
                    {hasDeductions ? "Has deductions" : "On track"}
                  </span>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Edit Dialog */}
      <Dialog open={open} onOpenChange={(v) => { setOpen(v); if (!v) { setEditId(null); setForm({ full_name: "", role: "staff", base_salary: "300000", phone: "", emergency_phone: "", join_date: "", bonus: "0", manual_deduction: "0", deduction_reason: "", late_rate: "200", early_rate: "200", partial_rate: "200", overtime_rate: "200" }); setSchedule(defaultSchedule()); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display">Edit Staff</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            {/* 1. Identity */}
            <section className="rounded-lg border border-border p-3 space-y-3 bg-muted/30">
              <header className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-full bg-muted text-muted-foreground text-[11px] font-bold flex items-center justify-center">1</span>
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Identity</p>
              </header>
              <div>
                <Label>Full Name</Label>
                <Input value={form.full_name} disabled readOnly />
                <p className="text-xs text-muted-foreground mt-1">Only the IT Manager can change the staff name.</p>
              </div>
              <div>
                <Label>Role</Label>
                <Input value={form.role.replace("_", " ")} disabled className="capitalize" />
                <p className="text-xs text-muted-foreground mt-1">Only the IT Manager can change roles.</p>
              </div>
            </section>

            {/* 2. Weekly Schedule */}
            <section className="rounded-lg border border-border p-3 space-y-3">
              <header className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center">2</span>
                <p className="text-xs font-semibold text-primary uppercase tracking-wide">Weekly Schedule</p>
              </header>
              <p className="text-xs text-muted-foreground">Toggle each day on/off and set check-in / check-out times.</p>
              <div className="space-y-2">
                {WORK_DAYS.map((d) => {
                  const day = schedule[d];
                  const active = day.active;
                  return (
                    <div
                      key={d}
                      className={`rounded-lg border p-3 transition-colors ${
                        active ? "border-accent/40 bg-accent/10" : "border-destructive/40 bg-destructive/10"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Switch
                            checked={active}
                            onCheckedChange={(v) => setSchedule({ ...schedule, [d]: { ...day, active: v } })}
                          />
                          <span className={`text-sm font-medium ${active ? "text-accent-foreground" : "text-destructive"}`}>{d}</span>
                          <span className={`text-[10px] uppercase font-semibold ${active ? "text-accent" : "text-destructive"}`}>
                            {active ? "Active" : "Off"}
                          </span>
                        </div>
                      </div>
                      {active && (
                        <div className="grid grid-cols-2 gap-2 mt-2">
                          <div>
                            <Label className="text-xs">Check-in</Label>
                            <Input
                              type="time"
                              value={day.check_in}
                              onChange={(e) => setSchedule({ ...schedule, [d]: { ...day, check_in: e.target.value } })}
                            />
                          </div>
                          <div>
                            <Label className="text-xs">Check-out</Label>
                            <Input
                              type="time"
                              value={day.check_out}
                              onChange={(e) => setSchedule({ ...schedule, [d]: { ...day, check_out: e.target.value } })}
                            />
                          </div>
                          <p className="col-span-2 text-xs text-muted-foreground">
                            Grace time: {CHECK_IN_GRACE_MINUTES} minutes after expected check-in. From minute 6 onward every late minute is deducted automatically.
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* 3. Attendance-related staff settings */}
            <section className="rounded-lg border border-border p-3 space-y-3">
              <header className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-full bg-primary/10 text-primary text-[11px] font-bold flex items-center justify-center">3</span>
                <p className="text-xs font-semibold text-primary uppercase tracking-wide">Attendance Settings</p>
              </header>
              <div>
                <Label>Join Date</Label>
                <Input type="date" value={form.join_date} onChange={(e) => setForm({ ...form, join_date: e.target.value })} />
                <p className="text-xs text-muted-foreground mt-1">Used as the start date for attendance tracking.</p>
              </div>
            </section>

            {/* 4. Time-Based Adjustment (Admin only, staff-specific) */}
            {isAdminRole && (
              <section className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-3">
                <header className="flex items-center gap-2">
                  <span className="h-5 w-5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">4</span>
                  <p className="text-xs font-semibold text-primary uppercase tracking-wide">Time-Based Adjustment (per minute)</p>
                </header>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs">Late entry / min</Label>
                    <Input type="number" value={form.late_rate} onChange={(e) => setForm({ ...form, late_rate: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs">Early back / min</Label>
                    <Input type="number" value={form.early_rate} onChange={(e) => setForm({ ...form, early_rate: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs">Overtime / min</Label>
                    <Input type="number" value={form.overtime_rate} onChange={(e) => setForm({ ...form, overtime_rate: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-xs">Partial leave / min</Label>
                    <Input type="number" value={form.partial_rate} onChange={(e) => setForm({ ...form, partial_rate: e.target.value })} />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">Stored per staff member. Late/Early/Partial deduct from salary; Overtime adds to salary on approval.</p>
              </section>
            )}

            {/* 5. Financial Adjustments (Admin only — Base Salary) */}
            {isAdminRole && (
              <section className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-3">
                <header className="flex items-center gap-2">
                  <span className="h-5 w-5 rounded-full bg-primary text-primary-foreground text-[11px] font-bold flex items-center justify-center">5</span>
                  <p className="text-xs font-semibold text-primary uppercase tracking-wide">Financial Adjustments (Admin only)</p>
                </header>
                <div>
                  <Label>Base Salary (kyats / month)</Label>
                  <Input type="number" value={form.base_salary} onChange={(e) => setForm({ ...form, base_salary: e.target.value })} />
                  <p className="text-xs text-muted-foreground mt-1">Only Admin can edit Base Salary.</p>
                </div>
                <p className="text-xs text-muted-foreground border-t border-border pt-2">
                  Bonuses, manual deductions, and salary preview live in the <span className="font-semibold text-primary">Salaries &amp; Bonuses</span> menu.
                </p>
              </section>
            )}

            {/* 6. Emergency Contact — profile owner only */}
            <section className="rounded-lg border border-border p-3 space-y-3 opacity-70">
              <header className="flex items-center gap-2">
                <span className="h-5 w-5 rounded-full bg-destructive/10 text-destructive text-[11px] font-bold flex items-center justify-center">6</span>
                <p className="text-xs font-semibold text-destructive uppercase tracking-wide">Emergency Contact</p>
              </header>
              <div>
                <Label>Phone</Label>
                <Input value={form.phone} disabled readOnly placeholder="Primary phone" />
              </div>
              <div>
                <Label>Emergency Phone</Label>
                <Input value={form.emergency_phone} disabled readOnly placeholder="Emergency contact number" />
              </div>
              <p className="text-xs text-muted-foreground">Contact numbers can only be changed by the profile owner.</p>
            </section>

            <Button onClick={handleSave} className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
              Save Changes
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Add Staff Dialog (Admin only) */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-display">Add New Staff</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div>
              <Label>Full Name *</Label>
              <Input value={addForm.full_name} onChange={(e) => setAddForm({ ...addForm, full_name: e.target.value })} placeholder="Jane Doe" />
            </div>
            <div>
              <Label>Email *</Label>
              <Input type="email" value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })} placeholder="jane@ayty.com" />
            </div>
            <div>
              <Label>Password *</Label>
              <Input type="password" value={addForm.password} onChange={(e) => setAddForm({ ...addForm, password: e.target.value })} placeholder="Min 6 characters" minLength={6} />
            </div>
            <div>
              <Label>Role</Label>
              <Select value={addForm.role} onValueChange={(v) => setAddForm({ ...addForm, role: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="assistant">Assistant Admin</SelectItem>
                  <SelectItem value="staff">Staff</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>Base Salary (kyats/month)</Label>
              <Input type="number" value={addForm.base_salary} onChange={(e) => setAddForm({ ...addForm, base_salary: e.target.value })} />
            </div>
            <div>
              <Label>Phone</Label>
              <Input value={addForm.phone} onChange={(e) => setAddForm({ ...addForm, phone: e.target.value })} placeholder="Optional" />
            </div>
            <Button onClick={handleAddStaff} disabled={addLoading} className="w-full bg-primary text-primary-foreground hover:bg-primary/90">
              {addLoading ? "Creating..." : "Create Account"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
