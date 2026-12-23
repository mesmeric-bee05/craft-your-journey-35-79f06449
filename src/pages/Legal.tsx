import { Link } from "react-router-dom";
import { ArrowLeft, Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEO } from "@/components/seo/SEO";

type LegalKind = "privacy" | "terms" | "data-protection" | "cookies";

interface Section {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
}

interface LegalDoc {
  title: string;
  description: string;
  path: string;
  intro: string;
  sections: Section[];
}

const CONTACT_EMAIL = "support@smartreach.ai";
const UPDATED = "23 December 2026";

const DOCS: Record<LegalKind, LegalDoc> = {
  privacy: {
    title: "Privacy Policy",
    description: "How SmartReach AI collects, uses and protects your business and customer data.",
    path: "/privacy-policy",
    intro:
      "This policy explains what information SmartReach AI collects when you use the platform, why we collect it, and the choices you have. SmartReach AI is based in Nairobi, Kenya.",
    sections: [
      {
        heading: "1. Information we collect",
        bullets: [
          "Account details: your name, email address, phone number and password (stored in hashed form by our authentication provider).",
          "Business details: your business name, location, products, customers and team members that you add to the platform.",
          "Customer conversations: messages, notes and reply suggestions that you create or connect to your business inbox.",
          "Payment records: M-Pesa deposit attempts, amounts, phone numbers and transaction status codes.",
          "Content you ask the AI to help with: prompts, drafts, images and videos you generate.",
          "Usage and security records: sign-in events, audit logs and basic technical data needed to keep the service safe.",
        ],
      },
      {
        heading: "2. How we use information",
        bullets: [
          "To run the features you use: inbox, contacts, marketing, inventory, till, analytics and AI tools.",
          "To process and reconcile M-Pesa payments with Safaricom's Daraja service.",
          "To send messages you request, such as email, SMS or Telegram notifications.",
          "To keep the platform secure, prevent abuse and fix errors.",
          "To send service messages about your account. We do not sell your data or your customers' data.",
        ],
      },
      {
        heading: "3. Service providers we rely on",
        paragraphs: [
          "We use trusted providers to operate the platform. They process data only on our instructions:",
        ],
        bullets: [
          "Supabase for database, login and server functions.",
          "Vercel for website hosting.",
          "Safaricom Daraja for M-Pesa payment prompts and callbacks.",
          "AI providers for content, reply and image or video generation.",
          "Resend for email delivery.",
        ],
      },
      {
        heading: "4. Keeping data safe",
        paragraphs: [
          "Each business's records are separated with row-level security rules in the database. Access to admin tools is limited to authorised accounts. We support multi-factor authentication and keep audit logs of sensitive actions.",
        ],
      },
      {
        heading: "5. Your rights",
        paragraphs: [
          "Under Kenya's Data Protection Act, 2019 you can ask for a copy of your personal data, ask us to correct it, ask us to delete it, or object to how it is used. To make a request, email us at the address below. You can also contact the Office of the Data Protection Commissioner (ODPC) if you are not satisfied with our response.",
        ],
      },
      {
        heading: "6. Contact",
        paragraphs: [
          `Email ${CONTACT_EMAIL} for any privacy question or request.`,
        ],
      },
    ],
  },
  terms: {
    title: "Terms of Service",
    description: "The terms that apply when you use SmartReach AI.",
    path: "/terms",
    intro:
      "These terms govern your use of SmartReach AI. By creating an account or using the platform you agree to them. If you use the platform for a business, you confirm you are allowed to act for that business.",
    sections: [
      {
        heading: "1. Your account",
        bullets: [
          "Give accurate details and keep your login secure. You are responsible for what happens under your account.",
          "Do not share your account in a way that lets other businesses see your data.",
          "Tell us at once if you think your account has been accessed without your permission.",
        ],
      },
      {
        heading: "2. Acceptable use",
        bullets: [
          "Do not use SmartReach AI to send spam, threaten or harass people, or break the law.",
          "Do not upload content that is illegal, hateful or infringes someone else's rights.",
          "Do not try to access other businesses' data, probe the service, or overload it.",
          "You must have permission to message the customers and contacts you store in the platform.",
        ],
      },
      {
        heading: "3. AI-generated content",
        paragraphs: [
          "AI tools can make mistakes. You are responsible for checking any caption, reply, price, or media before you publish or send it. AI suggestions are drafts, not facts. Wellness features are a self-help companion and are not medical or psychological care.",
        ],
      },
      {
        heading: "4. Payments",
        paragraphs: [
          "M-Pesa features use Safaricom's Daraja API. Payments are subject to Safaricom's rules. If a payment does not complete, the transaction is marked failed and your wallet is not credited. Current pricing for paid plans is shown on the website; a paid plan starts only after it is agreed and invoiced.",
        ],
      },
      {
        heading: "5. Service availability and changes",
        paragraphs: [
          "We work to keep the service available and accurate, but we do not promise uninterrupted service. Features that depend on third parties (Safaricom, AI providers, social platforms) can fail or be unavailable. We may change or pause features as the product develops.",
        ],
      },
      {
        heading: "6. Ending use",
        paragraphs: [
          "You can stop using the service at any time. We can suspend an account that breaks these terms or puts other users at risk. On request we will help you export your business records.",
        ],
      },
      {
        heading: "7. Liability",
        paragraphs: [
          "To the extent allowed by law, SmartReach AI is not liable for indirect losses or lost profit from your use of the platform. Nothing in these terms limits rights you have under Kenyan consumer law.",
        ],
      },
      {
        heading: "8. Contact",
        paragraphs: [`Questions about these terms: ${CONTACT_EMAIL}.`],
      },
    ],
  },
  "data-protection": {
    title: "Data Protection",
    description: "How SmartReach AI handles personal data under Kenya's Data Protection Act, 2019.",
    path: "/data-protection",
    intro:
      "This page summarises how SmartReach AI applies Kenya's Data Protection Act, 2019. It complements our Privacy Policy and uses the same contact details.",
    sections: [
      {
        heading: "1. Roles",
        paragraphs: [
          "For your own account and business data you are the data controller, and SmartReach AI is your data processor. For the customer records you store, you are responsible for having a lawful reason to contact those people. For our own account and billing records, SmartReach AI is the controller.",
        ],
      },
      {
        heading: "2. Lawful basis",
        bullets: [
          "Performance of a contract: we process data to give you the service you signed up for.",
          "Legitimate interest: security, abuse prevention and product reliability.",
          "Consent: when you choose to enable a channel or share data with a third party.",
        ],
      },
      {
        heading: "3. Security measures",
        bullets: [
          "Row-level security on every business table so one business cannot read another's records.",
          "Passwords hashed; optional multi-factor authentication.",
          "Server functions check the caller's identity and, where open to the public, their own secret or signature.",
          "Audit logs for sensitive admin and payment actions.",
        ],
      },
      {
        heading: "4. Data breaches",
        paragraphs: [
          "If a breach is likely to put people at risk, we will notify affected parties and the ODPC without undue delay, and explain what happened and what we are doing about it.",
        ],
      },
      {
        heading: "5. Your rights and complaints",
        bullets: [
          "Ask for access to your data, correction, deletion, or a copy in a portable format.",
          "Object to processing based on legitimate interest, or withdraw consent.",
          `Send requests to ${CONTACT_EMAIL}. We reply within a reasonable time and within the period set by the Act.`,
          "You can lodge a complaint with the Office of the Data Protection Commissioner.",
        ],
      },
    ],
  },
  cookies: {
    title: "Cookie Policy",
    description: "What cookies and local storage SmartReach AI uses and why.",
    path: "/cookie-policy",
    intro:
      "SmartReach AI uses a small amount of browser storage so the app can work. We do not use advertising cookies or sell data to ad networks.",
    sections: [
      {
        heading: "1. Strictly needed storage",
        bullets: [
          "Login session: a token in browser storage that keeps you signed in.",
          "Security checks: short-lived values used to protect forms against cross-site request forgery.",
          "Interface settings: your theme (light or dark), language and culture preference.",
        ],
      },
      {
        heading: "2. Optional or local-only storage",
        bullets: [
          "Onboarding and checklist progress stored in the browser.",
          "Offline cache for the app shell, so the app can load on weak networks. You can clear it in your browser settings.",
          "Saved items such as bookmarked competitor posts are kept only in your browser.",
        ],
      },
      {
        heading: "3. Third-party cookies",
        paragraphs: [
          "We do not set third-party advertising cookies. If you sign in with a third-party provider, that provider may set its own cookies under its own policy.",
        ],
      },
      {
        heading: "4. Control",
        paragraphs: [
          "You can clear or block browser storage from your browser settings. If you block strictly needed storage, sign-in and some features will not work.",
        ],
      },
    ],
  },
};

