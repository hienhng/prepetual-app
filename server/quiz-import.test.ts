import assert from "node:assert/strict";
import test from "node:test";
import { importQuizDocument, inventoryNumberedQuestions, inventoryUnnumberedQuestions, QuizImportError, parseImportedSourceItem, type ImportModelRequest } from "./quiz-import.js";
import { confirmImportedQuestion, describeQuizImport, getPendingImportQuestions } from "../shared/import-review.js";
import { questionSchema } from "../shared/schema.js";
import { parseSelectionAnswer } from "../shared/selection-answer.js";

const stem = (i: number) => `Which statement is correct for item ${i}? ${"Consider the information given in this original exam. ".repeat(5)}`.trim();
const exam = (count: number) => Array.from({ length: count }, (_, i) => `${i + 1}. ${stem(i + 1)}\nA. First answer\nB. Second answer\nC. All of the above\nD. None of the above`).join("\n\n");
type AuditItem = { sourceId: string; type: string; question: string; options: string[]; context: string };
const classificationResponse = (prompt: string, typeForId = (_id: string) => "multiple_choice") => ({
  classifications: JSON.parse(prompt.split("\nSOURCE ITEMS:\n")[1]).map((item: any) => ({ sourceId: item.sourceId, type: typeForId(item.sourceId) })),
});
function fakeModel(transform?: (items: AuditItem[], answers: any[]) => any[]): ImportModelRequest {
  return async (prompt) => {
    if (prompt.startsWith("Classify")) return classificationResponse(prompt);
    if (prompt.startsWith("Copy")) {
      const items = JSON.parse(prompt.split("ASSIGNED SOURCE ITEMS:\n")[1]);
      return { questions: items.map((item: any) => {
        const headings = item.blocks.filter((block: any) => /^(?:SECTION|PHẦN)/u.test(block.text));
        const options = item.type === "short_answer" ? [] : item.blocks.filter((block: any) => /^[A-Da-d][).]/u.test(block.text));
        return { sourceId: item.id, stemBlockIds: item.blocks.filter((block: any) => block.text.trim() && !headings.includes(block) && !options.includes(block)).map((block: any) => block.id), optionBlockIds: options.map((block: any) => [block.id]), ignoredBlocks: headings.map((block: any) => ({ blockIds: [block.id], reason: "heading" })) };
      }) };
    }
    assert.ok(prompt.includes("\nITEMS:\n"), "Standard source choices should not need LLM extraction");
    const items: AuditItem[] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    const answers = items.map((item) => ({ sourceId: item.sourceId, correctOptionIndex: 1, correctOptionIndexes: [0, 2], correctAnswer: item.type === "true_false" ? "False" : item.type === "short_answer" ? "42" : "", verified: true, solution: "Independent solution.", explanation: "Independent explanation." }));
    const questions = prompt.startsWith("Reassess") ? items.map((item: any) => {
      const options = item.type === "short_answer" ? [] : item.blocks.filter((block: any) => /^[A-Da-d][).]/u.test(block.text));
      const headings = item.blocks.filter((block: any) => /^(?:SECTION|PHẦN)/u.test(block.text));
      return { sourceId: item.sourceId, singleQuestion: true, type: item.type || "multiple_choice", truthStatements: item.selectionMode === "truth_statements", stemBlockIds: item.blocks.filter((block: any) => block.text.trim() && !options.includes(block) && !headings.includes(block)).map((block: any) => block.id), optionBlockIds: options.map((block: any) => [block.id]), ignoredBlocks: headings.map((block: any) => ({ blockIds: [block.id], reason: "heading" })) };
    }) : undefined;
    return { title: "Original exam", category: "categories.general", questions, answers: transform ? transform(items, answers) : answers };
  };
}

