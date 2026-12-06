import assert from "node:assert/strict";
import test from "node:test";
import { importQuizDocument } from "./quiz-import.js";
import { validatedQuestionSchema } from "../shared/schema.js";
import { confirmImportedQuestion, getPendingImportQuestions } from "../shared/import-review.js";

const assigned = (prompt: string) => JSON.parse(prompt.split("\nITEMS:\n")[1])[0];
const layout = (sourceId: string, extra = {}) => ({
  sourceId, singleQuestion: true, type: "multiple_choice", stemBlockIds: ["b1"],
  optionBlockIds: [["b2"], ["b3"]], ignoredBlocks: [], ...extra,
});
const answer = (sourceId: string, extra = {}) => ({
  sourceId, verified: true, solution: "Calculated and checked against the original source.", correctOptionIndex: 0, ...extra,
});
const classify = (prompt: string, type = "multiple_choice") => ({
  classifications: JSON.parse(prompt.split("\nSOURCE ITEMS:\n")[1]).map((item: any) => ({ sourceId: item.sourceId, type })),
});

test("only flagged questions get one fresh layout-and-answer pass with the previous failure reason", async () => {
  const recovered: string[] = [];
  const result = await importQuizDocument("Câu 1. Evaluate √(9 + 16).\nA. 5\nB. 7\nCâu 2. Evaluate 2 + 2.\nA. 4\nB. 5", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Reassess")) {
      const item = assigned(prompt);
      recovered.push(item.sourceId);
      assert.equal(item.previousReview.stage, "answer");
      assert.equal(item.previousReview.reason, "Check the formula layout.");
      assert.equal(item.source, "Evaluate √(9 + 16).\nA. 5\nB. 7");
      return { questions: [layout(item.sourceId)], answers: [answer(item.sourceId)] };
    }
    return { answers: [answer("source-1", { verified: false, reason: "Check the formula layout." }), answer("source-2")] };
  });
  assert.deepEqual(recovered, ["source-1"]);
  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[0].question, "Evaluate √(9 + 16).");
  assert.deepEqual(result.questions[0].options, ["5", "7"]);
  assert.ok(result.questions.every(q => !q.importReview && q.correctAnswer === q.options![0]));
});

test("recovery determines previously unknown types and solves written answers", async () => {
  let recoveries = 0;
  const result = await importQuizDocument("Câu 1. Calculate 6 × 7.", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt, "unknown");
    assert.ok(prompt.startsWith("Reassess"));
    const item = assigned(prompt);
    recoveries++;
    assert.equal(item.previousReview.stage, "classification");
    return { questions: [layout(item.sourceId, { type: "short_answer", optionBlockIds: [] })], answers: [answer(item.sourceId, { correctAnswer: "42" })] };
  });
  assert.equal(recoveries, 1);
  assert.equal(result.questions[0].type, "short_answer");
  assert.equal(result.questions[0].correctAnswer, "42");
  assert.equal(result.questions[0].options, undefined);
  assert.equal(result.questions[0].importReview, undefined);
  assert.equal(result.importSummary.unresolvedTypeCount, 0);
  assert.equal(result.importSummary.shortAnswerCount, 1);
});

test("a failed ambiguous layout gets a fresh recovery instead of remaining raw immediately", async () => {
  let copies = 0;
  let recoveries = 0;
  const result = await importQuizDocument("Câu 1. Evaluate √(9 + 16).\n• 5\n• 7", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) { copies++; return { questions: [] }; }
    assert.ok(prompt.startsWith("Reassess"));
    const item = assigned(prompt);
    recoveries++;
    assert.equal(item.previousReview.stage, "structure");
    return { questions: [layout(item.sourceId)], answers: [answer(item.sourceId)] };
  });
  assert.equal(copies, 2);
  assert.equal(recoveries, 1);
  assert.deepEqual(result.questions[0].options, ["5", "7"]);
  assert.equal(result.questions[0].correctAnswer, "5");
  assert.equal(result.questions[0].importReview, undefined);
});

