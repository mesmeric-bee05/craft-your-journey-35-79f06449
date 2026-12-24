import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Smartphone, Info, PhoneCall } from 'lucide-react';

const menu = [
  { key: '1', label: 'Wallet balance', detail: 'Shows the wallet balance for the account linked to your phone number.' },
  { key: '2', label: 'Top up wallet', detail: 'Pick KES 50, 100, 500 or 1000. An M-Pesa prompt is sent to the same phone. Pick 0 to cancel.' },
  { key: '3', label: 'Recent activity', detail: 'Shows your last 4 transactions with status (OK, Pending, Failed or Cancelled).' },
  { key: '4', label: "Today's payments", detail: "Shows today's completed payments total from midnight, Nairobi time." },
  { key: '5', label: 'Help', detail: 'Shows the support email and a short reminder.' },
];

const steps = [
  'Dial the SmartReach short code on the phone linked to your SmartReach account.',
  'Pick 1 to see your wallet balance. Pick 2 to top up and then pick an amount.',
  'Approve the M-Pesa prompt on the same phone. Your wallet is credited only after M-Pesa confirms the payment.',
  'Pick 3 for recent activity, 4 for today\'s payments, or 5 for help.',
];

export function UssdSection() {
  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="flex items-center gap-2"><Smartphone className="w-5 h-5" />Use SmartReach on any phone (USSD)</CardTitle>
          <Badge variant="secondary">Short code not assigned yet</Badge>
        </div>
        <CardDescription>
          Check your wallet and top up with a simple phone menu. No internet is needed. This channel is built and tested with simulated requests, but it is not live on a phone short code yet, so you cannot dial it today.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex gap-3 rounded-lg border border-border bg-muted/50 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 flex-shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            Short code: <span className="font-medium text-foreground">not assigned yet</span>. The steps below show how the menu works and what is needed to make it live.
          </p>
        </div>

        <div>
          <h4 className="mb-3 flex items-center gap-2 text-sm font-medium text-muted-foreground"><PhoneCall className="h-4 w-4" />Dial steps</h4>
          <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
            {steps.map((step) => <li key={step}>{step}</li>)}
          </ol>
        </div>

        <div>
          <h4 className="mb-3 text-sm font-medium text-muted-foreground">Menu options</h4>
          <div className="grid gap-3 sm:grid-cols-2">
            {menu.map((item) => (
              <div key={item.key} className="flex items-start gap-3 rounded-lg bg-muted/50 p-3">
                <kbd className="rounded border bg-background px-2 py-1 text-xs font-semibold shadow-sm">{item.key}</kbd>
                <div>
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{item.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div>
          <h4 className="mb-2 text-sm font-medium text-muted-foreground">Before you dial</h4>
          <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
            <li>The number that dials must match the phone number saved in your SmartReach profile (Settings &gt; Phone).</li>
            <li>Each top up sends one M-Pesa prompt. A phone can start at most 5 top up prompts per hour.</li>
            <li>Your wallet changes only after M-Pesa confirms the payment. A prompt that is ignored or cancelled takes no money.</li>
            <li>Network charges from your mobile operator may apply.</li>
          </ul>
        </div>

        <div className="rounded-lg border border-border p-4">
          <h4 className="mb-2 text-sm font-medium">For the account owner: get the short code live</h4>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Buy a USSD short code from a mobile network or an aggregator (for example Africa&rsquo;s Talking).</li>
            <li>Set the aggregator callback URL to <code className="break-all rounded bg-muted px-1 py-0.5 text-xs">https://kvvaaupclqzjelgcsrbe.supabase.co/functions/v1/ussd?token=&lt;USSD_CALLBACK_TOKEN&gt;</code>, using the value saved in the Supabase secret <code className="rounded bg-muted px-1 py-0.5 text-xs">USSD_CALLBACK_TOKEN</code>.</li>
            <li>Dial the new code on a real phone and test: balance, top up with a small amount, recent activity.</li>
            <li>After that, replace &ldquo;not assigned yet&rdquo; in this Help section with the real short code.</li>
          </ol>
        </div>
      </CardContent>
    </Card>
  );
}
