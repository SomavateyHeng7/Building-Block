import type { Metadata } from "next";
import Link from "next/link";
import BackLink from "@/components/app/BackLink";
import { COMPANY } from "@/lib/site/contact";

export const metadata: Metadata = {
  title: "Terms of use · Building Block",
  description: "The terms for using Building Block: your diagrams are yours, kept on your device, and the app is provided as is.",
};

/**
 * When these terms last changed. Update it with every change, and say what changed on /changelog. Unlike the privacy
 * notice, accepting them isn't recorded: using the site is the agreement, as the first section says.
 * Have changes checked by someone qualified in the law that applies to Somatech before publishing.
 */
const TERMS_UPDATED = "21 December 2026";

const SECTIONS: { title: string; body: string[] }[] = [
  {
    title: "Agreement",
    body: [
      `These terms are an agreement between you and ${COMPANY}, which builds and runs Building Block. By using the site or the app you agree to them. If you use Building Block for a company or other organisation, you agree on its behalf and confirm you're allowed to. If you don't agree, please don't use Building Block.`,
    ],
  },
  {
    title: "What Building Block is",
    body: [
      "Building Block is an app for drawing architecture diagrams that runs in your web browser. The free plan needs no account. Diagrams are created, edited, imported and exported on your own device; they are not uploaded to us.",
    ],
  },
  {
    title: "Your diagrams are yours",
    body: [
      `You own the diagrams you make and everything you put in them. ${COMPANY} claims no rights to them and cannot see them, because they never reach our servers.`,
      "Because the only copy of a diagram is the file you save, keeping that file safe is up to you. A diagram you haven't saved exists only in the open tab and is lost if the tab closes, reloads or crashes, unless you've turned on recovery copies. Save often and keep backups of diagrams that matter. We can't recover a diagram for you.",
      "You're responsible for what you put in your diagrams and for having the right to use it, including anything you import from other tools or files, logos you add to exports, and diagrams you share with others.",
    ],
  },
  {
    title: "Acceptable use",
    body: [
      "Please don't use Building Block to break the law or anyone's rights, try to disrupt or overload the site, get around its security, or copy, resell or rebrand the app itself as your own service. We may block access from anyone who does.",
    ],
  },
  {
    title: "Templates, icons and exports",
    body: [
      "You may use the built-in templates and icons in your own diagrams and in the files you export from them, including for commercial work. You may not sell or redistribute the templates or icons on their own, separately from diagrams you've made.",
      "Importing from and exporting to other tools' formats (such as draw.io, Visio, Mermaid, PlantUML or Terraform) is offered for convenience. Those names belong to their owners, and Building Block isn't affiliated with or endorsed by them. A converted diagram may not match the original exactly, so check it before relying on it.",
    ],
  },
  {
    title: "Paid plans",
    body: [
      `Paid plans are arranged directly with ${COMPANY} (see Pricing). They're governed by these terms together with the written agreement or order you make with us, which covers price, payment and what's included. Where the two differ, that agreement wins.`,
    ],
  },
  {
    title: "Changes and availability",
    body: [
      "We improve Building Block regularly, so features may change, and we may pause the site for maintenance. We aim to keep it available but can't promise it always will be. Because your diagrams are files on your device, they stay yours and usable in any copy of the app even if the site is unavailable.",
    ],
  },
  {
    title: "No warranty",
    body: [
      `Building Block is provided "as is" and "as available". To the extent the law allows, ${COMPANY} makes no promises that it will be free of errors or interruptions, or that its diagrams, layouts, checks, conversions or exports will be accurate or fit a particular purpose. Review your work before relying on it.`,
    ],
  },
  {
    title: "Limitation of liability",
    body: [
      `To the extent the law allows, ${COMPANY} isn't liable for indirect or consequential losses, or for lost data, profits or business, arising from your use of Building Block, including losing a diagram you hadn't saved. For the free plan, our total liability is limited to USD 100; for a paid plan, to what you paid us in the twelve months before the claim. Nothing in these terms limits liability that the law doesn't allow to be limited, or your rights as a consumer.`,
    ],
  },
  {
    title: "Changes to these terms",
    body: [
      "We may update these terms. The date at the top shows when they last changed, and we note significant changes on the What's new page. If you keep using Building Block after a change, the new terms apply.",
    ],
  },
];

export default function TermsPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-12 sm:px-6 sm:py-16">
      <BackLink href="/">Home</BackLink>
      <header className="flex flex-col gap-3">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">Terms of use</h1>
        <p className="text-zinc-600 dark:text-zinc-400">
          Short version: your diagrams are yours and stay on your device, so save and back them up. Use the app fairly.
          It&apos;s provided as is.
        </p>
        <p className="text-xs text-zinc-500">Last updated {TERMS_UPDATED}</p>
      </header>
      {SECTIONS.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">{section.title}</h2>
          {section.body.map((paragraph) => (
            <p key={paragraph} className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Contact</h2>
        <p className="text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
          Questions about these terms? Reach us through the{" "}
          <Link href="/contact" className="underline hover:text-zinc-900 dark:hover:text-zinc-100">
            contact page
          </Link>
          . How we handle personal data is explained in the{" "}
          <Link href="/privacy" className="underline hover:text-zinc-900 dark:hover:text-zinc-100">
            privacy notice
          </Link>
          .
        </p>
      </section>
    </main>
  );
}