test("feeds a merged grouped-statement response back to the model and checks the four repaired choices", async () => {
  const stem = "Chọn đúng hoặc sai trong mỗi ý a), b), c), d).";
  const source = `Câu 3. ${stem}\na) First.b)Second.\nc) Third.d)Fourth.`;
  let extractionCalls = 0;
  let verified = false;
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return {
      classifications: [{ sourceId: "source-1", type: "selection", truthStatements: true, statementLabels: ["A", "B"] }],
    };
    if (prompt.startsWith("Copy")) {
      const [item] = JSON.parse(prompt.split("\nASSIGNED SOURCE ITEMS:\n")[1]);
      assert.deepEqual(item.expectedStatementLabels, ["A", "B", "C", "D"]);
      extractionCalls++;
      if (extractionCalls === 1) return {
        questions: [layout(item.id, { type: "selection" })],
      };
      assert.match(item.layoutFeedback, /returned 2 choices for 4 source statements/u);
      return {
        questions: [{
          sourceId: item.id,
          sourceLayout: {
            stem: ["b1"],
            choices: [
              [{ blockId: "b2", quote: "a) First." }],
              [{ blockId: "b2", quote: "b)Second." }],
              [{ blockId: "b3", quote: "c) Third." }],
              [{ blockId: "b3", quote: "d)Fourth." }],
            ],
          },
        }],
      };
    }
    assert.ok(prompt.startsWith("Independently solve"));
    assert.deepEqual(assigned(prompt).options, ["First.", "Second.", "Third.", "Fourth."]);
    verified = true;
    return { answers: [answer("source-1", { correctOptionIndexes: [1, 3] })] };
  });
  assert.equal(extractionCalls, 2);
  assert.ok(verified);
  assert.equal(result.questions[0].question, stem);
  assert.equal(result.questions[0].correctAnswer, JSON.stringify(["Second.", "Fourth."]));
  assert.equal(result.questions[0].importReview, undefined);
});

test("never sends merged statements to the solver when every extraction repeats the bad split", async () => {
  const source = "Câu 3. Judge these statements true or false.\na) First.b)Second.\nc) Third.d)Fourth.";
  let modelRepairs = 0;
  let solverCalls = 0;
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return {
      classifications: [{ sourceId: "source-1", type: "selection", truthStatements: true, statementLabels: ["A", "B"] }],
    };
    if (prompt.startsWith("Independently solve")) {
      solverCalls++;
      return { answers: [answer("source-1", { correctOptionIndexes: [] })] };
    }
    if (prompt.startsWith("Reassess")) modelRepairs++;
    return { questions: [layout("source-1", { type: "selection", truthStatements: true })] };
  });
  assert.equal(modelRepairs, 1);
  assert.equal(solverCalls, 0);
  assert.equal(result.questions[0].options, undefined);
  assert.equal(result.questions[0].correctAnswer, "");
  assert.match(result.questions[0].importReview?.reason ?? "", /returned 2 choices for 4 source statements/u);
});

test("recovery can restore source content incorrectly treated as supporting material", async () => {
  let recoveries = 0;
  const result = await importQuizDocument("Câu 1. Choose the correct explanation.\n• First explanation\n• Second explanation\nwith its necessary continuation.", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) return { questions: [{ ...layout("source-1"), ignoredBlocks: [{ blockIds: ["b4"], reason: "footer" }] }] };
    if (prompt.startsWith("Reassess")) {
      const item = assigned(prompt);
      recoveries++;
      assert.equal(item.previousReview.stage, "structure");
      return { questions: [layout(item.sourceId, { optionBlockIds: [["b2"], ["b3", "b4"]] })], answers: [answer(item.sourceId, { correctOptionIndex: 1 })] };
    }
    return { answers: [answer("source-1")] };
  });
  assert.equal(recoveries, 1);
  assert.deepEqual(result.questions[0].options, ["First explanation", "Second explanation\nwith its necessary continuation."]);
  assert.equal(result.questions[0].correctAnswer, result.questions[0].options![1]);
  assert.equal(result.questions[0].importReview, undefined);
});

test("a recognized page number does not require review when the model accounts for it", async () => {
  const source = "Câu 1. Which is greater?\nA. One\nB. Two\nTrang 1/2";
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) return {
      questions: [layout("source-1", { ignoredBlocks: [{ blockIds: ["b4"], reason: "footer" }] })],
    };
    assert.ok(prompt.startsWith("Independently solve"));
    return { answers: [answer("source-1", { correctOptionIndex: 1 })] };
  });
  assert.deepEqual(result.questions[0].options, ["One", "Two"]);
  assert.equal(result.questions[0].correctAnswer, "Two");
  assert.equal(result.questions[0].importReview, undefined);
});

test("checks a recovered column layout using the restored choice order", async () => {
  const source = "Câu 1. Pick the second option.\nA. FirstC. Third\nB. SecondD. Fourth\nTrang 1/2";
  let solved = false;
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) return { questions: [] };
    const item = assigned(prompt);
    if (prompt.startsWith("Reassess")) return {
      questions: [{ sourceId: item.sourceId, singleQuestion: true, type: "multiple_choice", question: "Pick the second option.", options: ["First", "Third", "Second", "Fourth"] }],
      answers: [answer(item.sourceId, { correctOptionIndex: 2 })],
    };
    solved = true;
    assert.deepEqual(item.options, ["First", "Second", "Third", "Fourth"]);
    return { answers: [answer(item.sourceId, { correctOptionIndex: 1 })] };
  });
  assert.ok(solved);
  assert.equal(result.questions[0].correctAnswer, "Second");
  assert.equal(result.questions[0].importReview, undefined);
});

