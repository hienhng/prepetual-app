import assert from "node:assert/strict";
import test from "node:test";
import { parseExamImagePageReview, joinVerifiedExamImagePages, prepareExamImageSource, type VerifiedExamImagePage } from "./exam-image-source.js";
import { importQuizDocument } from "./quiz-import.js";

const question = (number: number, labels = ["A", "B", "C", "D"], continues = false) => ({
  label: `Câu ${number}:`, type: "multiple_choice" as const,
  optionLabels: labels, expectedOptionLabels: ["A", "B", "C", "D"],
  continuesOnNextPage: continues, unreadable: false, truthStatements: false,
});
const page = (transcription: string, questions: VerifiedExamImagePage["questions"], leadingOptionLabels: string[] = []) => parseExamImagePageReview({ transcription, questions, leadingOptionLabels });

test("verified image coverage recognizes choices joined to the previous option", () => {
  const transcription = "Câu 8: Choose the third option.\nA. FirstB. Second.\nC. Third.D. Fourth.";
  const source = joinVerifiedExamImagePages([page(transcription, [question(8)])]);
  assert.equal(source.text, transcription);
  assert.equal(source.sourceChecks?.[0].reason, undefined);
  assert.throws(() => page(transcription, [question(8, ["A", "C"])]), /coverage/);
});

test("verified image coverage accepts the displayed or alphabetical order for two columns", () => {
  const transcription = "Câu 14: Stem.\nA. FirstC. Third.\nB. Second.D. Fourth.";
  for (const labels of [["A", "B", "C", "D"], ["A", "C", "B", "D"]]) {
    const source = joinVerifiedExamImagePages([page(transcription, [question(14, labels)])]);
    assert.equal(source.sourceChecks?.[0].optionCount, 4);
    assert.equal(source.sourceChecks?.[0].reason, undefined);
  }
  assert.throws(() => page(transcription, [question(14, ["A", "D", "B", "C"])]), /coverage/u);
});

test("verified image coverage retains all choices in an irregular column layout", () => {
  const transcription = "Câu 14: Stem.\nA. FirstD. FourthE. Fifth\nB. SecondC. Third";
  const labels = ["A", "B", "C", "D", "E"];
  const source = joinVerifiedExamImagePages([page(transcription, [{ ...question(14, labels), expectedOptionLabels: labels }])]);
  assert.equal(source.sourceChecks?.[0].optionCount, 5);
  assert.equal(source.sourceChecks?.[0].reason, undefined);
});

test("verified image labels let span recovery split an otherwise ambiguous trailing choice", async () => {
  const transcription = "Câu 14: Pick one.\nA. First\nB. SecondC. Third";
  const labels = ["A", "B", "C"];
  const source = joinVerifiedExamImagePages([page(transcription, [{ ...question(14, labels), expectedOptionLabels: labels }])]);
  assert.equal(source.sourceChecks?.[0].optionCount, 3);
  const quiz = await importQuizDocument(source.text, async prompt => {
    if (prompt.startsWith("Copy")) return { questions: [{
      sourceId: "source-1",
      sourceLayout: {
        stem: ["b1"],
        choices: [["b2"], [{ blockId: "b3", quote: "B. Second" }], [{ blockId: "b3", quote: "C. Third" }]],
      },
    }] };
    assert.ok(prompt.startsWith("Independently solve"));
    const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    assert.deepEqual(item.options, ["First", "Second", "Third"]);
    return { answers: [{ sourceId: item.sourceId, verified: true, correctOptionIndex: 2, solution: "Checked." }] };
  }, source.sourceChecks);
  assert.equal(quiz.questions[0].correctAnswer, "Third");
  assert.equal(quiz.questions[0].importReview, undefined);
});

test("image coverage ignores labels mentioned in directions and retains joined lowercase statements", () => {
  const text = "Câu 3. Chọn đúng hoặc sai cho mỗi ý a), b), c), d) sau đây:\na) First.b) Second.\nc) Third.d) Fourth.";
  const source = joinVerifiedExamImagePages([page(text, [{ ...question(3), type: "selection", truthStatements: true }])]);
  assert.equal(source.sourceChecks?.[0].optionCount, 4);
  assert.equal(source.sourceChecks?.[0].truthStatements, true);
  assert.equal(source.sourceChecks?.[0].reason, undefined);
});

