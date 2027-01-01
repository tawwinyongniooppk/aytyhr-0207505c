import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import { Loader2, Users, CalendarDays, Filter, AlertTriangle, X, CheckCircle2, Clock, Eye, Pencil, XCircle } from "lucide-react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { sendPush } from "@/lib/push";
import { toast } from "sonner";
import { getMMTTodayISO } from "@/lib/mmt";

interface TaskRow {
  id: string;
  title: string;
  description: string;
  assignee_id: string;
  assigned_by: string;
  completed: boolean;
  created_at: string;
  due_date?: string | null;
  submission_status: string;
  submitted_at?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
}

interface CalEvent {
  id: string;
  title: string;
  description: string;
  start_date: string;
  end_date: string;
  event_type: string;
  visibility: string;
  created_by: string;
}

interface EventAssignment {
  event_id: string;
  user_id: string;
  submission_status?: string;
  submitted_at?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
  id?: string;
}

interface StaffMember {
  id: string;
  full_name: string;
}

interface UnifiedItem {
  id: string;
  title: string;
  description: string;
  type: "task" | "meeting" | "event" | "holiday";
  date: string;
  startDate?: string | null;
  dueDate?: string | null;
  staffId: string;
  staffName: string;
  assignedById?: string | null;
  status: "not_started" | "in_progress" | "submitted" | "approved" | "overdue" | "rejected";
  source: "task" | "calendar";
  sourceId: string;
  assignmentId?: string;
  rejectionReason?: string | null;
}

const TYPE_COLORS: Record<string, string> = {
  task: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
  meeting: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  event: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  holiday: "bg-destructive/10 text-destructive",
};

const STATUS_COLORS: Record<string, string> = {
  not_started: "bg-muted text-muted-foreground",
  in_progress: "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400",
  overdue: "bg-destructive text-destructive-foreground",
  submitted: "bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400",
  approved: "bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400",
  rejected: "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400",
};

const STATUS_ICONS: Record<string, React.ReactNode> = {
  not_started: <Eye className="h-3 w-3 mr-1" />,
  in_progress: <Clock className="h-3 w-3 mr-1" />,
  overdue: <AlertTriangle className="h-3 w-3 mr-1" />,
  submitted: <Clock className="h-3 w-3 mr-1" />,
  approved: <CheckCircle2 className="h-3 w-3 mr-1" />,
  rejected: <XCircle className="h-3 w-3 mr-1" />,
};

const STATUS_LABELS: Record<string, string> = {
  not_started: "Not Started",
  in_progress: "In Progress",
  overdue: "Overdue",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
};

interface AdminTaskDashboardProps {
  tasks: TaskRow[];
  calendarEvents: CalEvent[];
  eventAssignments: EventAssignment[];
  staffList: StaffMember[];
  staffNames: Record<string, string>;
  onAssignTask: (form: { title: string; description: string; assignee_id: string; due_date?: string }) => Promise<void>;
  submitting: boolean;
  onRefresh: () => void;
}