test("imports all 40 questions beyond the old 8000-character cutoff in 10 batches, in source order", async () => {
  const source = exam(40);
  assert.ok(source.length > 8000);
  let calls = 0;
  const result = await importQuizDocument(source, fakeModel((_items, answers) => { calls++; return answers; }));
  assert.equal(calls, 10);
  assert.equal(result.questions.length, 40);
  assert.deepEqual(result.questions.map((q) => q.question), Array.from({ length: 40 }, (_, i) => stem(i + 1)));
  assert.equal(new Set(result.questions.map((q) => q.id)).size, 40);
  assert.equal(getPendingImportQuestions(result.questions).length, 0);
  for (const question of result.questions) {
    assert.deepEqual(question.options, ["First answer", "Second answer", "All of the above", "None of the above"]);
    assert.equal(question.correctAnswer, "Second answer");
  }
});

test("recovers omitted audit answers individually without replacing or duplicating questions", async () => {
  const recovered: string[] = [];
  const result = await importQuizDocument(exam(40), fakeModel((items, answers) => {
    if (items.length === 1) recovered.push(items[0].sourceId);
    return items.length > 1 ? answers.filter((a) => a.sourceId !== "source-17" && a.sourceId !== "source-23") : answers;
  }));
  assert.equal(result.questions.length, 40);
  assert.deepEqual(recovered.sort(), ["source-17", "source-23"]);
  assert.equal(getPendingImportQuestions(result.questions).length, 0);
});

test("the reported 30-of-40 failure now retains all 40 with 10 reviewable original questions", async () => {
  const missing = new Set([5, 7, 8, 18, 20, 22, 25, 27, 34, 35].map((n) => `source-${n}`));
  const result = await importQuizDocument(exam(40), fakeModel((_items, answers) => answers.map((answer) => missing.has(answer.sourceId) ? { ...answer, verified: false, reason: "The diagram is unclear." } : answer)));
  assert.equal(result.questions.length, 40);
  assert.equal(getPendingImportQuestions(result.questions).length, 10);
  for (let i = 0; i < 40; i++) {
    const question = result.questions[i];
    assert.equal(question.question, stem(i + 1));
    if (missing.has(`source-${i + 1}`)) {
      assert.equal(question.correctAnswer, "");
      assert.match(question.importReview!.sourceText, /A\. First answer/);
      assert.equal(question.importReview!.reason, "The diagram is unclear.");
      assert.throws(() => confirmImportedQuestion(question), /correct answer/);
    } else assert.equal(question.correctAnswer, "Second answer");
  }
});

test("Unicode math, spacing, and formula typography are copied without model transcription", async () => {
  const source = "Câu 1. Giá trị của biểu thức √(a² + b²) là gì?\nA. 10⁻³\nB. α² ≥ 1\nC. x ∈ ℝ\nD. Không có đáp án\nCâu 2. Công thức nào đúng?\nA. E = mc²\nB. F = m·a\nC. p = m v\nD. V = I R";
  const result = await importQuizDocument(source, fakeModel((_items, answers) => answers.map((answer) => ({ ...answer, question: "An unwanted rewrite", correctAnswer: "$alpha^2$" }))));
  assert.equal(result.questions[0].question, "Giá trị của biểu thức √(a² + b²) là gì?");
  assert.deepEqual(result.questions[0].options, ["10⁻³", "α² ≥ 1", "x ∈ ℝ", "Không có đáp án"]);
  assert.equal(result.questions[0].correctAnswer, "α² ≥ 1");
  assert.equal(result.questions[1].correctAnswer, "F = m·a");
});

test("keeps every raw source item when extraction is unavailable", async () => {
  const source = "Câu 1. Read this passage.\n• First choice\n• Second choice\nCâu 2. Read this second passage.\n• Third choice\n• Fourth choice";
  const originals = inventoryNumberedQuestions(source)!;
  const result = await importQuizDocument(source, async (prompt) => {
    if (prompt.startsWith("Classify")) return classificationResponse(prompt);
    throw new Error("Provider unavailable");
  });
  assert.equal(result.questions.length, 2);
  assert.equal(getPendingImportQuestions(result.questions).length, 2);
  assert.deepEqual(result.questions.map((q) => q.question), originals.map((q) => q.text));
  assert.ok(result.questions.every((q) => q.importReview?.sourceText === q.question && q.correctAnswer === ""));
  assert.ok(result.questions.every((q) => q.type === "multiple_choice"));
});