test("reconstructs uneven columns, interleaved continuations and local context before solving", async () => {
  const source = "Câu 1. Which option matches the reading?\nA. A labelD. The first resultE. A different table\nB. The recorded valueC. An estimate\nwith its unit.\nMeter display: 4 V";
  const ref = (blockId: string, quote: string) => ({ blockId, quote });
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) return { questions: [] };
    const item = assigned(prompt);
    if (prompt.startsWith("Reassess")) return {
      questions: [{
        sourceId: item.sourceId, singleQuestion: true, type: "multiple_choice",
        sourceLayout: {
          stem: ["b1"], context: ["b5"],
          choices: [
            [ref("b2", "A. A label")], [ref("b2", "D. The first result")], [ref("b2", "E. A different table")],
            [ref("b3", "B. The recorded value"), "b4"], [ref("b3", "C. An estimate")],
          ],
        },
      }],
      answers: [answer(item.sourceId, { correctOptionIndex: 3 })],
    };
    assert.ok(prompt.startsWith("Independently solve"));
    assert.equal(item.question, "Meter display: 4 V\n\nWhich option matches the reading?");
    assert.deepEqual(item.options, ["A label", "The recorded value\nwith its unit.", "An estimate", "The first result", "A different table"]);
    return { answers: [answer(item.sourceId, { correctOptionIndex: 1 })] };
  });
  assert.equal(result.questions[0].correctAnswer, "The recorded value\nwith its unit.");
  assert.equal(result.questions[0].importReview, undefined);
});

test("unassigned inventory questions also receive recovery and update type counts", async () => {
  const result = await importQuizDocument("First question?\nA. One\nB. Two\nSecond question?\nA. Three\nB. Four", async prompt => {
    if (prompt.startsWith("Inventory")) return { complete: true, questions: [{ startLine: 1, endLine: 3 }] };
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Reassess")) {
      const item = assigned(prompt);
      assert.equal(item.sourceId, "line-4");
      assert.equal(item.previousReview.stage, "inventory");
      return { questions: [layout(item.sourceId)], answers: [answer(item.sourceId)] };
    }
    return { answers: [answer("line-1")] };
  });
  assert.equal(result.questions.length, 2);
  assert.equal(result.questions[1].question, "Second question?");
  assert.equal(result.questions[1].correctAnswer, "Three");
  assert.ok(result.questions.every(q => !q.importReview));
  assert.equal(result.importSummary.multipleChoiceCount, 2);
  assert.equal(result.importSummary.unresolvedTypeCount, 0);
});

test("invalid or unavailable recovery preserves the prior source and review reason", async t => {
  const cases = {
    "missing source option": [layout("source-1", { optionBlockIds: [["b2"]] })],
    "rewritten source": [{ sourceId: "source-1", singleQuestion: true, type: "multiple_choice", question: "Invented question", options: ["One", "Two"] }],
    "duplicate result": [layout("source-1"), layout("source-1")],
    "wrong source identity": [layout("unknown")],
    "uncertain boundaries": [layout("source-1", { singleQuestion: false })],
    "provider failure": undefined,
  };
  for (const [name, questions] of Object.entries(cases)) await t.test(name, async () => {
    let recoveries = 0;
    const result = await importQuizDocument("Câu 1. Which is correct?\nA. One\nB. Two", async prompt => {
      if (prompt.startsWith("Classify")) return classify(prompt);
      if (prompt.startsWith("Reassess")) {
        recoveries++;
        if (!questions) throw new Error("Service unavailable");
        return { questions, answers: [answer("source-1")] };
      }
      return { answers: [answer("source-1", { verified: false, reason: "The original answer needs checking." })] };
    });
    assert.equal(recoveries, 1);
    assert.equal(result.questions[0].question, "Which is correct?");
    assert.deepEqual(result.questions[0].options, ["One", "Two"]);
    assert.equal(result.questions[0].correctAnswer, "");
    assert.equal(result.questions[0].importReview?.reason, "The original answer needs checking.");
    assert.match(result.questions[0].importReview!.sourceText, /B\. Two/);
  });
});

test("recovered grouped truth layouts retain answer-key conflict checks", async () => {
  let solved = false;
  const result = await importQuizDocument("Câu 1. Judge each statement.\na) 2 > 1\nb) 1 > 2\nĐáp án: A đúng, B sai", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Reassess")) return { questions: [layout("source-1", { type: "selection", truthStatements: true })] };
    if (!solved) {
      solved = true;
      return { answers: [answer("source-1", { verified: false })] };
    }
    return { answers: [answer("source-1", { correctOptionIndexes: [1] })] };
  });
  assert.equal(result.questions[0].selectionMode, "truth_statements");
  assert.equal(result.questions[0].correctAnswer, "");
  assert.match(result.questions[0].importReview!.reason, /conflicts/);
});

