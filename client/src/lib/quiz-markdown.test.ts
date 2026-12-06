import assert from "node:assert/strict";
import test from "node:test";
import { quizTableMarkdown } from "./quiz-markdown.js";

test("renders a rectangular transcription with a missing separator and isolates it from prose", () => {
  const text = "Population by year\n| Group | 2010 | 2021 |\n| Nam | 43 | 49 |\n| Nữ | 44 | 48 |\nWhich statement is true?";
  assert.equal(quizTableMarkdown(text), "Population by year\n\n| Group | 2010 | 2021 |\n| --- | --- | --- |\n| Nam | 43 | 49 |\n| Nữ | 44 | 48 |\n\nWhich statement is true?");
});

test("retains aligned Markdown and leaves incomplete, uneven or fenced pipe rows alone", () => {
  const table = "| Group | 2021 |\n| --- | ---: |\n| Nam | 49 |";
  assert.equal(quizTableMarkdown(table), table);
  assert.equal(quizTableMarkdown("| Group | 2010 | 2021 |"), null);
  assert.equal(quizTableMarkdown("| Group | 2010 | 2021 |\n| Nam | 49 |"), null);
  assert.equal(quizTableMarkdown(`\`\`\`text\n${table}\n\`\`\``), null);
});