test("answer service failure retains parsed choices without guessing an answer", async () => {
  const result = await importQuizDocument(exam(2), async (prompt) => {
    if (prompt.startsWith("Classify")) return classificationResponse(prompt);
    throw new Error("Provider unavailable");
  });
  assert.equal(getPendingImportQuestions(result.questions).length, 2);
  assert.ok(result.questions.every((q) => q.options?.length === 4 && q.correctAnswer === ""));
});

test("keeps repeated source questions and Vietnamese numbering with section resets", async () => {
  const source = exam(3).replace(/^1\./m, "Câu 1.").replace(/^2\./m, "Câu 2.").replace(/^3\./m, "Câu 1.").replace(stem(2), stem(1)).replace(stem(3), stem(1));
  const result = await importQuizDocument(source, fakeModel());
  assert.equal(result.questions.length, 3);
  assert.equal(new Set(result.questions.map((q) => q.question)).size, 1);
});

test("uses answer keys as context and continues with questions after the key", async () => {
  const result = await importQuizDocument(`${exam(2)}\nAnswer key\n1. B\n2. B\n\n${exam(2)}`, fakeModel((items, answers) => {
    assert.ok(items.every((item) => item.context.includes("Answer key")));
    return answers;
  }));
  assert.equal(result.questions.length, 4);
});

test("falls back to line inventory for unnumbered questions", async () => {
  const delegate = fakeModel();
  const result = await importQuizDocument(exam(2).replace(/^\d+\. /gm, ""), async (prompt) => prompt.startsWith("Inventory")
    ? { complete: true, questions: [{ startLine: 1, endLine: 5 }, { startLine: 7, endLine: 11 }] }
    : delegate(prompt));
  assert.equal(result.questions.length, 2);
});

test("does not confuse nested numbered choices with question numbers", () => {
  assert.equal(inventoryNumberedQuestions("1. Stem\n1. First\n2. Second\n2. Next stem\n1. First\n2. Second"), null);
});

test("counts mixed heading styles and headings on their own line", () => {
  const items = inventoryNumberedQuestions("Question 1. First?\nA. Yes\nB. No\n2.\nSecond?\nA. Yes\nB. No\nCâu 3:\nThird?\nA. Yes\nB. No");
  assert.equal(items?.length, 3);
  assert.match(items![1].text, /^Second/);
});

test("ambiguous option labels are not split into fabricated choices", () => {
  assert.equal(parseImportedSourceItem({ id: "a", label: "1.", context: "", text: "Point A. lies here.\nA. One\nB. Two" }), null);
  const item = { id: "a", label: "1.", context: "", text: "Where should you look?\nA. In the text\nB. See fig.C. for details." };
  assert.deepEqual(parseImportedSourceItem(item)?.options, ["In the text", "See fig.C. for details."]);
  assert.deepEqual(parseImportedSourceItem({ ...item, text: "Where should you look?\nA. In the text\nB. See groupC. for details." })?.options, ["In the text", "See groupC. for details."]);
  assert.deepEqual(parseImportedSourceItem({ ...item, text: "Which is correct?\nA. First.B. Second.\nC. Third." })?.options, ["First.", "Second.", "Third."]);
});

test("recovers four run-together exam choices before the model solves the question", async () => {
  const source = "Câu 8: Nước ta có nhiều dân tộc đã tạo nên\nA. nguồn lao động đông.B. mức sinh giảm nhanh.\nC. nền văn hoá đa dạng.D. chất lượng dân số cao.";
  const options = ["nguồn lao động đông.", "mức sinh giảm nhanh.", "nền văn hoá đa dạng.", "chất lượng dân số cao."];
  const prompts: string[] = [];
  const model = fakeModel((items, answers) => {
    assert.deepEqual(items[0].options, options);
    return [{ ...answers[0], correctOptionIndex: 2 }];
  });
  const result = await importQuizDocument(source, async prompt => {
    prompts.push(prompt.split("\n")[0]);
    return model(prompt);
  });
  assert.equal(prompts.length, 2);
  assert.match(prompts[1], /^Independently solve/u);
  assert.deepEqual(result.questions[0].options, options);
  assert.equal(result.questions[0].correctAnswer, options[2]);
  assert.equal(result.questions[0].importReview, undefined);
});

