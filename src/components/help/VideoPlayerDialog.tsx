import { useState } from 'react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  ChevronLeft, ChevronRight, CheckCircle, LayoutDashboard,
  MessageSquare, Sparkles, Wallet, Video, Users,
  Shield, Zap, BarChart3, Send, Bot, CreditCard, UserPlus, Lock,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface WalkthroughStep {
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  gradient: string;
  tips: string[];
}

const tutorialWalkthroughs: Record<number, WalkthroughStep[]> = {
  1: [
    { title: 'Your dashboard', description: 'The dashboard shows your main numbers: conversations, sales, customers and business health.', icon: LayoutDashboard, gradient: 'from-primary/20 to-accent/20', tips: ['Use Quick Actions to jump to common tasks', 'Open Reports for a fuller summary'] },
    { title: 'Move around the app', description: 'The sidebar links to every part of SmartReach: Inbox, AI Marketing, Till, Inventory, Analytics and more.', icon: Zap, gradient: 'from-accent/20 to-primary/20', tips: ['Press Ctrl+K (or ⌘K on a Mac) to search', 'On a phone, open the menu to see the sidebar'] },
    { title: 'Notifications', description: 'The bell shows new messages, assignments and alerts.', icon: Shield, gradient: 'from-primary/30 to-secondary/30', tips: ['Open Settings → Notifications to choose what you get', 'Tap a notification to go to its page'] },
    { title: 'Business health', description: 'The SmartReach score combines your sales, customers and response habits into one number.', icon: BarChart3, gradient: 'from-chart-1/20 to-chart-3/20', tips: ['Open Analytics for the full breakdown', 'Check it weekly to see progress'] },
  ],
  2: [
    { title: 'One inbox for every channel', description: 'Customer messages from the channels you connect appear in one list.', icon: MessageSquare, gradient: 'from-accent/20 to-primary/20', tips: ['Connect channels in Settings → Channels', 'Filter by status or search by name'] },
    { title: 'Replying to a customer', description: 'Open a conversation to read the thread and send a reply.', icon: Send, gradient: 'from-primary/20 to-accent/20', tips: ['Type / in the message box to insert a quick reply', 'Use an internal note for team-only comments'] },
    { title: 'AI reply suggestions', description: 'SmartReach suggests a reply based on the conversation. Check it before you send.', icon: Bot, gradient: 'from-primary/30 to-secondary/30', tips: ['Edit the suggestion to fit your voice', 'It never invents prices or stock'] },
    { title: 'Keyboard shortcuts', description: 'Move between conversations without the mouse.', icon: Users, gradient: 'from-chart-2/20 to-chart-4/20', tips: ['Press J and K for next and previous', 'Press ? to see all shortcuts'] },
  ],
  3: [
    { title: 'Choose what to create', description: 'Pick a format: social caption, SMS, poster, ad copy, video script, 7-day plan and more.', icon: Sparkles, gradient: 'from-primary/30 to-secondary/30', tips: ['Use Quick start for common tasks', 'Pick a goal such as drive sales or build trust'] },
    { title: 'Write your prompt', description: 'Describe what you want and add the real facts: price, place, dates and how to order.', icon: MessageSquare, gradient: 'from-accent/20 to-primary/20', tips: ['Missing details stay as [placeholders]', 'Pick English, Kiswahili, Sheng or Kenglish'] },
    { title: 'Content history', description: 'Every piece you generate is saved so you can copy it again.', icon: BarChart3, gradient: 'from-chart-1/20 to-chart-5/20', tips: ['Rate a piece to remember what worked', 'Mark a piece as used when you post it'] },
    { title: 'Content calendar', description: 'Plan posts and campaigns on a month view.', icon: BarChart3, gradient: 'from-primary/20 to-accent/20', tips: ['Click a day to add an event', 'Drag an event to move it to another day'] },
  ],
  4: [
    { title: 'M-Pesa on Till', description: 'Send an M-Pesa prompt to your own phone or a saved customer.', icon: CreditCard, gradient: 'from-success/20 to-primary/20', tips: ['The customer enters their PIN on their phone', 'The wallet is credited only after Safaricom confirms'] },
    { title: 'Wallet and transactions', description: 'See your balance and every deposit and payment in one place.', icon: Wallet, gradient: 'from-primary/20 to-success/20', tips: ['Open Till to start a deposit', 'Each payment shows its status'] },
    { title: 'Keeping payments safe', description: 'Payment keys are stored encrypted and never shown again.', icon: Shield, gradient: 'from-warning/20 to-primary/20', tips: ['Only the business owner sets charge amounts', 'Every payment callback is checked for amount and phone'] },
  ],
  5: [
    { title: 'Live Studio', description: 'Open Live Studio from the sidebar or the Go Live tab in AI Marketing.', icon: Video, gradient: 'from-destructive/20 to-accent/20', tips: ['Check your camera and microphone first', 'Past streams appear in Recent Streams'] },
    { title: 'Stream details', description: 'Give your stream a title and choose where you want to go live.', icon: MessageSquare, gradient: 'from-accent/20 to-destructive/20', tips: ['Test before you go live', 'Keep your phone or computer plugged in'] },
    { title: 'After the stream', description: 'Review past streams and viewer numbers in the Go Live tab.', icon: BarChart3, gradient: 'from-primary/20 to-chart-3/20', tips: ['Use the numbers to plan your next stream', 'Share the replay link with customers'] },
  ],
  6: [
    { title: 'Invite your team', description: 'Open Settings → Team to add team members.', icon: UserPlus, gradient: 'from-warning/20 to-primary/20', tips: ['Enter their email and choose a role', 'You can remove a member at any time'] },
    { title: 'Roles', description: 'Owners and admins manage settings and billing. Agents handle conversations in the Inbox.', icon: Lock, gradient: 'from-primary/20 to-warning/20', tips: ['Give admin access only to people you trust', 'Agents can still use AI reply suggestions'] },
    { title: 'Team performance', description: 'Open Analytics → Team to see response times and conversations handled.', icon: BarChart3, gradient: 'from-chart-2/20 to-chart-4/20', tips: ['Use it in weekly check-ins', 'Set response targets in Settings → SLA'] },
  ],
};

