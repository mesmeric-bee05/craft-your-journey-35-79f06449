import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { Plus, ArrowDown, Mail, Clock, GitBranch, MessageSquare, Zap, Play, Trash2, Loader2 } from 'lucide-react';
import type { Workflow, WorkflowStep, WorkflowExecution } from '@/hooks/useAutomationWorkflows';
import { useCustomers } from '@/hooks/useCustomers';
import { useToast } from '@/hooks/use-toast';
import { formatDistanceToNow } from 'date-fns';

const stepIcons: Record<string, typeof Mail> = {
  send_message: MessageSquare,
  send_email: Mail,
  wait: Clock,
  condition: GitBranch,
  action: Zap,
  send_notification: Zap,
  add_tag: Zap,
};

const STEP_TYPES = [
  { value: 'send_notification', label: 'Send in-app notification' },
  { value: 'add_tag', label: 'Add a tag to a customer' },
  { value: 'send_email', label: 'Send an email' },
] as const;

type StepType = typeof STEP_TYPES[number]['value'];

interface Props {
  workflow: Workflow | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  fetchSteps: (workflowId: string) => Promise<WorkflowStep[]>;
  fetchExecutions: (workflowId: string) => Promise<WorkflowExecution[]>;
  addStep: (workflowId: string, step: { step_type: string; name: string; step_order: number; config?: Record<string, unknown> }) => Promise<void>;
  deleteStep: (stepId: string) => Promise<void>;
  runWorkflow: (workflowId: string, customerId?: string | null) => Promise<{ ok: boolean; message: string }>;
}