test("answer recovery cannot replace separate choices with merged source lines", async () => {
  const sourceText = "Which is correct?\nA. First.B. Second.\nC. Third.D. Fourth.";
  let recovered = false;
  const model = fakeModel((_items, answers) => answers.map(answer => ({ ...answer, verified: false, reason: "Answer unclear." })));
  const result = await importQuizDocument(`Câu 8: ${sourceText}`, async prompt => {
    if (!prompt.startsWith("Reassess")) return model(prompt);
    recovered = true;
    const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    return {
      questions: [{ sourceId: item.sourceId, type: "multiple_choice", singleQuestion: true, stemBlockIds: ["b1"], optionBlockIds: [["b2"], ["b3"]] }],
      answers: [{ sourceId: item.sourceId, verified: true, solution: "Checked.", correctOptionIndex: 1 }],
    };
  });
  assert.ok(recovered);
  assert.deepEqual(result.questions[0].options, ["First.", "Second.", "Third.", "Fourth."]);
  assert.equal(result.questions[0].correctAnswer, "");
  assert.equal(result.questions[0].importReview?.sourceText, sourceText);
});

test("recovers choices attached directly to the preceding word as in the reported Câu 1", async () => {
  const source = "Câu 1. Đặc điểm nào sau đây không đúng với dân số nước ta hiện nay?\nA. Cơ cấu giới tính khá cân cân bằngB. bao gồm nhiều dân tộc.\nC. Quy mô ngày càng đông.D. Tỉ lệ nam nhiều hơn nữa.";
  const options = ["Cơ cấu giới tính khá cân cân bằng", "bao gồm nhiều dân tộc.", "Quy mô ngày càng đông.", "Tỉ lệ nam nhiều hơn nữa."];
  const model = fakeModel((_items, answers) => [{ ...answers[0], correctOptionIndex: 3 }]);
  const result = await importQuizDocument(source, model);
  assert.equal(result.questions[0].importReview, undefined);
  assert.deepEqual(result.questions[0].options, options);
  assert.equal(result.questions[0].correctAnswer, options[3]);
});

test("imports the reported Câu 14 in printed choice-label order across two columns", async () => {
  const source = "Câu 14. Vùng có mật độ dân số thấp nhất nước ta năm 2024 là\nA. Nam Trung BộC. Đông Nam Bộ.\nB. Đồng bằng sông Cửu Long.D. Trung du và miền núi phía Bắc.";
  const options = ["Nam Trung Bộ", "Đồng bằng sông Cửu Long.", "Đông Nam Bộ.", "Trung du và miền núi phía Bắc."];
  const result = await importQuizDocument(source, fakeModel((_items, answers) => [{ ...answers[0], correctOptionIndex: 3 }]));
  assert.equal(result.questions[0].importReview, undefined);
  assert.deepEqual(result.questions[0].options, options);
  assert.equal(result.questions[0].correctAnswer, options[3]);
});

