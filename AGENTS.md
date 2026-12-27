# Prepetual

## Changelog

Update `CHANGELOG.md` in the same change as any notable feature, behavior change, fix, removal, or change to setup or deployment. Skip routine refactors, tests, formatting, and documentation edits that do not affect usage.

- Put the newest entry first under the current month and year. Add a month heading if needed. Start each bullet with its development date, for example `- **2026-12-27** — Added search.` Split changes from different days into separate bullets.
- Describe the effect on learners or maintainers in plain language. Combine related changes and revise an existing bullet when it already covers the work.
- Record only completed work within the task. Omit unrelated worktree changes, speculative release dates, and unverified version numbers. Commit links are optional.
- The public `/changelog` page reads the month headings and bullets from `CHANGELOG.md`. Keep headings in the form `## December 2026` and update the matching entries in `client/src/lib/changelog.vi.ts` in the same order. Run `npx tsx --test client/src/lib/changelog.test.ts` to check coverage.