export function WorkflowDetailSheet({ workflow, open, onOpenChange, fetchSteps, fetchExecutions, addStep, deleteStep, runWorkflow }: Props) {
  const { customers } = useCustomers();
  const { toast } = useToast();
  const [steps, setSteps] = useState<WorkflowStep[]>([]);
  const [executions, setExecutions] = useState<WorkflowExecution[]>([]);
  const [loadingSteps, setLoadingSteps] = useState(false);
  const [running, setRunning] = useState(false);
  const [savingStep, setSavingStep] = useState(false);
  const [customerId, setCustomerId] = useState<string>('');

  // New step form
  const [stepType, setStepType] = useState<StepType>('send_notification');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tag, setTag] = useState('');
  const [to, setTo] = useState('');
  const [subject, setSubject] = useState('');

  const loadAll = async (workflowId: string) => {
    setLoadingSteps(true);
    try {
      const [s, e] = await Promise.all([fetchSteps(workflowId), fetchExecutions(workflowId)]);
      setSteps(s);
      setExecutions(e);
    } finally {
      setLoadingSteps(false);
    }
  };

  useEffect(() => {
    if (workflow && open) {
      setTitle('');
      setBody('');
      setTag('');
      setTo('');
      setSubject('');
      setStepType('send_notification');
      loadAll(workflow.id);
    }
  }, [workflow?.id, open]);

  if (!workflow) return null;

  const needsCustomer = steps.some((s) => s.step_type === 'add_tag');

  const handleAddStep = async () => {
    let config: Record<string, unknown> = {};
    let name = '';
    if (stepType === 'send_notification') {
      if (!title.trim()) {
        toast({ title: 'Enter a notification title', variant: 'destructive' });
        return;
      }
      config = { title: title.trim(), body: body.trim() };
      name = `Notify: ${title.trim()}`;
    } else if (stepType === 'add_tag') {
      if (!tag.trim()) {
        toast({ title: 'Enter a tag name', variant: 'destructive' });
        return;
      }
      config = { tag: tag.trim() };
      name = `Tag: ${tag.trim()}`;
    } else {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim())) {
        toast({ title: 'Enter a valid email address', variant: 'destructive' });
        return;
      }
      config = { to: to.trim(), subject: subject.trim(), body: body.trim() };
      name = `Email: ${subject.trim() || to.trim()}`;
    }

    const nextOrder = steps.reduce((max, s) => Math.max(max, s.step_order), 0) + 1;
    setSavingStep(true);
    try {
      await addStep(workflow.id, { step_type: stepType, name: name.slice(0, 120), step_order: nextOrder, config });
      setTitle('');
      setBody('');
      setTag('');
      setTo('');
      setSubject('');
      await loadAll(workflow.id);
    } finally {
      setSavingStep(false);
    }
  };

  const handleDeleteStep = async (stepId: string) => {
    await deleteStep(stepId);
    await loadAll(workflow.id);
  };

  const handleRun = async () => {
    if (needsCustomer && !customerId) {
      toast({ title: 'Pick a customer first', description: 'A tag step needs a customer to work on.', variant: 'destructive' });
      return;
    }
    setRunning(true);
    try {
      const res = await runWorkflow(workflow.id, customerId || null);
      if (res.ok) {
        setExecutions(await fetchExecutions(workflow.id));
      }
    } finally {
      setRunning(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>{workflow.name}</SheetTitle>
          <SheetDescription>{workflow.description || 'No description'}</SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Status + Run */}
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={workflow.is_active ? 'default' : 'secondary'}>
              {workflow.is_active ? 'Active' : 'Paused'}
            </Badge>
            <span className="text-sm text-muted-foreground">{workflow.run_count || 0} total runs</span>
            <Button size="sm" className="ml-auto gap-2" onClick={handleRun} disabled={running || steps.length === 0}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              Run now
            </Button>
          </div>

          {needsCustomer && (
            <div className="space-y-2">
              <Label>Customer to run on</Label>
              <Select value={customerId} onValueChange={setCustomerId}>
                <SelectTrigger><SelectValue placeholder="Pick a customer" /></SelectTrigger>
                <SelectContent>
                  {customers.length === 0 ? (
                    <div className="px-2 py-1.5 text-sm text-muted-foreground">No customers yet</div>
                  ) : customers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name || c.phone || c.email || 'Unnamed customer'}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Separator />

          {/* Steps */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Workflow Steps</h3>
            {loadingSteps ? (
              <div className="space-y-3">
                {[1, 2, 3].map(i => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : steps.length === 0 ? (
              <div className="text-center py-6 border border-dashed rounded-lg">
                <p className="text-sm text-muted-foreground">No steps configured yet.</p>
                <p className="text-xs text-muted-foreground mt-1">Add a step below. The workflow runs the steps in order.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {steps.map((step, idx) => {
                  const Icon = stepIcons[step.step_type] || Zap;
                  return (
                    <div key={step.id}>
                      <Card className="p-3 flex items-center gap-3">
                        <div className="h-8 w-8 rounded-md bg-primary/10 flex items-center justify-center shrink-0">
                          <Icon className="h-4 w-4 text-primary" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate">{step.name || step.step_type}</p>
                          <p className="text-xs text-muted-foreground capitalize">{step.step_type.replace(/_/g, ' ')}</p>
                        </div>
                        <Badge variant="outline" className="text-xs shrink-0">
                          Step {step.step_order}
                        </Badge>
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" onClick={() => handleDeleteStep(step.id)} aria-label="Delete step">
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </Card>
                      {idx < steps.length - 1 && (
                        <div className="flex justify-center py-1">
                          <ArrowDown className="h-4 w-4 text-muted-foreground" />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add step */}
          <Card className="p-4 space-y-3">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
              <Plus className="h-4 w-4" /> Add a step
            </h3>
            <div className="space-y-2">
              <Label>Step type</Label>
              <Select value={stepType} onValueChange={(v) => setStepType(v as StepType)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STEP_TYPES.map((t) => (
                    <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {stepType === 'send_notification' && (
              <>
                <div className="space-y-2">
                  <Label>Notification title</Label>
                  <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="e.g. Follow up with new customer" />
                </div>
                <div className="space-y-2">
                  <Label>Message</Label>
                  <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={2} placeholder="What should the notification say?" />
                </div>
              </>
            )}

            {stepType === 'add_tag' && (
              <div className="space-y-2">
                <Label>Tag name</Label>
                <Input value={tag} onChange={(e) => setTag(e.target.value)} maxLength={40} placeholder="e.g. VIP" />
              </div>
            )}

            {stepType === 'send_email' && (
              <>
                <div className="space-y-2">
                  <Label>Send to</Label>
                  <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} maxLength={200} placeholder="name@example.com" />
                </div>
                <div className="space-y-2">
                  <Label>Subject</Label>
                  <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
                </div>
                <div className="space-y-2">
                  <Label>Message</Label>
                  <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4000} rows={3} />
                </div>
              </>
            )}

            <Button size="sm" onClick={handleAddStep} disabled={savingStep} className="gap-2">
              {savingStep ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Add step
            </Button>
          </Card>

          <Separator />

          {/* Recent Executions */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Recent Runs</h3>
            {executions.length === 0 ? (
              <p className="text-sm text-muted-foreground">No execution history yet.</p>
            ) : (
              <div className="space-y-2">
                {executions.slice(0, 10).map(exec => (
                  <div key={exec.id} className="flex items-center justify-between gap-3 p-2 rounded-md border text-sm">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={exec.status === 'completed' ? 'default' : exec.status === 'running' ? 'secondary' : 'destructive'}
                        className="text-xs"
                      >
                        {exec.status}
                      </Badge>
                      <span className="text-muted-foreground">Step {exec.current_step}</span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {formatDistanceToNow(new Date(exec.started_at), { addSuffix: true })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