test("keeps the section heading after the reported Câu 36 as context for the next question", async () => {
  const heading = "PHẦN II. Câu trắc nghiệm đúng sai.";
  const source = [
    "Câu 36. Cơ cấu lao động theo thành phần kinh tế ở nước ta hiện nay đang chuyển dịch chủ yếu do",
    "A. quá trình công nghiệp hoá, hiện đại hoá đất nước nhanh.",
    "B. khoa học - công nghệ tiến bộ, đầu tư nước ngoài tăng lên.",
    "C. chính sách mở cửa, hội nhập quốc tế ngày càng sâu rộng.",
    "D. sự đa dạng hoá sản xuất, đô thị hoá ngày càng phát triển.",
    heading,
    "Câu 1. The Earth is flat.\nA. True\nB. False",
  ].join("\n");
  const model = fakeModel();
  const result = await importQuizDocument(source, async prompt => {
    assert.doesNotMatch(prompt, /^Copy|^Reassess/u);
    if (!prompt.startsWith("Classify")) return model(prompt);
    const items = JSON.parse(prompt.split("\nSOURCE ITEMS:\n")[1]);
    assert.equal(items[0].text.includes(heading), false);
    assert.ok(items[1].context.endsWith(heading));
    return classificationResponse(prompt);
  });
  assert.ok(result.questions.every(question => !question.importReview));
  assert.equal(result.questions[0].options?.[3], "sự đa dạng hoá sản xuất, đô thị hoá ngày càng phát triển.");
  assert.equal(result.questions[1].type, "true_false");
});

test("preserves section-like headings when they introduce multiple subparts of one question", () => {
  const stem = "Complete both tasks.\nPart I. Describe the method.\nPart II. Explain the result.";
  assert.equal(inventoryNumberedQuestions(`Question 1. ${stem}\nQuestion 2. Continue.`)?.[0].text, stem);
});

test("keeps a data table and splits joined lowercase grouped true/false statements", async () => {
  const question = [
    "Dựa vào bảng số liệu, chọn đúng hoặc sai trong mỗi ý a), b), c), d) sau đây:",
    "Dân số trung bình phân theo giới tính của nước ta giai đoạn 2010 – 2021 (Đơn vị: triệu người)",
    "",
    "| Năm Tiêu chí | 2010 | 2015 | 2021 |",
    "| Nam | 43 | 45 | 49 |",
    "| Nữ | 44 | 46 | 48 |",
  ].join("\n");
  const statements = [
    "Dân số nữ tăng nhanh hơn dân số nam.",
    "Năm 2021, tỉ lệ dân số nữ chiếm 49,8%.",
    "Tỉ lệ dân số nam ngày càng tăng.",
    "Cơ cấu giới tính ngày càng tiến tới cân bằng.",
  ];
  const source = `Câu 3. ${question}\n\na) ${statements[0]}b) ${statements[1]}\nc) ${statements[2]}d) ${statements[3]}`;
  const result = await importQuizDocument(source, async prompt => {
    if (prompt.startsWith("Classify")) return { classifications: [{ sourceId: "source-1", type: "selection", truthStatements: true }] };
    assert.ok(prompt.startsWith("Independently solve"));
    const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
    assert.deepEqual(item.options, statements);
    return { answers: [{ sourceId: item.sourceId, verified: true, solution: "Checked the table.", correctOptionIndexes: [2, 3] }] };
  });
  assert.equal(result.questions[0].question, question);
  assert.deepEqual(result.questions[0].options, statements);
  assert.deepEqual(parseSelectionAnswer(result.questions[0].correctAnswer), statements.slice(2));
  assert.equal(result.questions[0].selectionMode, "truth_statements");
  assert.equal(result.questions[0].importReview, undefined);
});

test("preserves parenthetical words when finding joined statement labels", () => {
  const text = "Judge each statement.\na) The first group (large) grew.b) The second group fell.\nc) The final sample (long) remained stable.d) The result was repeated.";
  const question = parseImportedSourceItem({ id: "source-1", label: "1.", text, context: "" }, "selection");
  assert.deepEqual(question?.options, [
    "The first group (large) grew.", "The second group fell.",
    "The final sample (long) remained stable.", "The result was repeated.",
  ]);
});

test("keeps a multiline section introduction with the next numbered question", () => {
  const first = "Choose one.\nA. One\nB. Two";
  const introduction = "SECTION II. Written response\nUse the table below.\nRound to the nearest integer.";
  const items = inventoryNumberedQuestions(`Question 1. ${first}\n${introduction}\nQuestion 2. Calculate the result.`);
  assert.equal(items?.[0].text, first);
  assert.ok(items?.[1].context.endsWith(introduction));
});