export function AdminTaskDashboard({
  tasks,
  calendarEvents,
  eventAssignments,
  staffList,
  staffNames,
  onRefresh,
}: AdminTaskDashboardProps) {
  const { user } = useAuth();
  const [filterStaff, setFilterStaff] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [approvingId, setApprovingId] = useState<string | null>(null);
  const [rejectItem, setRejectItem] = useState<UnifiedItem | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [editItem, setEditItem] = useState<UnifiedItem | null>(null);
  const [editForm, setEditForm] = useState({ title: "", description: "" });
  const [editSaving, setEditSaving] = useState(false);

  const nowDate = getMMTTodayISO();

  function openEdit(item: UnifiedItem) {
    setEditItem(item);
    setEditForm({ title: item.title, description: item.description || "" });
  }

  async function saveEdit() {
    if (!editItem) return;
    setEditSaving(true);
    try {
      if (editItem.source === "task") {
        const { error } = await supabase
          .from("tasks")
          .update({ title: editForm.title, description: editForm.description })
          .eq("id", editItem.sourceId);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("calendar_events")
          .update({ title: editForm.title, description: editForm.description })
          .eq("id", editItem.sourceId);
        if (error) throw error;
      }
      toast.success("Task updated");
      setEditItem(null);
      onRefresh();
    } catch {
      toast.error("Failed to update task");
    } finally {
      setEditSaving(false);
    }
  }

  function getItemStatus(submissionStatus: string, dueDate?: string | null): UnifiedItem["status"] {
    // Terminal states are never overridden by the deadline.
    if (submissionStatus === "approved") return "approved";
    if (submissionStatus === "submitted") return "submitted";
    // After the deadline (date-only, MMT convention: past when dueDate < today),
    // unresolved states display as Overdue.
    if (dueDate && dueDate < nowDate
        && (submissionStatus === "not_started" || submissionStatus === "not_submitted"
            || submissionStatus === "in_progress" || submissionStatus === "rejected")) {
      return "overdue";
    }
    if (submissionStatus === "rejected") return "rejected";
    if (submissionStatus === "in_progress") return "in_progress";
    return "not_started";
  }

  function getDeadlinePriority(dueDate?: string | null): number {
    if (!dueDate) return 999999;
    const diff = new Date(dueDate).getTime() - new Date(nowDate).getTime();
    return diff;
  }

  const unifiedItems = useMemo(() => {
    const items: UnifiedItem[] = [];

    tasks.forEach((t) => {
      items.push({
        id: t.id,
        title: t.title,
        description: t.description,
        type: "task",
        date: t.created_at.split("T")[0],
        startDate: t.created_at.split("T")[0],
        dueDate: t.due_date,
        staffId: t.assignee_id,
        staffName: staffNames[t.assignee_id] || "Unknown",
        assignedById: t.assigned_by,
        status: getItemStatus(t.submission_status || "not_submitted", t.due_date),
        source: "task",
        sourceId: t.id,
        rejectionReason: (t as any).rejection_reason || null,
      });
    });

    calendarEvents.forEach((ev) => {
      const evType = (ev.event_type as UnifiedItem["type"]) || "event";
      if (ev.visibility === "public") {
        staffList.forEach((s) => {
          const assignment = eventAssignments.find(a => a.event_id === ev.id && a.user_id === s.id);
          items.push({
            id: `${ev.id}-${s.id}`,
            title: ev.title,
            description: ev.description,
            type: evType,
            date: ev.start_date,
            startDate: ev.start_date,
            dueDate: ev.end_date,
            staffId: s.id,
            staffName: s.full_name || "Unknown",
            assignedById: (ev as any).created_by,
            status: getItemStatus(assignment?.submission_status || "not_started", ev.end_date),
            source: "calendar",
            sourceId: ev.id,
            assignmentId: assignment?.id,
            rejectionReason: (assignment as any)?.rejection_reason || null,
          });
        });
      } else {
        const assigned = eventAssignments.filter((a) => a.event_id === ev.id);
        assigned.forEach((a) => {
          items.push({
            id: `${ev.id}-${a.user_id}`,
            title: ev.title,
            description: ev.description,
            type: evType,
            date: ev.start_date,
            startDate: ev.start_date,
            dueDate: ev.end_date,
            staffId: a.user_id,
            staffName: staffNames[a.user_id] || "Unknown",
            assignedById: (ev as any).created_by,
            status: getItemStatus(a.submission_status || "not_started", ev.end_date),
            source: "calendar",
            sourceId: ev.id,
            assignmentId: a.id,
            rejectionReason: (a as any).rejection_reason || null,
          });
        });
      }
    });

    console.log("[AdminTaskDashboard] unifiedItems:", items.length, "from", tasks.length, "tasks +", calendarEvents.length, "events (", calendarEvents.filter(e => e.event_type === "task").length, "of type=task) +", eventAssignments.length, "assignments");

    return items;
  }, [tasks, calendarEvents, eventAssignments, staffList, staffNames, nowDate]);

  // Sort by deadline priority: overdue first, then nearest deadline
  function sortByPriority(items: UnifiedItem[]): UnifiedItem[] {
    return [...items].sort((a, b) => {
      const statusOrder: Record<string, number> = { overdue: 0, rejected: 1, not_started: 2, in_progress: 3, submitted: 4, approved: 5 };
      const sa = statusOrder[a.status] ?? 1;
      const sb = statusOrder[b.status] ?? 1;
      if (sa !== sb) return sa - sb;
      return getDeadlinePriority(a.dueDate) - getDeadlinePriority(b.dueDate);
    });
  }

  const filtered = useMemo(() => {
    const f = unifiedItems.filter((item) => {
      if (filterStaff !== "all" && item.staffId !== filterStaff) return false;
      if (filterStatus !== "all" && item.status !== filterStatus) return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      return true;
    });
    return sortByPriority(f);
  }, [unifiedItems, filterStaff, filterStatus, dateFrom, dateTo]);

  const byStaff = useMemo(() => {
    const map: Record<string, UnifiedItem[]> = {};
    filtered.forEach((item) => {
      if (!map[item.staffId]) map[item.staffId] = [];
      map[item.staffId].push(item);
    });
    // Always show every staff in IT-Manager-defined sequence (filtered by staff filter if set)
    const ordered = staffList
      .filter((s) => filterStaff === "all" || s.id === filterStaff)
      .map((s) => [s.id, map[s.id] || []] as [string, UnifiedItem[]]);
    return ordered;
  }, [filtered, staffList, filterStaff]);

  const byDate = useMemo(() => {
    const map: Record<string, UnifiedItem[]> = {};
    filtered.forEach((item) => {
      const key = item.dueDate || item.date;
      if (!map[key]) map[key] = [];
      map[key].push(item);
    });
    return Object.entries(map).sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  // Deadline tasks = active items with a due date within 48 hours (2 days), sorted by deadline ascending
  const deadlineItems = useMemo(() => {
    const now = new Date();
    const cutoff = new Date(now.getTime() + 2 * 24 * 60 * 60 * 1000);
    return filtered
      .filter((i) => {
        if (i.status === "approved") return false;
        if (!i.dueDate) return false;
        const d = new Date(i.dueDate + "T23:59:59");
        // Lower bound: deadlines that have already passed leave the active view.
        if (d.getTime() < now.getTime()) return false;
        return d.getTime() <= cutoff.getTime();
      })
      .sort((a, b) => {
        const da = new Date((a.dueDate || "") + "T23:59:59").getTime();
        const db = new Date((b.dueDate || "") + "T23:59:59").getTime();
        return da - db;
      });
  }, [filtered]);

  const notStartedCount = unifiedItems.filter(i => i.status === "not_started").length;
  const inProgressCount = unifiedItems.filter(i => i.status === "in_progress").length;
  const submittedCount = unifiedItems.filter(i => i.status === "submitted").length;
  const approvedCount = unifiedItems.filter(i => i.status === "approved").length;
  const overdueCount = unifiedItems.filter(i => i.status === "overdue").length;
  const rejectedCount = unifiedItems.filter(i => i.status === "rejected").length;

  const incompleteByStaff = useMemo(() => {
    const map: Record<string, number> = {};
    unifiedItems.filter(i => i.status === "not_started" || i.status === "overdue").forEach(i => {
      map[i.staffId] = (map[i.staffId] || 0) + 1;
    });
    return map;
  }, [unifiedItems]);

  const notAcceptedByStaff = useMemo(() => {
    const map: Record<string, number> = {};
    unifiedItems.filter(i => i.status === "not_started").forEach(i => {
      map[i.staffId] = (map[i.staffId] || 0) + 1;
    });
    return map;
  }, [unifiedItems]);

  async function handleApprove(item: UnifiedItem) {
    if (!user) return;
    setApprovingId(item.id);
    try {
      const approvedAt = new Date().toISOString();
      const todayMMT = getMMTTodayISO();
      const deadlineDate = item.dueDate || null;

      if (item.source === "task") {
        const { data: reviewed, error } = await supabase
          .from("tasks")
          .update({ submission_status: "approved", approved_at: approvedAt, approved_by: user.id })
          .eq("id", item.sourceId)
          .eq("submission_status", "submitted")
          .select("id");
        if (error) throw error;
        if (!reviewed?.length) throw new Error("Task was already reviewed");
      } else if (item.assignmentId) {
        const { data: reviewed, error } = await supabase
          .from("calendar_event_assignments")
          .update({ submission_status: "approved", approved_at: approvedAt, approved_by: user.id })
          .eq("id", item.assignmentId)
          .eq("submission_status", "submitted")
          .select("id");
        if (error) throw error;
        if (!reviewed?.length) throw new Error("Assignment was already reviewed");
      }

      // Instant bonus credit when the deadline has already passed ("All Done").
      // Early approvals (deadline still in future) are credited by the nightly
      // task-deadline-sweep cron on the deadline day at 23:55 MMT.
      let creditedAmount = 0;
      if (deadlineDate && deadlineDate < todayMMT) {
        const monthStart = todayMMT.slice(0, 7) + "-01";
        // Weekly-only model: every task assignment counts as exactly 1 unit.
        const unitCount = 1;

        // Idempotency: skip if a bonus row already exists for this task/assignment.
        const existingQ = supabase.from("bonus_transactions").select("id").limit(1);
        const { data: existing } = item.source === "task"
          ? await existingQ.eq("task_id", item.sourceId)
          : await existingQ.eq("assignment_id", item.assignmentId!);

        if (!existing || existing.length === 0) {
          const { data: perUnit } = await supabase.rpc("compute_bonus_per_unit", {
            p_user_id: item.staffId,
            p_month: monthStart,
          });
          const amount = ((perUnit as unknown as number) || 0) * unitCount;
          if (amount > 0) {
            const row: any = {
              user_id: item.staffId,
              source: item.source,
              month: monthStart,
              amount,
              unit_count: unitCount,
              deadline_date: deadlineDate,
              approved_date: todayMMT,
              auto_approved: false,
              title: item.title,
            };
            if (item.source === "task") row.task_id = item.sourceId;
            else row.assignment_id = item.assignmentId;
            const { error: bErr } = await supabase.from("bonus_transactions").insert(row);
            if (!bErr) creditedAmount = amount;
            else console.error("[approve] bonus insert failed", bErr);
          }
        }
      }

      toast.success(
        creditedAmount > 0
          ? `Approved — ${creditedAmount.toLocaleString()} MMK credited`
          : "Approved successfully",
      );
      sendPush({
        user_ids: [item.staffId],
        title: creditedAmount > 0 ? "Task approved — Bonus credited" : "Task approved",
        body: creditedAmount > 0
          ? `${item.title} — +${creditedAmount.toLocaleString()} MMK`
          : item.title,
        url: "/tasks",
      });
      onRefresh();
    } catch {
      toast.error("Failed to approve");
    } finally {
      setApprovingId(null);
    }
  }



  function openReject(item: UnifiedItem) {
    setRejectItem(item);
    setRejectReason(item.rejectionReason || "");
  }

  async function confirmReject() {
    if (!user || !rejectItem) return;
    setRejecting(true);
    try {
      const payload = {
        submission_status: "rejected",
        rejected_at: new Date().toISOString(),
        rejected_by: user.id,
        rejection_reason: rejectReason.trim() || null,
        approved_at: null,
        approved_by: null,
      };
      if (rejectItem.source === "task") {
        const { error } = await supabase
          .from("tasks")
          .update({ ...payload, completed: false })
          .eq("id", rejectItem.sourceId);
        if (error) throw error;
        await supabase.from("bonus_transactions").delete().eq("task_id", rejectItem.sourceId);
      } else if (rejectItem.assignmentId) {
        const { error } = await supabase
          .from("calendar_event_assignments")
          .update(payload)
          .eq("id", rejectItem.assignmentId);
        if (error) throw error;
        await supabase.from("bonus_transactions").delete().eq("assignment_id", rejectItem.assignmentId);
      }
      toast.success("Task rejected");
      sendPush({
        user_ids: [rejectItem.staffId],
        title: "Task rejected",
        body: `${rejectItem.title}${rejectReason.trim() ? ` — ${rejectReason.trim()}` : ""}`,
        url: "/tasks",
      });
      setRejectItem(null);
      onRefresh();
    } catch (e) {
      console.error(e);
      toast.error("Failed to reject");
    } finally {
      setRejecting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold font-display">Task Monitor</h1>
        <div className="flex items-center gap-2 mt-1 flex-wrap">
          <button type="button" onClick={() => setFilterStatus(filterStatus === "not_started" ? "all" : "not_started")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "not_started" ? "ring-2 ring-ring " : ""}bg-muted text-muted-foreground hover:opacity-80`}>{notStartedCount} not started</button>
          <button type="button" onClick={() => setFilterStatus(filterStatus === "in_progress" ? "all" : "in_progress")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "in_progress" ? "ring-2 ring-ring " : ""}bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400 hover:opacity-80`}>{inProgressCount} in progress</button>
          <button type="button" onClick={() => setFilterStatus(filterStatus === "submitted" ? "all" : "submitted")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "submitted" ? "ring-2 ring-ring " : ""}bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400 hover:opacity-80`}>{submittedCount} submitted</button>
          <button type="button" onClick={() => setFilterStatus(filterStatus === "approved" ? "all" : "approved")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "approved" ? "ring-2 ring-ring " : ""}bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400 hover:opacity-80`}>{approvedCount} approved</button>
          <button type="button" onClick={() => setFilterStatus(filterStatus === "overdue" ? "all" : "overdue")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "overdue" ? "ring-2 ring-ring " : ""}bg-destructive text-destructive-foreground hover:opacity-80`}>{overdueCount} overdue</button>
          <button type="button" onClick={() => setFilterStatus(filterStatus === "rejected" ? "all" : "rejected")} className={`text-xs px-2 py-1 rounded-md transition ${filterStatus === "rejected" ? "ring-2 ring-ring " : ""}bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400 hover:opacity-80`}>{rejectedCount} rejected</button>
        </div>
      </div>

      {/* Filters */}
      <Card className="border border-border shadow-sm">
        <CardContent className="p-4">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap sm:items-center gap-2">
            <Filter className="hidden sm:block h-4 w-4 text-muted-foreground shrink-0" />
            <Select value={filterStaff} onValueChange={setFilterStaff}>
              <SelectTrigger className="w-full sm:w-[180px]"><SelectValue placeholder="All Staff" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Staff</SelectItem>
                {staffList.map((s) => (<SelectItem key={s.id} value={s.id}>{s.full_name || "Unnamed"}</SelectItem>))}
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-full sm:w-[150px]"><SelectValue placeholder="All Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="not_started">Not Started</SelectItem>
                <SelectItem value="in_progress">In Progress</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="submitted">Submitted</SelectItem>
                <SelectItem value="approved">Approved</SelectItem>
                <SelectItem value="rejected">Rejected</SelectItem>
              </SelectContent>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="w-full sm:w-[150px]" />
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="w-full sm:w-[150px]" />
            {(filterStaff !== "all" || filterStatus !== "all" || dateFrom || dateTo) && (
              <Button variant="ghost" size="sm" onClick={() => { setFilterStaff("all"); setFilterStatus("all"); setDateFrom(""); setDateTo(""); }} className="gap-1 text-xs col-span-2 sm:col-auto">
                <X className="h-3 w-3" /> Clear
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Tabs */}
      <Tabs defaultValue="by-staff" className="w-full">
        <TabsList className="w-full grid grid-cols-3 h-11 p-1 bg-muted/60 rounded-xl">
          <TabsTrigger value="by-staff" className="gap-1.5 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm font-semibold"><Users className="h-4 w-4" /> By Staff</TabsTrigger>
          <TabsTrigger value="by-date" className="gap-1.5 rounded-lg data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm font-semibold"><CalendarDays className="h-4 w-4" /> By Date</TabsTrigger>
          <TabsTrigger value="deadline" className="gap-1.5 rounded-lg data-[state=active]:bg-background data-[state=active]:text-destructive data-[state=active]:shadow-sm font-semibold relative"><AlertTriangle className="h-4 w-4" /> Deadline{deadlineItems.length > 0 && <span className="ml-1 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold">{deadlineItems.length}</span>}</TabsTrigger>
        </TabsList>

        <TabsContent value="by-staff">
          {byStaff.length === 0 ? <EmptyState /> : (
            <div className="space-y-4">
              {byStaff.map(([staffId, items]) => (
                <Card key={staffId} className="border border-border shadow-sm overflow-hidden">
                  <CardHeader className="pb-2 pt-4 px-4 bg-gradient-to-r from-primary/5 to-transparent border-b border-border">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base font-semibold flex items-center gap-2"><Users className="h-4 w-4 text-primary" />{staffNames[staffId] || "Unknown"}</CardTitle>
                      <div className="flex items-center gap-2">
                        {notAcceptedByStaff[staffId] ? (
                          <Badge variant="secondary" className="bg-muted text-muted-foreground text-xs gap-1">
                            <Eye className="h-3 w-3" />{notAcceptedByStaff[staffId]} not accepted
                          </Badge>
                        ) : null}
                        {incompleteByStaff[staffId] ? (
                          <Badge variant="secondary" className="bg-destructive/10 text-destructive text-xs gap-1">
                            <AlertTriangle className="h-3 w-3" />{incompleteByStaff[staffId]} incomplete
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="p-4 pt-0">
                    {items.length === 0 ? (
                      <div className="flex items-center gap-2 py-3 px-3 rounded-lg bg-destructive/10 border-l-2 border-l-destructive text-destructive text-sm font-medium">
                        <AlertTriangle className="h-4 w-4" />
                        No tasks assigned to this staff member.
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {items.map((item) => (
                          <ItemRow key={item.id} item={item} showStaff={false} approvingId={approvingId} onApprove={handleApprove} onReject={openReject} onEdit={openEdit} nowDate={nowDate} staffNames={staffNames} detailed />
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="by-date">
          <div className="space-y-4">
            {byDate.length === 0 ? <EmptyState /> : (
              byDate.map(([date, items]) => (
                <Card key={date} className="border border-border shadow-sm overflow-hidden">
                  <CardHeader className="pb-2 pt-4 px-4 bg-gradient-to-r from-accent/5 to-transparent border-b border-border">
                    <CardTitle className="text-base font-semibold flex items-center gap-2">
                      <CalendarDays className="h-4 w-4 text-accent" />
                      {new Date(date + "T00:00:00").toLocaleDateString("en-US", { weekday: "short", year: "numeric", month: "short", day: "numeric" })}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-4 pt-0">
                    <div className="space-y-1">
                      {items.map((item) => (
                        <ItemRow key={item.id} item={item} showStaff approvingId={approvingId} onApprove={handleApprove} onReject={openReject} onEdit={openEdit} nowDate={nowDate} staffNames={staffNames} />
                      ))}
                    </div>
                  </CardContent>
                </Card>
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="deadline">
          <Card className="border-2 border-destructive/40 shadow-sm">
            <CardHeader className="pb-2 pt-4 px-4">
              <CardTitle className="text-base font-semibold flex items-center gap-2 text-destructive">
                <AlertTriangle className="h-4 w-4" /> Deadline (within 48 hours)
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              {deadlineItems.length === 0 ? (
                <p className="text-sm text-muted-foreground py-2">No tasks due within the next 48 hours.</p>
              ) : (
                <div className="space-y-1">
                  {deadlineItems.map((item) => (
                    <ItemRow key={`dl-${item.id}`} item={item} showStaff approvingId={approvingId} onApprove={handleApprove} onReject={openReject} onEdit={openEdit} nowDate={nowDate} staffNames={staffNames} />
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={!!editItem} onOpenChange={(o) => !o && setEditItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Task</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Title</Label>
              <Input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
            </div>
            <div>
              <Label>Description / Task Content</Label>
              <Textarea
                rows={5}
                value={editForm.description}
                onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              Editing is allowed only while the member has not yet accepted the task (status: Not Started).
              Once accepted or set to In Progress, the task is locked.
            </p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditItem(null)}>Cancel</Button>
            <Button onClick={saveEdit} disabled={editSaving || !editForm.title.trim()}>
              {editSaving && <Loader2 className="h-3 w-3 animate-spin mr-1" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejectItem} onOpenChange={(o) => !o && !rejecting && setRejectItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject this task?</DialogTitle>
            <DialogDescription>
              The task will be marked as rejected and the related unit will stay open until the staff member corrects and resubmits it.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="task-reject-reason">Rejection reason</Label>
            <Textarea
              id="task-reject-reason"
              rows={4}
              placeholder="Tell the staff what needs to be fixed..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectItem(null)} disabled={rejecting}>Cancel</Button>
            <Button
              onClick={confirmReject}
              disabled={rejecting}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {rejecting && <Loader2 className="h-3 w-3 animate-spin mr-1" />} Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function getRowBg(item: { status: string; dueDate?: string | null }, nowDate: string) {
  if (item.status === "approved") return "bg-blue-50 dark:bg-blue-950/20";
  if (item.status === "rejected") return "bg-red-50 dark:bg-red-950/20 border-l-2 border-l-red-500";
  if (item.status === "submitted") return "bg-orange-50 dark:bg-orange-950/20";
  if (item.status === "in_progress") return "bg-green-50 dark:bg-green-950/20 border-l-2 border-l-green-500";
  if (item.status === "overdue") return "bg-destructive/10 border-l-2 border-l-destructive";
  // not_started — check if deadline is near
  if (item.dueDate) {
    const diff = Math.ceil((new Date(item.dueDate).getTime() - new Date(nowDate).getTime()) / 86400000);
    if (diff <= 2) return "bg-destructive/10 border-l-2 border-l-destructive";
  }
  return "bg-muted/30 border-l-2 border-l-muted-foreground/30";
}

function ItemRow({ item, showStaff, approvingId, onApprove, onReject, onEdit, nowDate, staffNames, detailed }: { item: UnifiedItem; showStaff: boolean; approvingId: string | null; onApprove: (item: UnifiedItem) => void; onReject?: (item: UnifiedItem) => void; onEdit?: (item: UnifiedItem) => void; nowDate: string; staffNames?: Record<string, string>; detailed?: boolean }) {
  const assignedByName = item.assignedById ? (staffNames?.[item.assignedById] || "Admin") : "Admin";
  const canEdit = onEdit && item.status === "not_started";
  return (
    <div className={`flex flex-col sm:flex-row sm:items-start gap-3 py-3 px-3 rounded-lg border-b border-border last:border-0 ${getRowBg(item, nowDate)}`}>
      <div className="flex-1 min-w-0 w-full">
        <div className="flex items-center gap-2 flex-wrap">
          <p className={`text-sm font-medium ${item.status === "approved" ? "line-through text-muted-foreground" : ""}`}>{item.title}</p>
          <Badge variant="secondary" className={`text-[10px] px-1.5 py-0 ${TYPE_COLORS[item.type] || ""}`}>{item.type}</Badge>
          {!canEdit && item.status !== "approved" && item.status !== "rejected" && (
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-muted text-muted-foreground" title="Locked once member accepts">🔒 Locked</Badge>
          )}
        </div>
        {item.description && <p className={`text-xs text-muted-foreground mt-1 whitespace-pre-wrap break-words ${detailed ? "" : "line-clamp-2"}`}>{item.description}</p>}
        {item.status === "rejected" && item.rejectionReason && (
          <p className="text-xs mt-1 text-red-700 dark:text-red-400"><span className="font-semibold">Rejection reason:</span> {item.rejectionReason}</p>
        )}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-xs text-muted-foreground">
          {showStaff && <span>👤 {item.staffName}</span>}
          <span>✍️ Assigned by: {assignedByName}</span>
          {item.startDate && <span>📅 Start: {item.startDate}</span>}
          {item.dueDate && <span>⏰ End: {item.dueDate}</span>}
        </div>
      </div>
      <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto sm:shrink-0 sm:justify-end">
        {item.status === "in_progress" && (
          <Progress value={50} className="w-16 h-2" />
        )}
        <Badge variant="secondary" className={`text-xs ${STATUS_COLORS[item.status] || ""}`}>
          {STATUS_ICONS[item.status]}{STATUS_LABELS[item.status]}
        </Badge>
        {canEdit && (
          <Button
            size="sm"
            variant="outline"
            className="text-xs gap-1"
            onClick={() => onEdit!(item)}
            title="Edit (allowed until member accepts)"
          >
            <Pencil className="h-3 w-3" /> Edit
          </Button>
        )}
        {item.status === "submitted" && (
          <>
            <Button
              size="sm"
              variant="outline"
              className="text-xs gap-1 border-accent text-accent hover:bg-accent/10"
              disabled={approvingId === item.id}
              onClick={() => onApprove(item)}
            >
              {approvingId === item.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
              Approve
            </Button>
            {onReject && (
              <Button
                size="sm"
                variant="outline"
                className="text-xs gap-1 border-destructive text-destructive hover:bg-destructive/10"
                onClick={() => onReject(item)}
              >
                <XCircle className="h-3 w-3" /> Reject
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <Card className="border border-border shadow-sm">
      <CardContent className="p-4">
        <div className="flex flex-col items-center justify-center py-12 gap-3">
          <CalendarDays className="h-12 w-12 text-muted-foreground/40" />
          <p className="text-sm text-muted-foreground">No items found</p>
        </div>
      </CardContent>
    </Card>
  );
}