export default function Legal({ kind }: { kind: LegalKind }) {
  const doc = DOCS[kind];

  return (
    <div className="min-h-screen bg-background">
      <SEO title={`${doc.title} — SmartReach AI`} description={doc.description} path={doc.path} />
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2 font-display font-bold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-accent">
              <Shield className="h-4 w-4 text-white" />
            </span>
            SmartReach AI
          </Link>
          <Link to="/">
            <Button variant="ghost" size="sm" className="gap-1">
              <ArrowLeft className="h-4 w-4" /> Home
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
        <h1 className="font-display text-3xl font-bold text-foreground">{doc.title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">Last updated: {UPDATED}</p>
        <p className="mt-6 text-base leading-relaxed text-foreground">{doc.intro}</p>

        {doc.sections.map((section) => (
          <section key={section.heading} className="mt-8">
            <h2 className="font-display text-xl font-semibold text-foreground">{section.heading}</h2>
            {section.paragraphs?.map((p) => (
              <p key={p} className="mt-3 text-sm leading-relaxed text-muted-foreground">
                {p}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                {section.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            )}
          </section>
        ))}

        <p className="mt-10 text-xs text-muted-foreground">
          This page is a plain-language summary for users. It is not legal advice. See also the{" "}
          <Link to="/privacy-policy" className="underline hover:text-foreground">Privacy Policy</Link>,{" "}
          <Link to="/terms" className="underline hover:text-foreground">Terms of Service</Link>,{" "}
          <Link to="/data-protection" className="underline hover:text-foreground">Data Protection</Link> and{" "}
          <Link to="/cookie-policy" className="underline hover:text-foreground">Cookie Policy</Link>.
        </p>
      </main>
    </div>
  );
}
