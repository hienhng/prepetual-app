import assert from "node:assert/strict";
import test from "node:test";
import { prepareExamImageSource } from "./exam-image-source.js";

test("import provider retries truncated output and includes every supplied image", async (t) => {
  process.env.AI_INTEGRATIONS_OPENAI_API_KEY = "test-only";
  process.env.GEMINI_API_KEY = "test-only";
  process.env.AI_INTEGRATIONS_OPENAI_BASE_URL = "http://test.invalid/v1";
  const originalFetch = globalThis.fetch;
  let specificFetch: typeof fetch | undefined;
  let calls = 0;
  let auditCalls = 0;
  let requireRecovery = false;
  let recoveryCalls = 0;
  let pageReviewText = "Câu 1. Complete question.\nCâu 2. Restored question with missing mass $4\\,\\mathrm{kg}$.";
  let pageReviewTruncated = false;
  const imageCounts: number[] = [];
  const respond = (data: unknown, reason = "stop") => new Response(JSON.stringify({ choices: [{ finish_reason: reason, message: { content: JSON.stringify(data) } }] }), { headers: { "Content-Type": "application/json" } });
  globalThis.fetch = async (_url, init) => {
    if (specificFetch) return specificFetch(_url, init);
    calls++;
    const body = JSON.parse(String(init?.body));
    const content = body.messages[0].content;
    imageCounts.push(Array.isArray(content) ? content.filter((part: any) => part.type === "image_url").length : 0);
    const prompt = typeof content === "string" ? content : content[0].text;
    if (typeof content === "string") assert.equal(body.model, process.env.AI_QUIZ_MODEL || "openai/gpt-oss-120b");
    if (prompt.startsWith("EXAM PAGE TRANSCRIPTION REVIEW")) {
      assert.equal(content.filter((part: any) => part.type === "image_url").length, 1);
      return respond({ transcription: pageReviewText }, pageReviewTruncated ? "length" : "stop");
    }
    if (prompt.startsWith("Transcribe ALL")) return new Response(JSON.stringify({ choices: [{ finish_reason: "length", message: { content: "1. A readable question, but the rest of this page was cut off" } }] }), { headers: { "Content-Type": "application/json" } });
    if (prompt.startsWith("Classify")) {
      const items = JSON.parse(prompt.split("\nSOURCE ITEMS:\n")[1]);
      return respond({ classifications: items.map((item: any) => ({ sourceId: item.sourceId, type: "multiple_choice" })) });
    }
    if (prompt.includes("\nITEMS:\n")) {
      if (++auditCalls === 1) return respond({ title: "Truncated", questions: [] }, "length");
      const items = JSON.parse(prompt.split("\nITEMS:\n")[1]);
      if (prompt.startsWith("Reassess")) {
        if (requireRecovery) recoveryCalls++;
        assert.equal(items.length, 1);
        assert.equal(content.filter((part: any) => part.type === "image_url").length, 5);
        if (requireRecovery) assert.equal(items[0].previousReview.reason, "Recheck the diagram layout.");
        return respond({
          questions: items.map((item: any) => ({ sourceId: item.sourceId, singleQuestion: true, type: "multiple_choice", stemBlockIds: ["b1"], optionBlockIds: [["b2"], ["b3"]], ignoredBlocks: [] })),
          answers: items.map((item: any) => ({ sourceId: item.sourceId, solution: "Rechecked the diagram and source choices.", correctOptionIndex: 1, verified: true })),
        });
      }
      if (requireRecovery) return respond({ answers: items.map((item: any) => ({ sourceId: item.sourceId, verified: false, reason: "Recheck the diagram layout." })) });
      return respond({ answers: items.map((item: any) => ({ sourceId: item.sourceId, solution: "Two is greater than one.", correctAnswer: "B", verified: true })) });
    }
    const items = JSON.parse(prompt.split("ASSIGNED SOURCE ITEMS:\n")[1].split("\n")[0]);
    return respond({ title: "Exam", category: "categories.math", questions: items.map((item: any) => ({ sourceId: item.id, question: item.text.split("\n")[0], options: ["A. One", "B. Two"], correctAnswer: "B", answerVerified: true })) });
  };
  try {
    const { importExistingQuiz, transcribeExamImage, verifyExamPageTranscription, verifyExamImageTranscription } = await import("./openai.js");
    const quiz = await importExistingQuiz({ text: "1. Which is greater?\nA. One\nB. Two\n2. Which is larger?\nA. One\nB. Two", documentImages: ["one", "two", "three", "four", "five"] });
    assert.equal(quiz.questions.length, 2);
    assert.ok(quiz.questions.every(question => !question.importReview && question.correctAnswer === "Two"));
    assert.equal(calls, 4);
    assert.ok(imageCounts.every((count) => count === 5));
    await t.test("visually verified source requires agreement between independent text and visual answer checks", async () => {
      const before = calls;
      const verified = await importExistingQuiz({
        text: "Câu 1. Which is greater?\nA. One\nB. Two", documentImages: ["one", "two"],
        sourceChecks: [{ label: "Câu 1.", type: "multiple_choice" }],
      });
      assert.equal(calls - before, 2);
      assert.deepEqual(imageCounts.slice(-2), [0, 2]);
      assert.equal(verified.questions[0].correctAnswer, "Two");
      assert.equal(verified.questions[0].importReview, undefined);
    });
    await t.test("truncated answer batches retry only their missing channel one question at a time", async () => {
      const requests: Array<{ ids: string[]; images: number }> = [];
      specificFetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const content = body.messages[0].content;
        const prompt = typeof content === "string" ? content : content[0].text;
        const items = JSON.parse(prompt.split("\nITEMS:\n")[1]);
        requests.push({ ids: items.map((item: any) => item.sourceId), images: typeof content === "string" ? 0 : content.length - 1 });
        if (requests.length === 1) return respond({ answers: [] }, "length");
        return respond({ answers: items.map((item: any) => ({ sourceId: item.sourceId, solution: "Checked every choice.", correctOptionIndex: 1, verified: true })) });
      };
      try {
        const result = await importExistingQuiz({
          text: "Câu 1. Which?\nA. One\nB. Two\nCâu 2. Which?\nA. One\nB. Two",
          documentImages: ["one", "two"], sourceChecks: [{ label: "Câu 1.", type: "multiple_choice" }, { label: "Câu 2.", type: "multiple_choice" }],
        });
        assert.deepEqual(requests, [{ ids: ["source-1", "source-2"], images: 0 }, { ids: ["source-1", "source-2"], images: 2 }, { ids: ["source-1"], images: 0 }, { ids: ["source-2"], images: 0 }]);
        assert.ok(result.questions.every(q => q.correctAnswer === "Two" && !q.importReview));
      } finally { specificFetch = undefined; }
    });
    await t.test("answer disagreement is rechecked but incomplete source questions remain locked", async () => {
      let recheckCalls = 0;
      let draftCalls = 0;
      specificFetch = async (_url, init) => {
        const body = JSON.parse(String(init?.body));
        const content = body.messages[0].content;
        const prompt = typeof content === "string" ? content : content[0].text;
        if (prompt.startsWith("Draft editable questions")) {
          const items = JSON.parse(prompt.split("\nREVIEW ITEMS:\n")[1]);
          assert.deepEqual(items.map((item: any) => item.sourceId), ["source-2"]);
          assert.equal(content.filter((part: any) => part.type === "image_url").length, 1);
          draftCalls++;
          return respond({ drafts: [{
            sourceId: "source-2", question: "Which of these values is larger?", options: ["Three", "Four"],
            correctOptionIndex: 1, uncertainty: "Check the cropped part of the page.",
          }] });
        }
        const items = JSON.parse(prompt.split("\nITEMS:\n")[1]);
        assert.deepEqual(items.map((item: any) => item.sourceId), ["source-1"]);
        recheckCalls++;
        return respond({ answers: [{ sourceId: "source-1", solution: "Independently rechecked every choice.", correctOptionIndex: recheckCalls === 2 ? 0 : 1, verified: true }] });
      };
      try {
        const result = await importExistingQuiz({
          text: "Câu 1. Which?\nA. One\nB. Two\nCâu 2. Cropped question",
          documentImages: ["one"], sourceChecks: [{ label: "Câu 1.", type: "multiple_choice" }, { label: "Câu 2.", type: "multiple_choice", reason: "The next page is missing." }],
        });
        assert.equal(recheckCalls, 4);
        assert.equal(draftCalls, 1);
        assert.equal(result.questions[0].correctAnswer, "Two");
        assert.equal(result.questions[0].importReview, undefined);
        assert.equal(result.questions[1].question, "Which of these values is larger?");
        assert.deepEqual(result.questions[1].options, ["Three", "Four"]);
        assert.equal(result.questions[1].correctAnswer, "Four");
        assert.equal(result.questions[1].importReview?.reason, "The next page is missing.");
        assert.equal(result.questions[1].importReview?.sourceText, "Cropped question");
        assert.equal(result.questions[1].importReview?.modelDraft?.uncertainty, "Check the cropped part of the page.");
      } finally { specificFetch = undefined; }
    });
    await t.test("a model can repair missing shared context before independent answer checks on images", async () => {
      const passage = "The shared table shows that Two has the larger value.";
      const phases: string[] = [];
      specificFetch = async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        const content = messages[0].content;
        const prompt = typeof content === "string" ? content : content[0].text;
        const [item] = JSON.parse(prompt.split("\nITEMS:\n")[1]);
        const visual = Array.isArray(content);
        if (prompt.startsWith("Reassess")) {
          phases.push("repair");
          assert.ok(visual);
          assert.equal(item.verifiedOptionCount, 2);
          assert.equal(item.previousReview.stage, "structure");
          assert.match(item.previousReview.reason, /shared table/);
          return respond({
            questions: [{ sourceId: item.sourceId, singleQuestion: true, type: "multiple_choice", stemBlockIds: ["b1"], optionBlockIds: [["b2"], ["b3"]], context: passage }],
            answers: [{ sourceId: item.sourceId, verified: true, correctOptionIndex: 0, solution: "Unverified recovery answer." }],
          });
        }
        assert.ok(prompt.startsWith("Independently solve"));
        const recovered = item.question.startsWith(passage);
        phases.push(`${recovered ? "recovered" : "initial"} ${visual ? "image" : "text"}`);
        const answer = visual && !recovered
          ? { verified: false, layoutIssue: true, reason: "The question is missing its shared table." }
          : { verified: true, correctOptionIndex: recovered ? 1 : 0, solution: "Checked against the question." };
        return respond({ answers: [{ sourceId: item.sourceId, ...answer }] });
      };
      try {
        const result = await importExistingQuiz({
          text: `${passage}\nCâu 1. Which is larger?\nA. One\nB. Two`,
          documentImages: ["one"], sourceChecks: [{ label: "Câu 1.", type: "multiple_choice", optionCount: 2 }],
        });
        assert.deepEqual(phases, ["initial text", "initial image", "initial image", "repair", "recovered text", "recovered image"]);
        assert.equal(result.questions[0].question, `${passage}\n\nWhich is larger?`);
        assert.equal(result.questions[0].correctAnswer, "Two");
        assert.equal(result.questions[0].importReview, undefined);
      } finally { specificFetch = undefined; }
    });
    await t.test("flagged question recovery receives the original images and resolves layout and answer in one call", async () => {
      requireRecovery = true;
      const before = calls;
      const recovered = await importExistingQuiz({ text: "Câu 1. Which is greater?\nA. One\nB. Two", documentImages: ["one", "two", "three", "four", "five"] });
      assert.equal(calls - before, 3);
      assert.equal(recoveryCalls, 1);
      assert.equal(recovered.questions[0].correctAnswer, "Two");
      assert.equal(recovered.questions[0].importReview, undefined);
      requireRecovery = false;
    });
    await t.test("exam transcription rejects a partial page even when it contains readable text", async () => {
      await assert.rejects(transcribeExamImage("data:image/png;base64,abc"), /complete exam image/);
    });
    await t.test("image review sends the validation failure and original image on recheck", async () => {
      const image = "data:image/png;base64,abc";
      const transcript = "12. Which is greater?\nA. One\nB. Two";
      const reviewPrompts: string[] = [];
      specificFetch = async (_url, init) => {
        const { messages } = JSON.parse(String(init?.body));
        const content = messages[0].content;
        assert.equal(content.find((part: any) => part.type === "image_url")?.image_url.url, image);
        const prompt = content[0].text;
        assert.match(prompt, /EXAM PAGE TRANSCRIPTION REVIEW/);
        assert.ok(prompt.endsWith(transcript));
        reviewPrompts.push(prompt);
        return respond({
          transcription: reviewPrompts.length === 1 ? "12. Which is greater?\nA. One" : transcript,
          leadingOptionLabels: [],
          questions: [{ label: "12.", type: "multiple_choice", optionLabels: ["A", "B"], expectedOptionLabels: ["A", "B"], continuesOnNextPage: false, unreadable: false }],
        });
      };
      try {
        const source = await prepareExamImageSource([image], { transcribe: async () => transcript, verify: verifyExamImageTranscription });
        assert.equal(source.text, transcript);
        assert.equal(reviewPrompts.length, 2);
        assert.match(reviewPrompts[1], /transcript had choice labels \[A\] and the inventory had \[A, B\]/);
      } finally {
        specificFetch = undefined;
      }
    });
    await t.test("visual reconciliation restores selectable-only questions and rejects omissions and truncation", async () => {
      const image = "data:image/png;base64,abc";
      const selectable = "Câu 1. Complete question.\nCâu 2. Question whose mass was missing from transcription.";
      const initial = "Câu 1. Complete question.";
      assert.match(await verifyExamPageTranscription(image, selectable, initial), /4/);
      pageReviewText = initial;
      await assert.rejects(verifyExamPageTranscription(image, selectable, initial), /omitted an original numbered question/);
      pageReviewText = selectable;
      pageReviewTruncated = true;
      await assert.rejects(verifyExamPageTranscription(image, selectable, initial), /complete exam page transcription/);
    });
  } finally { globalThis.fetch = originalFetch; }
});