test("review state survives schema validation and requires a valid confirmed answer", async () => {
  const result = await importQuizDocument(exam(2), fakeModel((_items, answers) => answers.map((a) => ({ ...a, verified: false }))));
  const pending = questionSchema.parse(JSON.parse(JSON.stringify(result.questions[0])));
  assert.ok(pending.importReview);
  assert.throws(() => confirmImportedQuestion({ ...pending, correctAnswer: "invented option" }), /Choose the correct answer/);
  const confirmed = confirmImportedQuestion({ ...pending, correctAnswer: pending.options![0] });
  assert.equal(confirmed.importReview, undefined);
  assert.equal(getPendingImportQuestions([confirmed]).length, 0);
  assert.equal(confirmed.question, pending.question);
});

test("shared passages returned by the answer pass must match the source", async () => {
  const source = `Original reading passage.\n${exam(2)}`;
  const good = await importQuizDocument(source, fakeModel((_items, answers) => answers.map((a) => ({ ...a, context: "Original reading passage." }))));
  assert.ok(good.questions.every((q) => q.question.startsWith("Original reading passage.\n\n")));
  const bad = await importQuizDocument(source, fakeModel((_items, answers) => answers.map((a) => ({ ...a, context: "Invented reading passage." }))));
  assert.equal(getPendingImportQuestions(bad.questions).length, 2);
});

test("mixed exam retains every source format and groups truth statements as selection", async () => {
  const source = [
    "PHẦN I. Chọn một đáp án đúng.",
    "Câu 1. Which statement is false?\nA. 2 > 1\nB. 1 > 2\nC. 3 > 1\nD. 4 > 1",
    "SECTION II. Judge the following statement true or false.",
    "Câu 2. The Earth is flat.\nA. True\nB. False",
    "PHẦN II. Trắc nghiệm đúng sai. Trong mỗi ý a), b), c), d), chọn đúng hoặc sai.",
    "Câu 1. Xét các khẳng định sau.\na) 2 > 1\nb) 1 > 2\nc) 3 > 1\nd) 4 > 1",
    "PHẦN III. Trả lời ngắn.",
    "Câu 1. Tính 6 × 7. Điền kết quả: ........",
    "PHẦN IV. Chọn một đáp án đúng.",
    "Câu 1. What is 2 + 2?\nA. 3\nB. 4",
  ].join("\n");
  const audited: string[] = [];
  const delegate = fakeModel((items, answers) => { audited.push(...items.map((item) => item.sourceId)); return answers; });
  const result = await importQuizDocument(source, async (prompt) => {
    if (prompt.startsWith("Classify")) {
      const items = JSON.parse(prompt.split("\nSOURCE ITEMS:\n")[1]);
      assert.match(items.find((item: any) => item.sourceId === "source-3").context, /Trắc nghiệm đúng sai/);
      assert.match(items.find((item: any) => item.sourceId === "source-4").context, /Trả lời ngắn/);
      return classificationResponse(prompt, (id) => id === "source-2" ? "true_false" : id === "source-3" ? "selection" : id === "source-4" ? "short_answer" : "multiple_choice");
    }
    return delegate(prompt);
  });
  assert.deepEqual([...new Set(audited)].sort(), ["source-1", "source-2", "source-3", "source-4", "source-5"]);
  assert.deepEqual(result.questions.map(q => q.type), ["multiple_choice", "true_false", "selection", "short_answer", "multiple_choice"]);
  assert.deepEqual(parseSelectionAnswer(result.questions[2].correctAnswer), ["2 > 1", "3 > 1"]);
  assert.equal(result.questions[3].correctAnswer, "42");
  assert.equal(result.questions[4].question, "What is 2 + 2?");
  assert.deepEqual(result.importSummary, { sourceQuestionCount: 5, multipleChoiceCount: 2, selectionCount: 1, trueFalseCount: 1, shortAnswerCount: 1, unresolvedTypeCount: 0 });
  assert.match(describeQuizImport(result.questions, result.importSummary), /5 questions imported/);
});