test("a recovered layout keeps its source when the draft cannot propose a plausible answer", async () => {
  let recoveries = 0;
  let drafts = 0;
  const result = await importQuizDocument("Câu 1. Which is correct?\n• One\n• Two", async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Copy")) throw new Error("Service unavailable");
    if (prompt.startsWith("Draft editable questions")) {
      drafts++;
      return { drafts: [{ sourceId: "source-1", uncertainty: "The source diagram is unavailable." }] };
    }
    recoveries++;
    return { questions: [layout("source-1")], answers: [answer("source-1", { verified: false, reason: "The required diagram is still unreadable." })] };
  });
  assert.equal(recoveries, 1);
  assert.equal(drafts, 1);
  assert.deepEqual(result.questions[0].options, ["One", "Two"]);
  assert.equal(result.questions[0].correctAnswer, "");
  assert.equal(result.questions[0].importReview?.stage, "answer");
  assert.equal(result.questions[0].importReview?.reason, "The required diagram is still unreadable.");
  assert.equal(validatedQuestionSchema.safeParse(result.questions[0]).success, true);
});

test("a model draft prefills a grouped answer against the already recovered layout", async () => {
  const source = "Câu 1. Judge each statement.\na) First statement.\nb) Second statement.";
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return {
      classifications: [{ sourceId: "source-1", type: "selection", truthStatements: true }],
    };
    if (prompt.startsWith("Reassess")) return { questions: [layout("source-1", { type: "selection", truthStatements: true })] };
    if (prompt.startsWith("Draft editable questions")) {
      const [item] = JSON.parse(prompt.split("\nREVIEW ITEMS:\n")[1]);
      assert.equal(item.keepLayout, true);
      assert.deepEqual(item.current.options, ["First statement.", "Second statement."]);
      return { drafts: [{
        sourceId: item.sourceId, type: "selection", question: "Do not replace the checked stem.",
        correctOptionIndexes: [1], explanation: "The second statement is the likely true one.",
        uncertainty: "Check the source explanation.",
      }] };
    }
    return { answers: [answer("source-1", { verified: false, reason: "The answer key is unclear." })] };
  });
  const [question] = result.questions;
  assert.equal(question.question, "Judge each statement.");
  assert.deepEqual(question.options, ["First statement.", "Second statement."]);
  assert.equal(question.correctAnswer, '["Second statement."]');
  assert.equal(question.explanation, "The second statement is the likely true one.");
  assert.equal(question.importReview?.reason, "The answer key is unclear.");
  assert.equal(question.importReview?.modelDraft?.uncertainty, "Check the source explanation.");
  const persisted = validatedQuestionSchema.parse(question);
  assert.equal(getPendingImportQuestions([persisted]).length, 1);
  assert.equal(confirmImportedQuestion(persisted).importReview, undefined);
});

test("a draft can rebuild an unresolved stem and choices before manual confirmation", async () => {
  const source = "Câu 1. Whch prcess absorbs heat?\n• melting • freezing";
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return classify(prompt);
    if (prompt.startsWith("Draft editable questions")) return {
      drafts: [{
        sourceId: "source-1", type: "multiple_choice", question: "Which process absorbs heat?",
        options: ["Melting", "Freezing"], correctOptionIndex: 0, explanation: "Melting absorbs heat.",
      }],
    };
    return {};
  });
  const [question] = result.questions;
  assert.equal(question.question, "Which process absorbs heat?");
  assert.deepEqual(question.options, ["Melting", "Freezing"]);
  assert.equal(question.correctAnswer, "Melting");
  assert.equal(question.importReview?.sourceText, "Whch prcess absorbs heat?\n• melting • freezing");
  assert.equal(question.importReview?.stage, "structure");
  assert.ok(question.importReview?.modelDraft);
  assert.equal(getPendingImportQuestions(result.questions).length, 1);
});

test("an explicit all-false guess is stored as a review answer", async () => {
  const text = "Câu 1. Judge the statements.\na) 1 > 2\nb) 0 > 3";
  const result = await importQuizDocument(text, async prompt => {
    assert.ok(prompt.startsWith("Draft editable questions"));
    return { drafts: [{ sourceId: "source-1", correctOptionIndexes: [], explanation: "Both comparisons are false." }] };
  }, [{ label: "Câu 1.", type: "selection", truthStatements: true, reason: "The source needs verification." }]);
  assert.equal(result.questions[0].correctAnswer, "[]");
  assert.ok(result.questions[0].importReview?.modelDraft);
  assert.equal(getPendingImportQuestions(result.questions).length, 1);
});