test("joins split choices without injecting page notes and locks a cropped final MC item", async () => {
  const source = joinVerifiedExamImagePages([
    page("Phần 1: mỗi câu hỏi chỉ chọn một phương án\nCâu 10: Choose ten.\nA. First\nB. Second", [question(10, ["A", "B"], true)]),
    page("C. Third\nD. Fourth\nCâu 11: Choose eleven.\nA. One", [question(11, ["A"], true)], ["C", "D"]),
    page("B. Two\nC. Three\nD. Four\nCâu 12: Cropped final question", [question(12, [], true)], ["B", "C", "D"]),
  ]);
  assert.equal(source.sourceChecks![0].reason, undefined);
  assert.equal(source.sourceChecks![1].reason, undefined);
  assert.match(source.sourceChecks![2].reason!, /final question/);
  const solved: string[] = [];
  const quiz = await importQuizDocument(source.text, async prompt => {
    assert.ok(prompt.startsWith("Independently solve"), "verified source types should not be reclassified or repaired");
    const items = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    solved.push(...items.map((item: any) => item.sourceId));
    return { answers: items.map((item: any) => ({ sourceId: item.sourceId, verified: true, solution: "Checked.", correctOptionIndex: 0 })) };
  }, source.sourceChecks);
  assert.deepEqual(solved, ["source-1", "source-2"]);
  assert.deepEqual(quiz.questions[0].options, ["First", "Second", "Third", "Fourth"]);
  assert.deepEqual(quiz.questions[1].options, ["One", "Two", "Three", "Four"]);
  assert.equal(quiz.questions[2].type, "multiple_choice");
  assert.equal(quiz.questions[2].correctAnswer, "");
  assert.match(quiz.questions[2].importReview!.reason, /final question/);
});

test("rejects draft duplicates, changed labels, missing choices, and commentary that disagree with the visual inventory", () => {
  assert.throws(() => page("Câu 1: First\nA. One\nB. Two\nCâu 1: Invented repeat\nA. One\nB. Two", [question(1, ["A", "B"])]), /coverage/);
  assert.throws(() => page("Câu 2: Wrong label\nA. One\nB. Two", [question(1, ["A", "B"])]), /coverage/);
  assert.throws(() => page("Câu 1: Missing choice\nA. One", [question(1, ["A", "B"])]), /coverage/);
  assert.throws(() => page("Câu 1: Stem\nA. One\nB. Two\n[Note: photo is cropped]", [question(1, ["A", "B"])]), /commentary/);
  assert.throws(() => page("C. Continuation\nCâu 2: Stem\nA. One\nB. Two", [question(2, ["A", "B"])]), /continuation/);
});

test("imports a single bare numbered question with lowercase choice metadata and a printed answer key", async () => {
  const source = joinVerifiedExamImagePages([page(
    "(12) Choose a number.\na) One\nb) Two\nAnswer key\n12. A",
    [{ ...question(12, ["a", "b"]), label: "12.", expectedOptionLabels: ["a", "b"] }],
  )]);
  assert.equal(source.sourceChecks?.[0].reason, undefined);
  const quiz = await importQuizDocument(source.text, async prompt => {
    const items = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    assert.match(items[0].context, /Answer key\n12\. A/);
    return { answers: [{ sourceId: items[0].sourceId, verified: true, correctOptionIndex: 0, solution: "Checked." }] };
  }, source.sourceChecks);
  assert.equal(quiz.questions.length, 1);
  assert.deepEqual(quiz.questions[0].options, ["One", "Two"]);
});

test("recognizes a cropped final heading, even when the preceding heading is on its own line", () => {
  const source = joinVerifiedExamImagePages([page("Câu 11:\r\nCâu 12:", [question(11, [], true), question(12, [], true)])]);
  assert.deepEqual(source.sourceChecks?.map(check => check.label), ["Câu 11:", "Câu 12:"]);
  assert.match(source.sourceChecks![1].reason!, /final question/);
});

test("preserves genuine repeated questions while blocking scoring on numbering overlap", () => {
  const source = joinVerifiedExamImagePages([page("Câu 8: Same stem\nA. One\nB. Two\nCâu 8: Same stem\nA. One\nB. Two", [question(8, ["A", "B"]), question(8, ["A", "B"])])]);
  assert.equal(source.sourceChecks!.length, 2);
  assert.ok(source.sourceChecks!.every(check => check.reason));
  assert.equal(source.text.match(/Câu 8:/gu)?.length, 2);
});

test("unreadable source issues only receive a review draft and stay pending", async () => {
  const source = joinVerifiedExamImagePages([page("Câu 1: [unreadable] value\nA. One\nB. Two", [{ ...question(1, ["A", "B"]), expectedOptionLabels: ["A", "B"], unreadable: true }])]);
  const calls: string[] = [];
  const quiz = await importQuizDocument(source.text, async prompt => {
    calls.push(prompt);
    return { drafts: [{ sourceId: "source-1", question: "What is the indicated value?" }] };
  }, source.sourceChecks);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /^Draft editable questions/);
  assert.equal(quiz.questions[0].question, "What is the indicated value?");
  assert.equal(quiz.questions[0].correctAnswer, "");
  assert.deepEqual(quiz.questions[0].options, ["One", "Two"]);
  assert.match(quiz.questions[0].importReview!.reason, /unreadable/);
  assert.match(quiz.questions[0].importReview!.sourceText, /\[unreadable\]/);
  assert.ok(quiz.questions[0].importReview?.modelDraft);
});

