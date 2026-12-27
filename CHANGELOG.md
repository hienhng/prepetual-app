# Prepetual changelog

Notable changes are grouped by commit month, newest first. Links point to selected commits on `main`. Deployment dates may differ.

## December 2026

- Added [quiz creation through Prepal chat](https://github.com/hienhng/prepetual-app/commit/e8b507f2c6d15eecc66cd19c1b1bd6265b40f75d). Chat can display function graphs, line charts, scatter plots, and bar charts. Replies now appear as Prepal writes them.
- Separated [link sharing](https://github.com/hienhng/prepetual-app/commit/a5dde48b93a3dc4795f076f1d9b5c71b2aa448d9) from publishing to the community feed. Owners can copy a link from History or a folder so anyone with the link can take the quiz. Shared pages use the quiz title.
- Improved [exam import recovery](https://github.com/hienhng/prepetual-app/commit/f662ba5d36f5b585e85703fa0d1f76e5651cb742) and table formatting in the quiz player and editor. Imports use page and question numbers to put scans in order. When a question is incomplete, the review draft preserves readable choices and identifies AI-generated replacements.

## November 2026

- Reduced [startup work](https://github.com/hienhng/prepetual-app/commit/38fa710fda802edf7552788cd17d9b9a76b0f83e) by loading pages on demand. The dashboard now fetches daily revision in one request instead of downloading up to 12 quizzes.
- Made [dashboard sections load independently](https://github.com/hienhng/prepetual-app/commit/fefb9dc738fe562bf6d18208e30e6c3cd4813ade). Saved quizzes load as progress summaries until a learner resumes an attempt.

## October 2026

- Raised the [quiz generation limit](https://github.com/hienhng/prepetual-app/commit/2f1cdac1f1d8502d96a9be36c314533e151be880) from 20 to 40 questions.
- Added [account security controls](https://github.com/hienhng/prepetual-app/commit/80bb5a4a486c8018e1b4e4dc95c37c67501d7159) in Settings for email verification, password changes, and signing out of all sessions.
- Flagged imported exam answers for review when independent checks disagree. Updated grading and feedback for short answers and other question types.

## September 2026

- Added [multiple-selection questions](https://github.com/hienhng/prepetual-app/commit/00c6fb87156bf53588b5c9741780c9c8a5c49945) and taught exam imports to recognize them.
- Added [resumable quiz generation](https://github.com/hienhng/prepetual-app/commit/e3ecbf52866288e17d5bdfc922a417fdec026a26). If generation stops early, learners can keep validated questions and generate only the missing ones.
- Improved detection of quiz settings across languages and added clearer messages for oversized uploads.
- Fixed a case where [completed attempts remained resumable](https://github.com/hienhng/prepetual-app/commit/f524907d8e1c2adcf4e4340ea3ddb06e130aaadd) by saving results and clearing progress in one database transaction.

## August 2026

- Added [Google One Tap](https://github.com/hienhng/prepetual-app/commit/bfbcfbd46780f9cd6d298350577e4ff7994390f7) as a sign-in option.
- Added [source indexing and retrieval](https://github.com/hienhng/prepetual-app/commit/ef923e264ab1767fb29864afb7aba00c5848bd7c) so quiz generation can select relevant passages from study material and check questions against them.
- Added timeouts and recovery for malformed AI responses during quiz generation.

## July 2026

- Added [guided lectures and PDF export](https://github.com/hienhng/prepetual-app/commit/392aa66a9b635a5a5b78363a8c60c376bc06e161). Learners can study a quiz by topic and slide or export it from the editor.
- Added [answer review and explanations](https://github.com/hienhng/prepetual-app/commit/0174c116cafd1a258b6bfffad8d312f30907c5d6) to daily revision, along with a countdown to the next set of questions.
- Enabled math typesetting in daily revision and fixed formula rendering in the quiz editor.
- Bundled the [OCR engine](https://github.com/hienhng/prepetual-app/commit/f3969edb5097edcf7c805553f39918a823c96ee0) for production use and improved recovery when image text extraction fails.
- Removed the starter quizzes from the public feed.

## June 2026

- Added [detailed results for individual attempts](https://github.com/hienhng/prepetual-app/commit/f09e4194c8b0051a822e044f0991e55e3337e9d2), including the learner’s answers, correct answers, and explanations.
- Added a study material pane with expandable images and introduced a curated set of public quizzes.

## May 2026

- Improved [PDF text extraction](https://github.com/hienhng/prepetual-app/commit/883617e8d4873f11686645fb2bcc0cf659508b09) with English and Vietnamese OCR for pages with little selectable text.
- Refined the switch between original images and extracted text in the study material viewer.
- Fixed a mismatch between the requested and generated question counts.
- Added the initial [Capacitor configuration and Android project](https://github.com/hienhng/prepetual-app/commit/126dcc65c721eb4c7a25341768dcdabf9e31a312).

## April 2026

- Introduced [Smart Review](https://github.com/hienhng/prepetual-app/commit/5cd14da3402004e24a3ec190c348dcfa043df3dc). After five attempts at a quiz, learners could practice the questions they missed most often.
- Added an In Progress page for saved attempts and the ability to add or remove several quizzes from a folder at once.
- Added [Vercel serverless support](https://github.com/hienhng/prepetual-app/commit/e13cfb0561853d7e5b123c4209a6ef93f07b7220) and a custom server build.

## February 2026

- Added multi-file uploads and [OCR for image-only quiz imports](https://github.com/hienhng/prepetual-app/commit/b65e7061f73609515c52cce882d6f23943b63f3f). The editor gained image uploads for individual questions.
- Added [folders](https://github.com/hienhng/prepetual-app/commit/82987a3e5db895021e252fe9df637ca9a10f0f45), sidebar pinning, and search and subject filters in quiz history.
- Added a dedicated Progress page for quiz statistics and removed daily streak tracking.
- Updated short-answer grading to use the study material. Learners could also [revise one question at a time](https://github.com/hienhng/prepetual-app/commit/e107089b05a1c4da76d1e46a912721df01d98d6a) and correct suggested answers.

## January 2026

- Added [swipeable flashcards](https://github.com/hienhng/prepetual-app/commit/044b5b84532050b3e3d19454f9a8dc153ea1783e), keyboard navigation, and spaced repetition for quiz retries.
- Added [saved quiz progress](https://github.com/hienhng/prepetual-app/commit/7590dfa81f2ca77b1000408ebfb5e625802b8b53) across sessions and a warning before leaving an active quiz.
- Introduced an [in-quiz AI assistant](https://github.com/hienhng/prepetual-app/commit/cb0417d13b91227223d24245bc98bd780733034c), study material summaries, and quiz generation from YouTube transcripts.
- Added Google sign-in, profile and theme settings, and subject filters for discovering quizzes.

## December 2025

- Introduced [AI quiz generation](https://github.com/hienhng/prepetual-app/commit/ae4bd8d15ce961cb2fa63a708b691f611222ac7e), text-based quiz imports, quiz editing, study modes, instant feedback, and attempt history.
- Added Vietnamese language support, user accounts, a personal dashboard, and study streaks.
- Made source material available alongside questions on desktop and mobile.
- Opened the [community feed](https://github.com/hienhng/prepetual-app/commit/ba41dbbd3b19fe537c019c831be33aab1c66b514) for sharing quizzes, then added comments, voting, and guest access to shared quizzes and results.