test("an exam containing only true/false and short answers imports without invented alternatives", async () => {
  const delegate = fakeModel();
  const result = await importQuizDocument("1. True or false: 2 > 1?\n2. Calculate 6 × 7.", async prompt => prompt.startsWith("Classify") ? classificationResponse(prompt, id => id === "source-1" ? "true_false" : "short_answer") : delegate(prompt));
  assert.deepEqual(result.questions.map(q => q.type), ["true_false", "short_answer"]);
  assert.deepEqual(result.questions[0].options, ["True", "False"]);
  assert.equal(result.questions[1].options, undefined);
  assert.equal(result.questions[1].correctAnswer, "42");
  assert.equal(getPendingImportQuestions(result.questions).length, 0);
});

test("retries missing or duplicate classifications by source identity without silently dropping questions", async () => {
  const retried: string[] = [];
  const delegate = fakeModel();
  const result = await importQuizDocument(exam(3), async (prompt) => {
    if (!prompt.startsWith("Classify")) return delegate(prompt);
    const response = classificationResponse(prompt);
    if (response.classifications.length > 1) return { classifications: [response.classifications[0], response.classifications[1], response.classifications[1], { sourceId: "unknown-id", type: "multiple_choice" }] };
    retried.push(response.classifications[0].sourceId);
    return response;
  });
  assert.deepEqual(retried, ["source-2", "source-3"]);
  assert.equal(result.questions.length, 3);
});

test("unknown source types retain original text for explicit classification review", async () => {
  const recoveries: string[] = [];
  const result = await importQuizDocument(exam(2), async (prompt) => {
    if (prompt.startsWith("Reassess")) {
      const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
      recoveries.push(item.sourceId);
      return { questions: [{ sourceId: item.sourceId, singleQuestion: true, type: "unknown" }] };
    }
    assert.ok(prompt.startsWith("Classify"));
    return classificationResponse(prompt, () => "unknown");
  });
  assert.deepEqual(recoveries, ["source-1", "source-2"]);
  assert.equal(result.questions.length, 2);
  assert.ok(result.questions.every(q => q.importReview?.stage === "classification" && q.correctAnswer === ""));
});

test("explicit English and Vietnamese truth-value choices become true/false even if classified as MC", async () => {
  const result = await importQuizDocument("1. The Earth is flat.\nA. True\nB. False\n2. Trái đất phẳng.\nA. Sai\nB. Đúng\n3. Can you choose?\nA. Yes\nB. No", fakeModel());
  assert.equal(result.questions.length, 3);
  assert.deepEqual(result.questions[2].options, ["Yes", "No"]);
  assert.equal(result.importSummary.trueFalseCount, 2);
  assert.deepEqual(result.questions.slice(0, 2).map(q => q.correctAnswer), ["False", "False"]);
});

test("numbering gaps in the supplied exam layout do not trigger model line inventory", async () => {
  const numbers = Array.from({ length: 40 }, (_, i) => i + 1).filter((n) => ![20, 22, 25, 27].includes(n));
  const source = numbers.map((n) => `Câu ${n}. ${[5, 7, 8].includes(n) ? "Trong mỗi ý A, B, C, D, học sinh chọn đúng hoặc sai." : stem(n)}\nA. First answer\nB. Second answer\nC. Third answer\nD. Fourth answer`).join("\n");
  assert.equal(inventoryNumberedQuestions(source)?.length, 36);
  const delegate = fakeModel();
  const result = await importQuizDocument(source, async (prompt) => {
    assert.ok(!prompt.startsWith("Inventory"), "Explicit question numbers need no LLM boundary inventory");
    if (prompt.startsWith("Classify")) return classificationResponse(prompt, (id) => ["source-5", "source-7", "source-8"].includes(id) ? "true_false" : "multiple_choice");
    return delegate(prompt);
  });
  assert.equal(result.questions.length, 36);
  assert.equal(result.importSummary.selectionCount, 3);
  assert.equal(result.importSummary.multipleChoiceCount, 33);
  assert.deepEqual(result.questions.filter(q => q.type === "multiple_choice").map(q => q.question), numbers.filter(n => ![5, 7, 8].includes(n)).map(stem));
});

