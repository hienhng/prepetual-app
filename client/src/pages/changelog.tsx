import { useEffect, useState } from "react";
import { ArrowLeft, ArrowUp, ChevronDown, Search, SearchX, X } from "lucide-react";
import Markdown from "react-markdown";
import { Link } from "wouter";
import AskPipIcon from "@/components/ui/ask-pip-icon";
import { useAuth } from "@/hooks/useAuth";
import { filterUpdates, parseChangelog } from "@/lib/changelog";
import { useLanguage } from "@/lib/language-context";
import changelog from "../../../CHANGELOG.md?raw";

const updates = parseChangelog(changelog);
const years = Array.from(new Set(updates.map(month => month.year)));
const copy = {
  en: {
    subtitle: "New features, improvements, and fixes across Prepetual.",
    search: "Search updates", years: "All years", latest: "Latest", clear: "Clear search",
    empty: "No updates found", reset: "Clear filters", top: "Back to top",
  },
  vi: {
    subtitle: "Các tính năng mới, cải tiến và bản sửa lỗi của Prepetual.",
    search: "Tìm cập nhật", years: "Tất cả các năm", latest: "Mới nhất", clear: "Xóa từ khóa",
    empty: "Không tìm thấy cập nhật", reset: "Xóa bộ lọc", top: "Về đầu trang",
  },
};

function UpdateIllustration() {
  return (
    <div aria-hidden="true" className="relative w-24 shrink-0 sm:w-48">
      <svg viewBox="0 0 200 132" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <g transform="rotate(11 123 70)">
          <rect x="91" y="22" width="77" height="99" rx="10" className="fill-foreground" />
          <rect x="85" y="17" width="77" height="99" rx="10" className="fill-background" />
          <path d="M100 36h34" strokeWidth="5" />
          <path d="M101 54h46m-46 16h38m-38 16h43m-43 15h25" className="opacity-40" />
          <path d="M110 15q0-8 9-8h15q8 0 8 8v9h-32z" className="fill-primary" />
        </g>
        <path d="M36 34l-9-11m23 7-1-17M24 46 9 41m169 40 10-6m-9 17 14 3" />
        <path d="M70 4q0 12 12 13-12 1-12 13-1-12-12-13Q69 16 70 4Z" className="fill-primary" strokeWidth="2" />
      </svg>
      <AskPipIcon variant="wink" className="absolute bottom-0 left-[8%] w-[48%] -rotate-12" />
    </div>
  );
}

export default function Changelog() {
  const { language, t } = useLanguage();
  const { isAuthenticated } = useAuth();
  const [query, setQuery] = useState("");
  const [year, setYear] = useState("");
  const ui = copy[language];
  const title = t("footer.changelog");
  const results = filterUpdates(updates, language, year, query);

  useEffect(() => { window.scrollTo(0, 0); }, []);
  useEffect(() => {
    const previous = document.title;
    document.title = `${title} · Prepetual`;
    return () => { document.title = previous; };
  }, [title]);

  return (
    <div className={`mx-auto max-w-5xl px-5 pb-16 sm:px-10 ${isAuthenticated ? "pt-8" : "pt-24 sm:pt-28"}`}>
      <Link href={isAuthenticated ? "/dashboard" : "/"} className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground">
        <ArrowLeft size={16} aria-hidden />{t(isAuthenticated ? "routeTitles.dashboard" : "routeTitles.home")}
      </Link>
      <div className="mt-7 flex items-center justify-between gap-3 sm:mt-9">
        <div>
          <h1 className="text-balance text-4xl font-bold tracking-tight sm:text-6xl">{title}</h1>
          <p className="mt-3 text-base text-muted-foreground sm:text-lg">{ui.subtitle}</p>
        </div>
        <UpdateIllustration />
      </div>
      <div role="search" className="my-8 flex gap-3 max-[390px]:flex-col sm:mb-12">
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search size={18} aria-hidden className="pointer-events-none absolute left-4 text-muted-foreground" />
          <input
            className="h-12 w-full rounded-xl border bg-background pl-11 pr-10 text-base placeholder:text-muted-foreground focus-visible:outline-primary"
            aria-label={ui.search} placeholder={ui.search} value={query} onChange={e => setQuery(e.target.value)}
          />
          {query && (
            <button type="button" aria-label={ui.clear} onClick={() => setQuery("")} className="absolute right-1 rounded-lg p-2 text-muted-foreground hover:text-foreground">
              <X size={17} />
            </button>
          )}
        </div>
        <div className="relative flex items-center">
          <select
            aria-label={ui.years} value={year} onChange={e => setYear(e.target.value)}
            className="h-12 w-full cursor-pointer appearance-none rounded-xl border bg-background pl-4 pr-10 font-medium focus-visible:outline-primary"
          >
            <option value="">{ui.years}</option>
            {years.map(y => <option key={y}>{y}</option>)}
          </select>
          <ChevronDown size={16} className="pointer-events-none absolute right-3" aria-hidden />
        </div>
      </div>
      {!results.length && (
        <div role="status" className="py-16 text-center">
          <SearchX className="mx-auto mb-3 text-muted-foreground" />
          <p className="text-lg font-semibold">{ui.empty}</p>
          <button className="mt-3 underline underline-offset-4" onClick={() => { setQuery(""); setYear(""); }}>{ui.reset}</button>
        </div>
      )}
      {results.map(({ id, label, days }) => (
        <section key={id} aria-labelledby={id} className="relative ml-2 border-l pb-12 pl-5 last-of-type:border-transparent sm:pl-9">
          <div className="mb-5 flex flex-wrap items-center gap-3">
            <span aria-hidden className={`absolute left-0 top-2 size-3.5 -translate-x-1/2 rounded-full ring-4 ring-background ${id === updates[0].id ? "bg-primary" : "border-2 border-muted-foreground/50 bg-background"}`} />
            <h2 id={id} className="text-xl font-bold tracking-tight first-letter:uppercase sm:text-2xl">
              <time dateTime={id}>{label}</time>
            </h2>
            {id === updates[0].id && (
              <span className="rounded-full bg-primary px-3 py-1 text-xs font-bold text-primary-foreground">{ui.latest}</span>
            )}
          </div>
          <div className="space-y-7">
            {days.map(({ date, dateLabel, entries }) => (
              <div key={date} className="grid gap-2 sm:grid-cols-[5rem_1fr] sm:gap-5">
                <h3 id={date} className="text-sm font-semibold leading-7 tabular-nums text-muted-foreground">
                  <time dateTime={date}>{dateLabel}</time>
                </h3>
                <ul aria-labelledby={date} className="min-w-0 list-disc space-y-3 pl-5 text-base leading-7 text-foreground/80 marker:text-muted-foreground/60 [&_strong]:font-semibold [&_strong]:text-foreground">
                  {entries.map(text => (
                    <li key={text} className="pl-1"><Markdown skipHtml>{text}</Markdown></li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
      {results.length > 1 && (
        <button className="mx-auto flex items-center gap-2 rounded-full border px-5 py-2.5 font-medium hover:bg-card" onClick={() => window.scrollTo(0, 0)}>
          <ArrowUp size={16} aria-hidden />{ui.top}
        </button>
      )}
    </div>
  );
}