interface VideoPlayerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tutorial: { id: number; title: string; category: string } | null;
  onComplete: (id: number) => void;
}

export function VideoPlayerDialog({ open, onOpenChange, tutorial, onComplete }: VideoPlayerDialogProps) {
  const [currentStep, setCurrentStep] = useState(0);

  if (!tutorial) return null;

  const steps = tutorialWalkthroughs[tutorial.id] || tutorialWalkthroughs[1];
  const step = steps[currentStep];
  const progress = ((currentStep + 1) / steps.length) * 100;
  const isLast = currentStep === steps.length - 1;

  const handleNext = () => {
    if (isLast) {
      onComplete(tutorial.id);
      onOpenChange(false);
      setCurrentStep(0);
    } else {
      setCurrentStep(s => s + 1);
    }
  };

  const handlePrev = () => setCurrentStep(s => Math.max(0, s - 1));

  const handleClose = (val: boolean) => {
    if (!val) setCurrentStep(0);
    onOpenChange(val);
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="sm:max-w-2xl p-0 overflow-hidden">
        {/* Visual Header */}
        <div className={cn('relative h-48 sm:h-56 bg-gradient-to-br flex flex-col items-center justify-center gap-3', step.gradient)}>
          <div className="w-16 h-16 rounded-2xl bg-background/90 flex items-center justify-center shadow-lg">
            <step.icon className="w-8 h-8 text-primary" />
          </div>
          <h3 className="text-lg font-bold text-foreground text-center px-4">{step.title}</h3>
          <div className="absolute top-3 left-3">
            <Badge variant="secondary" className="text-xs">{tutorial.category}</Badge>
          </div>
          <div className="absolute top-3 right-10">
            <Badge variant="outline" className="text-xs bg-background/80">
              {currentStep + 1} / {steps.length}
            </Badge>
          </div>
        </div>

        <div className="p-6 space-y-5">
          <DialogHeader>
            <DialogTitle className="sr-only">{step.title}</DialogTitle>
            <DialogDescription className="text-sm text-foreground/80 leading-relaxed">
              {step.description}
            </DialogDescription>
          </DialogHeader>

          {/* Tips */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Tips</p>
            <ul className="space-y-1.5">
              {step.tips.map((tip, i) => (
                <li key={i} className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle className="w-4 h-4 text-primary mt-0.5 flex-shrink-0" />
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Progress */}
          <Progress value={progress} className="h-1.5" />

          {/* Navigation */}
          <div className="flex items-center justify-between pt-1">
            <Button variant="ghost" size="sm" onClick={handlePrev} disabled={currentStep === 0} className="gap-1">
              <ChevronLeft className="w-4 h-4" /> Previous
            </Button>
            <Button size="sm" onClick={handleNext} className="gap-1">
              {isLast ? (
                <>
                  <CheckCircle className="w-4 h-4" /> Complete
                </>
              ) : (
                <>
                  Next <ChevronRight className="w-4 h-4" />
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
