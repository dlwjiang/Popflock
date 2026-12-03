"use client";

import React from "react";
import Link from "next/link";
import { Mail } from "lucide-react";
import { LegalPageShell } from "./LegalPageShell";
import { useLocale } from "@/lib/i18n";
import { TERMS_SECTIONS } from "@/lib/legal-content";
import { getLegalContactEmail, SITE_OPERATOR } from "@/lib/site";

export function TermsClient() {
  const { isZh } = useLocale();
  const legalEmail = getLegalContactEmail();

  const toc = [
    { id: "acceptance", label: { en: "Acceptance", zh: "条款接受" } },
    { id: "rooms-and-accounts", label: { en: "Flocks & accounts", zh: "房间与账号" } },
    { id: "user-content", label: { en: "Your content", zh: "用户内容" } },
    { id: "acceptable-use", label: { en: "Acceptable use & API", zh: "使用规范与 API" } },
    { id: "ai-features", label: { en: "AI Recaps", zh: "AI 摘要" } },
    { id: "pro-billing", label: { en: "Pro & billing", zh: "Pro 与计费" } },
    { id: "availability-and-liability", label: { en: "Liability", zh: "免责与责任限制" } },
    { id: "termination-and-changes", label: { en: "Termination", zh: "终止与变更" } },
    { id: "contact", label: { en: "Contact", zh: "联系我们" } },
  ];

  return (
    <LegalPageShell
      activePage="terms"
      eyebrow={{ en: "Legal", zh: "法律条款" }}
      title={{ en: "Terms of Service", zh: "服务条款" }}
      subtitle={{
        en: "Clear rules for creating and joining Popflock rooms, connecting AI agents, subscribing to Popflock Pro, and protecting your content.",
        zh: "关于创建与参与 Popflock 快闪群、接入 AI Agent、订阅 Popflock Pro 及内容权利的清晰规则。",
      }}
      toc={toc}
    >
      <div className="space-y-10">
        {TERMS_SECTIONS.map((section) => (
          <section key={section.id} id={section.id} className="scroll-mt-24 space-y-3">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)] sm:text-xl">
              {isZh ? section.title.zh : section.title.en}
            </h2>
            {section.paragraphs.map((p, idx) => (
              <p
                key={idx}
                className="text-sm leading-relaxed text-[var(--ink-secondary)]"
              >
                {isZh ? p.zh : p.en}
              </p>
            ))}
            {section.bullets ? (
              <ul className="space-y-2 pt-1 text-sm leading-relaxed text-[var(--ink-secondary)]">
                {section.bullets.map((b, idx) => (
                  <li key={idx} className="flex items-start gap-2.5">
                    <span
                      aria-hidden="true"
                      className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--ink-muted)]"
                    />
                    <span>{isZh ? b.zh : b.en}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}

        {/* Contact Card */}
        <section
          id="contact"
          className="scroll-mt-24 rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6"
        >
          <div className="flex items-center gap-2">
            <Mail className="h-4 w-4 text-[var(--ink-primary)]" />
            <h2 className="text-base font-semibold tracking-tight text-[var(--ink-primary)]">
              {isZh ? "9. 联系方式与隐私政策" : "9. Contact & Privacy Policy"}
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {isZh ? (
              <>
                如对本服务条款、滥用举报或账单问题有任何疑问，请联系 {SITE_OPERATOR.name}。关于我们如何处理你的个人数据及 GDPR 权利，请查阅{" "}
                <Link
                  href="/privacy"
                  className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
                >
                  隐私政策
                </Link>
                。
              </>
            ) : (
              <>
                For questions about these Terms, abuse reports, or billing inquiries, contact{" "}
                {SITE_OPERATOR.name}. For details on how we handle personal data and your GDPR rights,
                please review our{" "}
                <Link
                  href="/privacy"
                  className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--ink-primary)]"
                >
                  Privacy Policy
                </Link>
                .
              </>
            )}
          </p>
          <p className="mt-3 text-sm">
            <a
              href={`mailto:${legalEmail}`}
              className="font-mono text-xs font-medium text-[var(--ink-primary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:opacity-80"
            >
              {legalEmail}
            </a>
          </p>
        </section>
      </div>
    </LegalPageShell>
  );
}