test("retries complete image questions whose wrapped layout was not recovered by initial extraction", async () => {
  const transcription = "Câu 8: Choose one.\nA. First line\n\ncontinues here.\nB. Second choice";
  const source = joinVerifiedExamImagePages([page(transcription, [
    { ...question(8, ["A", "B"]), expectedOptionLabels: ["A", "B"] },
  ])]);
  let recoveries = 0;
  const quiz = await importQuizDocument(source.text, async prompt => {
    if (prompt.startsWith("Copy")) return { questions: [] };
    const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    if (prompt.startsWith("Reassess")) {
      recoveries++;
      return { questions: [{ sourceId: item.sourceId, singleQuestion: true, type: "multiple_choice", stemBlockIds: ["b1"], optionBlockIds: [["b2", "b4"], ["b5"]] }] };
    }
    assert.ok(prompt.startsWith("Independently solve"));
    assert.deepEqual(item.options, ["First line\ncontinues here.", "Second choice"]);
    return { answers: [{ sourceId: item.sourceId, verified: true, correctOptionIndex: 0, solution: "Checked." }] };
  }, source.sourceChecks);
  assert.equal(recoveries, 1);
  assert.equal(quiz.questions[0].correctAnswer, "First line\ncontinues here.");
  assert.equal(quiz.questions[0].importReview, undefined);
});

test("verification failures stop import rather than falling back to an unverified transcript", async () => {
  const calls: string[] = [];
  await assert.rejects(prepareExamImageSource(["page-one", "page-two"], {
    transcribe: async image => { calls.push(image); return "draft"; },
    verify: async () => { throw new Error("review unavailable"); },
  }), /review unavailable/);
  assert.deepEqual(calls, ["page-one"]);
});

test("rechecks only the mismatched page with validation feedback and the original draft", async () => {
  const transcribed: string[] = [];
  const reviewed: string[] = [];
  const source = await prepareExamImageSource(["one", "two"], {
    transcribe: async image => { transcribed.push(image); return `draft ${image}`; },
    verify: async (image, draft, sections, feedback) => {
      reviewed.push(image);
      assert.equal(draft, `draft ${image}`);
      if (image === "one") return page("Section 1\nCâu 1: First\nA. One\nB. Two", [question(1, ["A", "B"])]);
      assert.equal(sections, "Section 1");
      if (!feedback) return page("Câu 2: Second\nA. One", [question(2, ["A", "B"])]);
      assert.match(feedback, /transcript had choice labels \[A\] and the inventory had \[A, B\]/);
      return page("Câu 2: Second\nA. One\nB. Two", [question(2, ["A", "B"])]);
    },
  });
  assert.deepEqual(transcribed, ["one", "two"]);
  assert.deepEqual(reviewed, ["one", "two", "two"]);
  assert.deepEqual(source.sourceChecks?.map(check => check.label), ["Câu 1:", "Câu 2:"]);
});

test("a persistent review mismatch stops after one recheck and identifies the failed image", async () => {
  let attempts = 0;
  const transcribed: string[] = [];
  await assert.rejects(prepareExamImageSource(["one", "two"], {
    transcribe: async image => { transcribed.push(image); return "draft"; },
    verify: async () => { attempts++; return page("Câu 1: Stem\nA. One", [question(1, ["A", "B"])]); },
  }), /Could not verify exam image 1.*coverage/);
  assert.equal(attempts, 2);
  assert.deepEqual(transcribed, ["one"]);
});

test("continuation pages inherit section instructions and unnumbered source keeps its line parser", async () => {
  const seen: string[] = [];
  const source = await prepareExamImageSource(["one", "two"], {
    transcribe: async image => image,
    verify: async (_image, initial, sections) => {
      seen.push(sections);
      return page(initial === "one" ? "Phần 1: mỗi câu hỏi chỉ chọn một phương án\nChoose a number.\nA. One\nB. Two" : "Choose another number.\nA. Three\nB. Four", []);
    },
  });
  assert.match(seen[1], /chỉ chọn một phương án/);
  assert.equal(source.sourceChecks, undefined);
  assert.match(source.text, /Choose another number/);
});

test("a mismatched image inventory aborts before model calls", async () => {
  await assert.rejects(importQuizDocument("Câu 1: Stem\nA. One\nB. Two", async () => assert.fail("must not make a model call"), [{ label: "Câu 2:", type: "multiple_choice" }]), /inventory differs/);
});
