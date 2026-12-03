"use client";

import React from "react";
import { Download, Mail, Shield, SlidersHorizontal, Trash2 } from "lucide-react";
import { useConsent } from "./ConsentProvider";
import { LegalPageShell } from "./LegalPageShell";
import { useAuth } from "@/lib/auth-context";
import { useLocale } from "@/lib/i18n";
import {
  GDPR_LEGAL_BASES,
  PRIVACY_SECTIONS,
  PRIVACY_STORAGE_INVENTORY,
  SUBPROCESSORS,
} from "@/lib/legal-content";
import { getPrivacyContactEmail, SITE_OPERATOR } from "@/lib/site";

export function PrivacyClient() {
  const { isZh } = useLocale();
  const { user } = useAuth();
  const { analyticsEnabled, signals, openPreferences } = useConsent();
  const privacyEmail = getPrivacyContactEmail();

  const toc = [
    { id: "gdpr-controls", label: { en: "Privacy controls", zh: "隐私快捷控制" } },
    { id: "overview", label: { en: "Scope", zh: "适用范围" } },
    { id: "data-collected", label: { en: "Data collected", zh: "收集的数据" } },
    { id: "legal-bases", label: { en: "GDPR legal bases", zh: "GDPR 法律依据" } },
    { id: "cookies-storage", label: { en: "Cookies & storage", zh: "Cookie 与存储" } },
    { id: "subprocessors", label: { en: "Subprocessors", zh: "子处理者" } },
    { id: "retention", label: { en: "Retention", zh: "数据保留" } },
    { id: "your-rights", label: { en: "Your rights", zh: "你的权利" } },
    { id: "contact", label: { en: "Contact", zh: "联系我们" } },
  ];

  return (
    <LegalPageShell
      activePage="privacy"
      eyebrow={{ en: "Privacy & GDPR", zh: "隐私与 GDPR 合规" }}
      title={{ en: "Privacy Policy", zh: "隐私政策" }}
      subtitle={{
        en: "How Popflock handles room data, optional accounts, browser storage, AI Recaps, and your GDPR / CCPA rights — in plain language.",
        zh: "透明说明 Popflock 如何处理房间内容、可选账号、浏览器本地存储、AI 摘要，以及你的 GDPR / CCPA 隐私权利。",
      }}
      toc={toc}
    >
      {/* Interactive GDPR & Privacy Controls Card */}
      <section
        id="gdpr-controls"
        aria-labelledby="gdpr-controls-heading"
        className="rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-card)] p-5 sm:p-6"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[var(--ink-primary)]" />
              <h2
                id="gdpr-controls-heading"
                className="text-sm font-semibold tracking-tight text-[var(--ink-primary)] sm:text-base"
              >
                {isZh ? "自助隐私与 GDPR 控制中心" : "Your GDPR & Privacy Controls"}
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[var(--ink-secondary)]">
              {isZh
                ? "无需发邮件等待——你可以直接在这里调整统计同意状态、导出个人数据、清除本地浏览器存储，或永久删除账号。"
                : "Exercise your rights directly without waiting on email — manage analytics consent, export your data, wipe local browser storage, or permanently delete your account."}
            </p>
          </div>

          <span className="rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-secondary)]">
            {isZh ? "统计状态：" : "Analytics: "}
            <strong className="font-semibold text-[var(--ink-primary)]">
              {analyticsEnabled ? (isZh ? "已开启" : "On") : isZh ? "已关闭" : "Off"}
            </strong>
            {signals.gpc ? " · GPC" : signals.dnt ? " · DNT" : ""}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openPreferences("overview")}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--accent-ink)] px-4 text-xs font-medium text-[var(--accent-contrast)] transition hover:opacity-90"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{isZh ? "打开隐私与 Cookie 设置" : "Open Privacy Settings"}</span>
          </button>

          <button
            type="button"
            onClick={() => openPreferences("overview")}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3.5 text-xs font-medium text-[var(--ink-primary)] transition hover:bg-[var(--bg-subtle)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              {user
                ? isZh
                  ? "导出账号或本地数据"
                  : "Export account / local data"
                : isZh
                  ? "导出或清除本地数据"
                  : "Export / clear local data"}
            </span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={() => openPreferences("delete")}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/5 px-3.5 text-xs font-medium text-rose-600 transition hover:bg-rose-500/10 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{isZh ? "删除我的账号" : "Delete my account"}</span>
            </button>
          ) : null}
        </div>
      </section>

      {/* Narrative Sections 1 & 2 */}
      <div className="mt-10 space-y-10">
        {PRIVACY_SECTIONS.slice(0, 2).map((section) => (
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

        {/* GDPR Legal Bases Table */}
        <section id="legal-bases" className="scroll-mt-24 space-y-3">
          <h2 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)] sm:text-xl">
            {isZh ? "GDPR 处理目的与法律依据" : "Legal bases for processing (GDPR Art. 6)"}
          </h2>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            {isZh
              ? "对于受欧盟或英国 GDPR 保护的用户，我们仅在具备以下明确法律依据时处理个人数据："
              : "For users in the EEA, UK, and Switzerland, we process personal data only under the following GDPR Article 6(1) legal bases:"}
          </p>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]">
            <table className="w-full min-w-[540px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  <th className="px-4 py-3">{isZh ? "处理活动" : "Processing activity"}</th>
                  <th className="px-4 py-3">{isZh ? "法律依据" : "Legal basis"}</th>
                  <th className="px-4 py-3">{isZh ? "说明" : "Details"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {GDPR_LEGAL_BASES.map((row, idx) => (
                  <tr key={idx} className="align-top">
                    <td className="px-4 py-3 font-medium text-[var(--ink-primary)]">
                      {isZh ? row.activity.zh : row.activity.en}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-[var(--ink-secondary)]">
                      {isZh ? row.basis.zh : row.basis.en}
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-[var(--ink-secondary)]">
                      {isZh ? row.details.zh : row.details.en}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Cookies & Browser Storage Inventory */}
        <section id="cookies-storage" className="scroll-mt-24 space-y-3">
          <h2 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)] sm:text-xl">
            {isZh ? "Cookie 与浏览器本地存储清单" : "Cookies & browser storage inventory"}
          </h2>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            {isZh
              ? "Popflock 不使用广告 Cookie。下表列出了应用可能写入你浏览器的全部 Cookie、localStorage 与 sessionStorage 键名："
              : "Popflock sets no advertising cookies. Below is the complete inventory of cookies, localStorage, sessionStorage, and optional scripts used by the app:"}
          </p>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  <th className="px-4 py-3">{isZh ? "名称 / 键" : "Name / key"}</th>
                  <th className="px-4 py-3">{isZh ? "类型" : "Category"}</th>
                  <th className="px-4 py-3">{isZh ? "用途" : "Purpose"}</th>
                  <th className="px-4 py-3">{isZh ? "保留时长" : "Duration"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {PRIVACY_STORAGE_INVENTORY.map((row) => (
                  <tr key={row.key} className="align-top">
                    <td className="px-4 py-3">
                      <code className="break-all font-mono text-[11px] text-[var(--ink-primary)]">
                        {row.key}
                      </code>
                      <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                        {isZh ? row.mechanism.zh : row.mechanism.en}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--ink-secondary)]">
                        {row.category === "necessary"
                          ? isZh
                            ? "必要"
                            : "Necessary"
                          : isZh
                            ? "可选统计"
                            : "Analytics (opt-in)"}
                      </span>
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-[var(--ink-secondary)]">
                      {isZh ? row.purpose.zh : row.purpose.en}
                    </td>
                    <td className="px-4 py-3 text-[var(--ink-muted)]">
                      {isZh ? row.retention.zh : row.retention.en}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Subprocessors Table */}
        <section id="subprocessors" className="scroll-mt-24 space-y-3">
          <h2 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)] sm:text-xl">
            {isZh ? "第三方服务商（子处理者）" : "Subprocessors & third-party services"}
          </h2>
          <p className="text-sm leading-relaxed text-[var(--ink-secondary)]">
            {isZh
              ? "我们仅与运行 Popflock 所需的精简基础设施合作，不向数据经纪商出售或出租你的数据："
              : "We rely on a minimal set of infrastructure partners to operate Popflock. We never sell or rent personal data to data brokers:"}
          </p>
          <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-card)]">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] font-semibold uppercase tracking-wide text-[var(--ink-muted)]">
                  <th className="px-4 py-3">{isZh ? "服务商" : "Provider"}</th>
                  <th className="px-4 py-3">{isZh ? "角色" : "Role"}</th>
                  <th className="px-4 py-3">{isZh ? "涉及数据" : "Data processed"}</th>
                  <th className="px-4 py-3">{isZh ? "区域与保障" : "Region / safeguards"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {SUBPROCESSORS.map((sub) => (
                  <tr key={sub.name} className="align-top">
                    <td className="px-4 py-3 font-semibold text-[var(--ink-primary)]">
                      {sub.name}
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-[var(--ink-secondary)]">
                      {isZh ? sub.role.zh : sub.role.en}
                    </td>
                    <td className="px-4 py-3 leading-relaxed text-[var(--ink-secondary)]">
                      {isZh ? sub.dataShared.zh : sub.dataShared.en}
                    </td>
                    <td className="px-4 py-3 text-[var(--ink-muted)]">
                      {isZh ? sub.location.zh : sub.location.en}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Remaining Narrative Sections (3–7) */}
        {PRIVACY_SECTIONS.slice(2).map((section) => (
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
              {isZh ? "8. 联系数据控制者" : "8. Contact & Data Protection Requests"}
            </h2>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-[var(--ink-secondary)]">
            {isZh
              ? `如对本隐私政策有任何疑问，或希望通过邮件提交 GDPR / CCPA 数据访问、更正、限制或删除请求，请联系 ${SITE_OPERATOR.name}。我们将在收到请求后 30 天内（法律规定更短期限时从其规定）回复。`
              : `If you have questions about this Privacy Policy or wish to submit a GDPR or CCPA data request by email, contact ${SITE_OPERATOR.name}. We respond to verified privacy requests within 30 days (or sooner where required by law).`}
          </p>
          <p className="mt-3 text-sm">
            <a
              href={`mailto:${privacyEmail}`}
              className="font-mono text-xs font-medium text-[var(--ink-primary)] underline decoration-[var(--border-strong)] underline-offset-4 hover:opacity-80"
            >
              {privacyEmail}
            </a>
          </p>
        </section>
      </div>
    </LegalPageShell>
  );
}
