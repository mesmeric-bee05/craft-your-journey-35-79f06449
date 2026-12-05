import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { BadgeCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { DashboardLayout } from "@/components/layout/DashboardLayout";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Copy, Check, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { SUPABASE_PROJECT_ID, SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/lib/supabaseConfig";
import { toast } from "sonner";

const VERCEL = "https://craft-your-journey-ecru.vercel.app";

function CopyLine({ label, value }: { label: string; value: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <div className="flex gap-2">
        <code className="flex-1 break-all rounded-md border bg-muted px-2 py-1.5 text-xs">{value}</code>
        <Button size="icon" variant="secondary" aria-label={`Copy ${label}`} onClick={async () => {
          await navigator.clipboard.writeText(value); setDone(true); toast.success("Copied");
          setTimeout(() => setDone(false), 1500);
        }}>{done ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}</Button>
      </div>
    </div>
  );
}

type Step = { id: string; title: string; why: string; items: React.ReactNode[]; extra?: React.ReactNode };

type MpesaStatus = {
  configured: boolean; mode: "test" | "live"; payment_type: "paybill" | "till";
  callback_token_set: boolean; receiver_last3: string | null;
  credentials_accepted: boolean | null; checked_at: string; source?: "env" | "vault" | null;
};

function MpesaCheck() {
  const [loading, setLoading] = useState(false);
  const [st, setSt] = useState<MpesaStatus | null>(null);
  const run = async () => {
    setLoading(true);
    const { data, error } = await supabase.functions.invoke<MpesaStatus>("mpesa-status", { body: {} });
    setLoading(false);
    if (error || !data) { toast.error("Couldn't check M-Pesa keys. Admins only."); return; }
    setSt(data);
  };
  const ready = st?.configured && st.mode === "live" && st.credentials_accepted;
  return (
    <div className="space-y-2 rounded-md border border-border/60 p-3 text-sm">
      <Button size="sm" variant="outline" onClick={run} disabled={loading}>
        {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Check my M-Pesa keys
      </Button>
      <p className="text-xs text-muted-foreground">Asks Safaricom if your keys work. Never charges anyone.</p>
      {st && (
        <ul className="space-y-1">
          <li>Keys saved: <b>{st.configured ? "yes" : "no"}</b></li>
          <li>Mode: <b>{st.mode === "live" ? "Live (real money)" : "Test (no real money)"}</b></li>
          <li>Payment type: <b>{st.payment_type === "paybill" ? "Paybill" : "Till (Buy Goods)"}</b>{st.receiver_last3 && <> · number ending {st.receiver_last3}</>}</li>
          <li>Safaricom accepts keys: <b>{st.credentials_accepted == null ? "not checked" : st.credentials_accepted ? "yes" : "no"}</b></li>
          <li className={ready ? "text-primary" : "text-destructive"}>
            {ready ? "Ready for a real payment." : "Not ready for real money yet: live Safaricom keys and live mode are needed."}
          </li>
        </ul>
      )}
    </div>
  );
}


type LiveCheck = { ready: boolean; shortcode_is_real: boolean; passkey_looks_valid: boolean; live_credentials_accepted: boolean; shortcode_last3: string };
function LiveKeyCheck() {
  const empty = { consumer_key: "", consumer_secret: "", passkey: "", shortcode: "", till_number: "" };
  const [f, setF] = useState({ ...empty });
  const [mode, setMode] = useState<"live" | "test">("live");
  const [payType, setPayType] = useState<"paybill" | "till">("paybill");
  const [loading, setLoading] = useState<"check" | "save" | null>(null);
  const [r, setR] = useState<LiveCheck | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const invalidateCheck = () => { setR(null); setSaved(null); };

  const complete = f.consumer_key.trim() && f.consumer_secret.trim() && f.passkey.trim() && f.shortcode.trim()
    && (payType === "paybill" || f.till_number.trim());

  const check = async () => {
    setLoading("check"); setR(null); setSaved(null);
    const { data, error } = await supabase.functions.invoke<LiveCheck>("mpesa-validate-credentials", { body: f });
    setLoading(null);
    if (error || !data) { toast.error("Check failed. Admins only, up to 10 checks an hour."); return; }
    setR(data);
  };

  const save = async () => {
    setLoading("save");
    const { data, error } = await supabase.functions.invoke<{ saved: boolean; error?: string; shortcode_last3?: string }>(
      "mpesa-save-credentials",
      { body: { ...f, mode, transaction_type: payType, till_number: payType === "till" ? f.till_number : undefined } },
    );
    setLoading(null);
    if (error || !data?.saved) {
      const msg = (data as { error?: string } | null)?.error ?? "Could not save the keys. Admins only, up to 10 saves an hour.";
      toast.error(msg);
      return;
    }
    setSaved(`${data.shortcode_last3 ? `…${data.shortcode_last3}` : "your number"}`);
    setF({ ...empty });
    setR(null);
    toast.success("M-Pesa keys saved. Deposit from the Till page to test them.");
  };

  const field = (k: keyof typeof f, label: string) => (
    <label className="block space-y-1 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <Input type={k === "shortcode" || k === "till_number" ? "text" : "password"} autoComplete="off" disabled={!!loading} value={f[k]} onChange={(e) => { setF({ ...f, [k]: e.target.value }); invalidateCheck(); }} />
    </label>
  );

  return (
    <div className="mt-3 space-y-3 rounded-md border border-border/60 p-3 text-sm">
      <p className="font-medium">Save my Safaricom keys</p>
      <p className="text-xs text-muted-foreground">
        Admins only. Keys are checked with Safaricom first, then stored encrypted on the server. They are never shown again, never logged, and never sent to another browser.
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block space-y-1 text-xs">
          <span className="text-muted-foreground">Mode</span>
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" disabled={!!loading} value={mode} onChange={(e) => { setMode(e.target.value as "live" | "test"); invalidateCheck(); }}>
            <option value="live">Live — real money</option>
            <option value="test">Safaricom practice (no money)</option>
          </select>
        </label>
        <label className="block space-y-1 text-xs">
          <span className="text-muted-foreground">Payment type</span>
          <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" disabled={!!loading} value={payType} onChange={(e) => { setPayType(e.target.value as "paybill" | "till"); invalidateCheck(); }}>
            <option value="paybill">Paybill</option>
            <option value="till">Till (Buy Goods)</option>
          </select>
        </label>
        {field("consumer_key", "Consumer key")}
        {field("consumer_secret", "Consumer secret")}
        {field("passkey", "Passkey")}
        {field("shortcode", payType === "paybill" ? "Paybill number" : "Store number")}
        {payType === "till" && field("till_number", "Till number")}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={check} disabled={!!loading || !complete}>
          {loading === "check" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Check with Safaricom
        </Button>
        <Button size="sm" onClick={save} disabled={!!loading || !complete || !r?.ready || mode !== "live"}>
          {loading === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Save these keys
        </Button>
      </div>
      {r && (
        <ul className="space-y-1 text-xs">
          <li>Real Paybill (not practice): <b>{r.shortcode_is_real ? "yes" : "no"}</b> · ending {r.shortcode_last3}</li>
          <li>Passkey format looks right: <b>{r.passkey_looks_valid ? "yes" : "no"}</b></li>
          <li>Safaricom accepts the keys: <b>{r.live_credentials_accepted ? "yes" : "no"}</b></li>
          <li className={r.live_credentials_accepted ? "text-primary" : "text-destructive"}>
            {r.live_credentials_accepted ? "Checked. You can save these keys now." : "Not ready. Check the values from your Safaricom Daraja app."}
          </li>
        </ul>
      )}
      {saved && <p className="text-xs text-primary">Saved for {saved}. Keys are encrypted at rest.</p>}
    </div>
  );
}

function VerifyBusinesses() {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [pending, setPending] = useState<Set<string>>(new Set());
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-verify-businesses"],
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("businesses").select("id, name, is_verified").order("name").limit(500);
      if (error) throw error;
      return data;
    },
  });
  const set = async (id: string, v: boolean) => {
    if (pending.has(id)) return;
    setPending((previous) => new Set(previous).add(id));
    // The badge is written through an admin-only database function; the app can
    // no longer set businesses.is_verified directly, so this keeps the switch
    // working for admins while a non-admin is refused in the database.
    try {
      const { error } = await supabase.rpc("admin_set_business_verified", {
        _business_id: id,
        _verified: v,
      });
      if (error) throw error;
      const { data: saved, error: readError } = await supabase.from("businesses")
        .select("is_verified").eq("id", id).single();
      if (readError || saved.is_verified !== v) throw new Error("Badge change could not be confirmed");
      await qc.invalidateQueries({ queryKey: ["admin-verify-businesses"] });
      toast.success(v ? "Business verified" : "Badge removed");
    } catch {
      toast.error("Couldn't save and confirm the badge. Check admin access and try again.");
    } finally {
      setPending((previous) => { const next = new Set(previous); next.delete(id); return next; });
    }
  };
  const rows = (data ?? []).filter((b) => b.name?.toLowerCase().includes(q.toLowerCase()));
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><BadgeCheck className="h-5 w-5 text-primary" />Verified badge</CardTitle>
        <CardDescription>Only admins can give or remove it. Other users are refused.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input placeholder="Search businesses" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search businesses" />
        {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
        {error && <p className="text-sm text-destructive">Couldn't load businesses.</p>}
        {!isLoading && !error && rows.length === 0 && <p className="text-sm text-muted-foreground">No businesses found.</p>}
        <ul className="max-h-72 divide-y divide-border overflow-y-auto">
          {rows.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="truncate">{b.name}</span>
              <Switch checked={!!b.is_verified} disabled={pending.has(b.id)} onCheckedChange={(v) => set(b.id, v)} aria-label={`Verified badge for ${b.name}`} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const steps: Step[] = [
  {
    id: "vercel", title: "1. Connect the Vercel site to this backend",
    why: "So the Vercel site shares the same sign-in, data and AI as the main live link.",
    items: [
      <>Open vercel.com → your project → <b>Settings</b> → <b>Environment Variables</b>.</>,
      <>Replace the three values below (they're public, not secret).</>,
      <>Delete any AI or provider keys stored there — they must never be in the website.</>,
      <>Go to <b>Deployments</b> → the latest one → <b>Redeploy</b>.</>,
    ],
    extra: (
      <div className="space-y-2">
        <CopyLine label="VITE_SUPABASE_URL" value={SUPABASE_URL} />
        <CopyLine label="VITE_SUPABASE_PUBLISHABLE_KEY" value={SUPABASE_PUBLISHABLE_KEY} />
        <CopyLine label="VITE_SUPABASE_PROJECT_ID" value={SUPABASE_PROJECT_ID} />
      </div>
    ),
  },
  {
    id: "redirect", title: "2. Allow the Vercel address for sign-in emails",
    why: "So confirm and password-reset emails bring people back to the Vercel site.",
    items: [
      <>In Lovable: <b>More → Users → Auth settings → Advanced → Redirect URLs</b>.</>,
      <>Add the address below and save.</>,
      <>Test: on the Vercel site use <b>Forgot password</b> and check the email link opens Vercel.</>,
    ],
    extra: <CopyLine label="Redirect URL" value={`${VERCEL}/**`} />,
  },
  {
    id: "mpesa", title: "3. Small real M-Pesa payment",
    why: "Proves the wallet balance and transaction status update from a real Safaricom confirmation.",
    items: [
      <>Save your phone number (07XX…) in your <Link className="underline" to="/settings">Settings</Link>.</>,
      <>Open <Link className="underline" to="/till">Till</Link> → <b>Deposit</b> → enter <b>KES 10</b> → Send.</>,
      <>Enter your M-Pesa PIN on your phone.</>,
      <>Watch the balance and the new transaction turn <b>completed</b>, then tell us.</>,
    ],
    extra: <><MpesaCheck /><LiveKeyCheck /></>,
  },
  {
    id: "chatgpt", title: "4. Connect ChatGPT",
    why: "Lets ChatGPT read and add customers for your business only.",
    items: [
      <>ChatGPT → <b>Settings → Connectors</b> (turn on Developer mode if asked) → <b>Add connector</b>.</>,
      <>Paste the URL from <Link className="underline" to="/settings/ai-assistant">Connect your AI assistant</Link> (Copy button).</>,
      <>Sign in with your SmartReach account and approve access.</>,
      <>Ask “List my customers”, then “Add customer Jane, 0712345678”.</>,
    ],
  },
  {
    id: "voice", title: "5. Listen to the voice guide on your phone",
    why: "Phones have different voices; only a real device can tell which languages speak.",
    items: [
      <>On your phone open the live link → <Link className="underline" to="/capital">Capital</Link> → <b>Guide me by voice</b>.</>,
      <>Try English, Kiswahili, Sheng' and Kenglish.</>,
      <>Note which speak aloud and which show “plays as text”, and tell us.</>,
    ],
  },
  {
    id: "finance", title: "6. Pick one financing model",
    why: "All pages should use one set of numbers.",
    items: [
      <>Choose <b>Renewed KES 19.5M plan</b> or the <b>Source-of-Truth Baseline</b> figures.</>,
      <>Tell us your choice; every page will then use it.</>,
    ],
  },
];

const KEY = "setup-checklist-done";

export default function SetupChecklist() {
  const [done, setDone] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
  });
  const toggle = (id: string, v: boolean) => {
    const next = { ...done, [id]: v }; setDone(next); localStorage.setItem(KEY, JSON.stringify(next));
  };
  const count = steps.filter((s) => done[s.id]).length;
  return (
    <DashboardLayout>
      <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
        <div>
          <h1 className="font-display text-2xl font-bold">Setup checklist</h1>
          <p className="text-sm text-muted-foreground">Six steps only you can do. {count} of {steps.length} done.</p>
        </div>
        {steps.map((s) => (
          <Card key={s.id} className={done[s.id] ? "opacity-70" : ""}>
            <CardHeader className="pb-3">
              <div className="flex items-start gap-3">
                <Checkbox id={s.id} checked={!!done[s.id]} onCheckedChange={(v) => toggle(s.id, v === true)} aria-label={`Mark ${s.title} done`} className="mt-1" />
                <div>
                  <CardTitle className="text-base"><label htmlFor={s.id}>{s.title}</label></CardTitle>
                  <CardDescription>{s.why}</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pl-12">
              <ol className="list-decimal space-y-1.5 pl-4 text-sm">{s.items.map((it, i) => <li key={i}>{it}</li>)}</ol>
              {s.extra}
            </CardContent>
          </Card>
        ))}
        <VerifyBusinesses />
      </div>
    </DashboardLayout>
  );
}