test("explicit headings with nested numbered statements or a single question retain source boundaries", () => {
  const source = "Câu 19. Consider these statements:\n1. First statement\n2. Second statement\nA. First only\nB. Both\nCâu 21. Next question?\nA. One\nB. Two";
  const items = inventoryNumberedQuestions(source)!;
  assert.deepEqual(items.map((item) => item.label), ["Câu 19.", "Câu 21."]);
  assert.match(items[0].text, /1\. First statement\n2\. Second statement/);
  assert.equal(inventoryNumberedQuestions("Câu 40. A single question?\nA. One\nB. Two")?.length, 1);
});

test("line inventory normalizes unordered, duplicate, and string line IDs", async () => {
  const result = await inventoryUnnumberedQuestions("First?\nA. One\nB. Two\nSecond?\nA. Three\nB. Four", async () => ({
    complete: true, questions: [{ startLine: "4", endLine: "6" }, { startLine: 1, endLine: 3 }, { startLine: 1, endLine: 3 }],
  }));
  assert.deepEqual(result.map((q) => q.id), ["line-1", "line-4"]);
});

test("line inventory widens boundary context and ignores valid questions owned by an adjacent window", async () => {
  const source = Array.from({ length: 180 }, (_, i) => `Line ${i + 1}: ${"x".repeat(180)}`).join("\n");
  const attempts = new Map<number, number>();
  const result = await inventoryUnnumberedQuestions(source, async (prompt) => {
    const bounds = prompt.match(/between (\d+) and (\d+),/)!;
    const start = Number(bounds[1]);
    const end = Number(bounds[2]);
    const attempt = (attempts.get(start) || 0) + 1;
    attempts.set(start, attempt);
    if (start === 1 && attempt === 1) return { complete: false, questions: [] };
    if (start === 1) {
      assert.match(prompt, /previous attempt failed validation/);
      assert.ok(prompt.includes(`[${end + 60}]`), "The retry must expose more than the original 30 lines of overlap");
    }
    return { complete: true, questions: [{ startLine: start, endLine: start + 2 }, ...(start > 1 ? [{ startLine: start - 5, endLine: start - 3 }] : [])] };
  });
  assert.equal(result.filter(item => !item.reviewReason).length, attempts.size);
  assert.ok(result.some(item => item.reviewReason), "Unassigned lines must be retained for coverage review");
  assert.equal(attempts.get(1), 2);
});

test("failed inventory windows recover through smaller assignments", async () => {
  const result = await inventoryUnnumberedQuestions(Array.from({ length: 40 }, (_, i) => `Source line ${i + 1}`).join("\n"), async (prompt) => {
    const bounds = prompt.match(/between (\d+) and (\d+),/)!;
    const start = Number(bounds[1]);
    const end = Number(bounds[2]);
    if (end - start > 20) return { complete: false, questions: [] };
    return { complete: true, questions: [{ startLine: start, endLine: start + 2 }] };
  });
  assert.deepEqual(result.filter(item => !item.reviewReason).map(q => q.id), ["line-1", "line-21"]);
  assert.ok(result.some(item => item.reviewReason));
});

test("provider failures are not mislabeled as unreadable source lines or source types", async () => {
  const unavailable: ImportModelRequest = async () => { throw Object.assign(new Error("Provider unavailable"), { status: 503 }); };
  await assert.rejects(() => inventoryUnnumberedQuestions("Readable source", unavailable), (error: unknown) => error instanceof Error && !(error instanceof QuizImportError) && /AI service.*HTTP 503/.test(error.message));
  const result = await importQuizDocument(exam(2), unavailable);
  assert.ok(result.questions.every(q => q.importReview?.stage === "classification"));
});
