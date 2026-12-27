import { vietnameseUpdates } from "./changelog.vi";

const months = "January February March April May June July August September October November December".split(" ");

export function parseChangelog(markdown: string) {
  return markdown.split(/^##\s+/m).slice(1).map(section => {
    const [heading, ...bullets] = section.trim().split(/^-\s+/m);
    const [month, year] = heading.trim().split(/\s+/);
    const number = months.indexOf(month) + 1;
    const id = `${year}-${String(number).padStart(2, "0")}`;
    const entries = bullets.map(bullet => {
      const prefix = /^\*\*(\d{4}-\d{2}-\d{2})\*\*\s+—\s+/.exec(bullet);
      // Keep the highlighted feature names. Commit links belong in the repository copy.
      const text = bullet.slice(prefix?.[0].length ?? 0).trim()
        .replace(/\[([^\]]+)\]\(https:\/\/github\.com\/[^)]+\/commit\/\w+\)/g, "**$1**");
      return { date: prefix?.[1], text };
    });
    return { id, year, date: new Date(Number(year), number - 1, 1), entries };
  });
}

function normalize(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}|\*/gu, "").replaceAll("đ", "d");
}

export function filterUpdates(
  updates: ReturnType<typeof parseChangelog>, language: "en" | "vi", year: string, query: string,
) {
  const search = normalize(query.trim());
  const formatter = new Intl.DateTimeFormat(language, { month: "long", year: "numeric" });
  const dayFormatter = new Intl.DateTimeFormat(language, {
    month: language === "vi" ? "2-digit" : "short", day: "numeric", timeZone: "UTC",
  });
  return updates.flatMap(month => {
    if (year && month.year !== year) return [];
    const label = formatter.format(month.date);
    const translated = language === "vi" ? vietnameseUpdates[month.id] : undefined;
    const monthMatches = !search || normalize(label).includes(search);
    const byDate = new Map<string | undefined, string[]>();
    month.entries.forEach(({ date, text }, index) => {
      const entry = translated?.length === month.entries.length ? translated[index] : text;
      const entries = byDate.get(date);
      if (entries) entries.push(entry);
      else byDate.set(date, [entry]);
    });
    const days = Array.from(byDate, ([date, entries]) => {
      const dateLabel = date ? dayFormatter.format(new Date(date)) : "";
      const dayMatches = monthMatches || normalize(dateLabel).includes(search) || date?.includes(search);
      return {
        date, dateLabel,
        entries: dayMatches ? entries : entries.filter(text => normalize(text).includes(search)),
      };
    }).filter(day => day.entries.length);
    return days.length ? [{ id: month.id, label, days }] : [];
  });
}
