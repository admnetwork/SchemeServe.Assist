---
type: Standard
title: Security Checklist
description: Security review checklist for this project — rendering, auth, untrusted data at boundaries, secrets, and dependencies.
tags: [standards, security, review]
timestamp: 2026-12-25
---

# Security Checklist

Used by the Security axis of `.agent/skills/code-review-and-quality/SKILL.md` and `/review`. Every item is a **Must** unless marked otherwise. Some sections are still empty. Add the checks of this project as they become clear, with the `update-docs` skill.

- [Rendering and XSS](#rendering-and-xss)
- [Auth and access control](#auth-and-access-control)
- [Untrusted data at boundaries](#untrusted-data-at-boundaries)
- [Secrets and sensitive data](#secrets-and-sensitive-data)
- [Dependencies](#dependencies)

## Rendering and XSS

<!-- e.g. rules for dangerouslySetInnerHTML / innerHTML, URL construction from untrusted input, route-param handling -->

## Auth and access control

<!-- e.g. how role/permission checks are enforced, and where (client vs. server) -->

Usage logging ([Usage Logging](usage-logging.md)):

- The Worker has one outbound call to SchemeServe, `POST /logs/sink`, in `src/worker/usage/arden-sink.ts`. `one-fetch.test.ts` stays and still finds one `fetch`.
- The call goes to the API base of the Worker's own environment only. It never tries another host after a failure.
- The System JWT has the sink permission only and a life of 120 seconds. No code caches, stores, or logs it.
- Only the sink loads a private key. The key is not extractable. Only the API Worker binds the key slots.
- The site and the user of a usage event come from the verified token, never from a header or a body.
- The usage page checks for an `AdmSuperUser`. Core checks it again.
- `READ_POST_ROUTES` in `src/client/allowlist.ts` holds only POST routes that read.

## Untrusted data at boundaries

<!-- e.g. how external data (API responses, query strings, storage, webhooks) is checked before use -->

- `X-Assist-Job` has one strict grammar. A bad header gives an event with no job, and never refuses the request.
- `POST /apps/assist/api/usage` has the access and origin checks of the act route. It also has strict keys, closed lists, a limit of 4 KiB, and a rate limit for each user.
- `POST /apps/assist/api/chat` has the access, origin, and size checks of the act route. The body holds messages, a mode, tool names, the date of today, and three booleans only. The date must be a calendar date, because the Worker puts it in the system message. The booleans say if a case is open, if the chat can read it, and if the messages have labels in place of personal data. The Worker writes the text for them, and no data of the case goes with them. A system message, a tool definition, an effort, or another key gives 400.
- The chat route and the transcribe route exist only in an environment with `CHAT_ENABLED = "true"` in `wrangler.api.toml`. Each other environment gives 404 before it reads the body.
- The chat route and the transcribe route have a rate limit for each user. The Worker checks the session and the limit before it reads the body. A lost binding gives 503. The check itself logs nothing.
- `readChatRequest` in `src/domain/chat/request.ts` must stay linear in the size of the body. One assistant message has at most 200 calls.
- `POST /apps/assist/api/transcribe` has the access and origin checks of the act route, a limit of 4 MiB of audio, and strict keys. The first bytes of a recording must match its type. No log, error, or usage event holds the audio, the text, or a name.
- The names in a transcribe request must come from the question set. The Worker cannot tell a name from client data.
- `namesForSpeech` in `src/domain/voice/names.ts` makes these names. It gets the question set only, so it cannot use an answer or a client.
- The text of a chat reply is untrusted. `src/ui/chat/Markdown.tsx` makes React elements from a fixed list only. A link, an image, and raw HTML show as plain text.
- A tool call of the model must match a strict schema. A chat tool gets a client that refuses each write.
- `propose_status_change` takes a status and a case id only when the person wrote them, or answered a question that names them (`src/domain/case/status-words.ts`).
- The access group comes from the claim of the session. It decides only which statuses Assist offers (`src/domain/case/status-access.ts`). Core decides each write. An unknown group gets no status.
- A refused status change never goes to another route. The allow list has `:setstatus`, `:setoncover`, and `:proceed`, and each one goes one time after `Confirm`.
- The page reads the record again directly before each status write. A changed record or a failed read sends nothing (`src/jobs/case/status-step.ts`).
- `map_submission` and `propose_quote` start work only when the words of the person ask for it (`src/domain/chat/asked.ts`).
- `map_submission` and `propose_quote` give counts only. They never give a value of a submission. With "Hide personal data", the chat starts no mapping.
- `make_answer_sets` has a strict schema and makes at most 10 sets in one call. The limits in `src/domain/synthetic/outcome.ts` end each search, and a stop of the chat ends it too.
- The usage page checks each Arden row with the event schema. It counts a row that fails and leaves it out.
- A text cell of a CSV file cannot start a formula.

### The injection boundary of the chat

The spec has the eight points in [The injection boundary](specs/doing/slice-13-chat-and-generation.md#the-injection-boundary). This table names the test of each point. The paths start at `ss-assist-app/src/`. A test "for each tool" runs over `CHAT_TOOLS`, so it checks a new tool too. The GET test of point 1 fails until a new tool has a call in it.

| Point | Test file | Test name |
|---|---|---|
| 1. No write exists | `client/read-client.test.ts` | "reaches no write" for each file, and "sends GET only, to the environment of the session" for each tool |
| 2. Closed list | `domain/chat/boundary.test.ts` | "refuses an extra argument, and each argument of a wrong type or with none of its values" for each tool |
| 2. Closed list, ids | `domain/chat/boundary.test.ts` | "gives nothing for an id that the environment does not give, and opens nothing" for each read tool with an id |
| 2. Closed list, names | `domain/chat/registry.test.ts` | "runCall refuses, with a reason that the model can read, and reads nothing" |
| 3. One environment | `domain/chat/registry.test.ts` | "takes no host, URL, or environment" for each tool, with the GET test of point 1 |
| 4. No route out | `ui/chat/Markdown.test.tsx` | "shows %s as plain text", and "makes no link, image, frame, form, or HTML" for each component of the chat |
| 5. Roles | `domain/chat/boundary.test.ts` | "gives each text of a record between the marks only" for each tool |
| 6. The record decides | `ui/chat/chat-propose.test.tsx` | "shows the before value of the record, whatever the model says" |
| 6. The record decides, words | `domain/chat/boundary.test.ts` | "gives the page only a message of the person, or a value of a closed list" for each proposal tool |
| 7. A mark | `ui/chat/chat-propose.test.tsx` | The tests that start with `says above Confirm that the chat used` |
| 8. No secret | `worker/routes/chat.test.ts` | "sends no token, key, or header of the request or the environment to the model" |

Known limit of point 7: the quote proposal has no mark. `propose_quote` gives the page no value, and the person answers the form.

## Secrets and sensitive data

<!-- e.g. where credentials come from, what must never be logged or committed, incident response for a leaked credential -->

- A usage event, a job header, and a job summary hold ids, counts, sizes, times, and names from closed lists only. They hold no text of a submission, a prompt, a reply, or a file name.
- The chat route logs the kind and the numbers of a failure only. An error to the browser holds a fixed text, and no text of the platform or of the model's reasoning.
- With "Hide personal data", `src/domain/chat/hide-request.ts` makes the text of each chat request. It has a rule for each field, so a new field without a rule does not compile. `src/ui/chat/send-chat.ts` is the only code that reaches the chat route, and a test checks this.
- If the hiding of personal data fails, the browser sends no request. It never sends the real data in place of the hidden text.
- With "Hide personal data", the answers of an open ingest form are known values, as the answers of an open case are. This covers a quote form, answers by hand, a case change, and a submission. The names stay hidden after the form closes, until a new conversation. While a submission is open and Assist reads it, maps it, or did not finish, the browser sends no request.
- The removal of that submission ends the block if no request of the conversation held it. If one did, a reply can repeat its text. The block then ends at a good read of the same submission while it is open, also through a clean copy. "Use real data" and a new conversation end it too. A read of another submission does not, and the same file added again counts as another one.
- The clean copy step blocks the chat only if a request held the submission and Assist does not know its answers.
- The Worker gives each tool call its own id (`src/worker/chat-stream.ts`). The id of the model is text that no code hides, so it never reaches the browser or the conversation.
- Known limit: the chat does not know the text of a submission that is in no answer. It does not know a client or an agent of a search in the form. It does not know an answer on the "Test" tab of a rule or in "Answers to keep". It also does not know an answer that the person changed before the next request. Code still finds each common form, such as an email.
- With "Hide personal data", the browser sends no request while the page still reads a case. It also sends none after a failed read of the client, the answers, or the question set.
- A label never brings back the name of another person of the case. `src/domain/privacy/people.test.ts` checks this over many made-up families.
- With "Hide personal data", `useChat.ts` refuses a call that puts a hidden value that code finds in an address. It also refuses each call with an address while the open case is not read. It refuses each such call of a reply that the model made with real data. SchemeServe keeps the address of a request in its log. With real data, text in a case can make the model put case data in the address of a search. The person makes that choice, and "More on personal data" says so. The field `inAddress` marks each tool that can do so.
- One reply of the model runs at most 20 tool calls before a pause. A reply with more than 200 calls runs none, and it does not go into the history.
- The labels of personal data stay in page memory. A new conversation, a new session, and a closed page clear them. No storage, log, or usage event holds a label or its value.
- A real value that Assist puts in a reply shows as plain text. Its marks never become Markdown or HTML.
- The audio of the microphone stays in page memory until its text comes or the person throws it away. No storage holds it. A new session and a closed page stop the microphone and remove the audio. In a box that belongs to one item, another item does the same.
- While the microphone is on, the page shows a sign with the time. Speech sends no message and signs nothing off.
- The Workers send no `Permissions-Policy` header, so the page can ask for the microphone. A later header must have `microphone=(self)`.
- The conversation of the chat stays in page memory. A new conversation, a new sign-in, and a closed page remove it.
- `runCall` in `src/domain/chat/registry.ts` refuses each tool whose source is off. Only the switches of the "Can see" panel change a source, and no tool can.
- `src/ui/chat/tool-handlers.ts` gives the view tools the hooks of the page, with a client that can only read. A test follows its imports and finds no write.
- A chat tool can need more than one source. Its result goes out of the history when one of them goes off. No view tool gives the model a text that the person typed in a view.
- `runCall` refuses each tool while the page writes to SchemeServe. `LoopWorkspace.tsx` counts a `Confirm`, an import, an endorsement load, and a write that continues.
- `propose_scheme_change` opens a proposal and writes nothing. Only the `Confirm` of the person writes. `wordsOfPerson` in `src/domain/chat/said.ts` gives the scheme edit each whole message of the person from the start of the request to the last one. The model points at the start and cannot send a text of its own. The proposal shows the messages above `Confirm`.
- The scheme edit can also get one reply of the chat: the question that the last message answers. Code takes it from the conversation, and the prompt marks it as text of a model. A text of a record can shape this question, and code cannot prove which part the person chose. So the proposal shows the question above `Confirm`.
- The note of a result of `propose_scheme_change` has only fixed texts and numbers. The names of changes and the titles of pages are text of a record, so they go in the data, between the marks.
- `visibleText` in `src/domain/chat/visible-text.ts` removes characters that show nothing, such as Unicode tags, from each message and the question that go to the scheme edit. So the text above `Confirm` is all that goes.
- A request of the chat sends no record of the proposal before it, because the page does not show the words in that record.
- With "Hide personal data", `propose_scheme_change` sends no message and no question that holds a hidden value. The check reads the finished body of the act request, so a new field cannot go past it. It does not read `context`, because `context` holds only the configuration of the scheme. A word there can be the same as a client name. `BODY_KEYS` in `src/jobs/scheme/useSchemeEdit.ts` has a decision for each key of the body. A test fails when the Worker takes a key with no decision. The reason names the kind of the value only. So no label reaches a proposal or a write.
- A tool that lists cases or searches clients gives the model counts only. With "Hide personal data", the client search always refuses.
- `keepShared` in `src/domain/chat/sources.ts` removes the results of a source that is off from each chat request. It also removes the arguments of each call that the model made while the source was on. `useChat` drops a result if its source changed during the read.
- The chat tools hold back passwords, keys, access codes, and bank or card numbers of a case or a submission. `src/domain/chat/withheld.ts` finds them by their labels, so it can miss one with no label.
- With "Hide personal data", no result of a submission goes to the model. A case result goes only if code read the client, the answers, and the question set.
- The search for an outcome puts the test value of a condition only into a question that this condition reads. A condition that can hold a password gives its values only when it reads one question. `make_answer_sets` gives the model fixed texts of Assist with names, ids, and numbers. A rule text goes only if `safeRule` holds nothing of it back. An answer goes only if `safeTestValue` and `safeAnswer` let it through. The reasons hold no test value of the question set. A test in `src/domain/chat/tools/synthetic.test.ts` puts a marker in 12 places. In the rules: a condition, a formula, a header value, a call of a service, and a Set Answer action. In the question set: a validator, a question trigger, a page trigger, a default, a column, a lookup, and a hidden question. It finds no marker in the result.
- Known limit of `make_answer_sets`: an answer can be the default of a question with a normal name, or the value that its validator needs. The model then gets that value, and `read_question_set` does not give it. The tool holds back the default of a hidden question, because a person never types it. It finds a secret by the name of its question or by the form of its value.
- The answer sets of the generator are made up, and each set shows this. They stay in page memory. Another open and a closed page remove them. The generator reads with GET, writes nothing, and uses no storage.
- Only the check button of the generator panel sends the answer sets to SchemeServe (`src/ui/synthetic/useBulkCheck.ts`). No tool of the chat reaches it. SchemeServe keeps a copy of each check for the user, and makes no case. By default, the request log of SchemeServe (Arden) also keeps the request and the reply. The answers can hold a value that the person typed, so the text beside the button says not to use real data.
- The password of an answer set is made up. The check sends it, so the request log of SchemeServe can hold it. `answerGuard` keeps it from the chat and the document, and `shownAnswers` keeps it from the page. The seed gives the same password again, so do not use it for a real account.
- The check sends one set at a time, and never sends a set again by itself. It never runs on live. During the check, no `Confirm` starts and no tool of the chat runs.
- The result stays in page memory with its answer sets. No storage, session log, or usage event holds an answer or a message of the check.
- A person can type a real value in "Answers to keep". The panel does not send it to a model or to storage. The check button sends it to SchemeServe with the answer sets.
- The `build-correct` task of the act route gives the model one section of a specification and the questions that have a fault. It also gives the questions that a condition can need, and the form names in use. The route refuses a body with another key. A fault can be about a question that a model read in the text. The call then also gets the names and texts of the questions of the set. It gets those of the other sections only while they are few. Code refuses a change to a question that has no fault.
- The `build-suggest` task of the act route gives the model one part of the specification in each call. The call also has the titles of the other sections and the questions of the built set. Together, the calls give the whole specification. The plan step tells the person this before the build starts. The route refuses a body with another key.
- The `build-rules` task of the act route gives the model a group of units of the specification: rows, items, and paragraphs. The call also has the titles and the text above them, the questions of the built set, and the conditions that show a question. Together, the calls give the whole specification. The route refuses a body with another key. Code refuses a result with a quote that is not in its unit, and a question or an answer that the set does not have. No view starts this call yet, and Task 8 of slice 18 must tell the person about it.
- The `build-ratings` task of the act route gives the model the units of the sections that can hold a rate. It adds the titles and the text above them. The call also has the questions of the built set and the conditions that show a question. A second call has the items with a fault. The route refuses a body with another key. Code refuses a number that is not in the unit of its cell. Code makes each id, each action name, and each converted rate. No view starts this call yet, and Task 20b of slice 12 must tell the person about it.
- The `build-opposites` task of the act route gives the model the text of the specification, and the words of each decline and referral. The route refuses a body with another key. Code refuses a quote that is not in the specification. No call starts while `CHECKS_OPPOSITES` (`src/domain/build/rules/opposite.ts`) is false. The page then says that Assist compares the rules with the whole specification.
- The `build-sections` task of the act route gives the model the text of a specification with no heading, and nothing else. A long text goes in parts, and together the parts have the whole text. The plan step tells the person this before the call. The route refuses a body with another key. The reply has quotes, titles, and a yes or no for each subject. Code finds each quote and cuts the text there, so the model cannot change or remove a word.
  The reply also has quotes of general sentences. Code takes the whole sentence from the text, and the later calls get it as data. The page shows each one. A wrong one can change how the model builds a section, so the person must read them. A title of the model goes to the plan call, and the page shows it as text. The plan call also gets the texts and the conditions of the questions that the list calls found. They are data in the user message, and code gives each one only with a quote that is in the specification.
- The `build-checklist` task of the act route gives the model one section of a specification. It also gives the texts of the questions that code read in that section. The route refuses a body with another key. Code refuses a question whose quote is not in the section, and the page names each refused question. A question of the model can start a correction, but it can never remove a question of the build.
- The specification is the text of a client. The prompt gives it as JSON data, and it says that no sentence in it is an instruction. Such a sentence can still make the model leave out a suggestion, so the page tells the person to read the rules too.
- Code checks each suggestion. The page shows the whole rule from the text of the specification, not from the reply. It also shows the titles and the lines above the section of the rule, because they can reverse it. So the model cannot hide a word such as "not". It marks the words that the model quoted. When the specification does not have the words, code drops the suggestion. The page then shows the words of the model, and says that they are not in the specification. No suggestion is in the set before the person accepts it. The page shows each text of the reply as text and never as HTML.
- The `write-submission` task of the act route gives the model the title of a section, the words of the questions, and made-up answers. It gives no scheme id, no list of options, and no instruction of the person. The route refuses a body with another key.
- An answer that the person typed is not in the body of `write-submission`. Code writes it into the document (`src/domain/synthetic/submission-items.ts`). Tests put a marker in a typed answer and in an answer that Assist holds back. They find no marker in the bodies.
- `answerGuard` in `src/domain/synthetic/held-values.ts` decides which answers the model can get, for `make_answer_sets` and for `write-submission`. The known limit of `make_answer_sets` in this list applies to both. The document leaves out an answer that `answerGuard` holds back, and it gives the count.
- The texts of a question set are data in JSON in the prompt. An instruction in such a text can change the reply of the model at most. The reply has a strict form, the page shows it as text, and the proof refuses a value that no answer gives.
- Each section, each DOCX page, and the file name of a presentation has the word "Synthetic". A document that failed the check says so in its text and in its file name. When a person typed an answer, the mark says that such an answer can be real, and a section of its own holds these answers.
- The test of the ingestion sends a made-up document to the model as a normal submission. The text leaves out each answer that a person typed. The known answers stay in page memory, and no call has them. The test is not on live.
- The `find-personal` task of the act route gives the model the original text of one part of a document. The text can hold real personal data. The panel "Sanitise data" says so, and only the button of the person starts it. No tool of the chat reaches it.
- The body of `find-personal` holds the task and the text only. The route refuses a body with another key, such as a file name. No storage, log, session log, or usage event holds the text, the list, or a value. Tests put a marker in the text and find none.
- The text of a document is data. An instruction in it can make the model list nothing. So code counts the values of the model in each stretch of about 8,000 characters. The page then names the lines of each stretch with no value or very few values. A value that only code found does not count (`stretchesOf` in `src/domain/privacy/find.ts`). It also gives the number of images that Assist did not read. A quote that is not in the text shows as refused. The page never says that the list has each value.
- The document and its list stay in the state of the panel. They go when the person removes the document, or leaves the panel. A DOCX goes to the convert route of the Worker first, which keeps no copy.
- Code makes the clean copy in the browser, and no model writes any text of it. The decisions of the person and the copy stay in the state of the panel. No request, storage, log, or usage event holds them.
- While the model gave no answer for a part of the document, the person cannot sign off the copy. No download and no mapping gets it. The page names the part and the button that sends it again. Tests: `src/ui/privacy/CleanCopyReview.test.tsx` and `src/ui/ingest/clean-copy.test.tsx`.
- A search of the copy for each original value and its parts blocks the download on a match. The search reads the Markdown, the same blocks that the DOCX writer gets, and the text with no marks and tags. The page says what the search does not look for.
- The person can keep a normal word, such as "May", or a part of a number at one place. The page lists each kept place with its line, and the person can undo it. The person can also refuse a value or a place. The page lists each one with its line before the download. A kept longer value also keeps the shorter values in it. The page also lists the names of a kept value at other places. These places do not block the download.
- The new VAT, company, FCA, and charity numbers of a clean copy are not proven as never issued. Such a number can, in a rare case, belong to a real company. The page says so. `made-up-values.ts` gives the reason for each range.
- The files of the clean copy come from its text only. They have no original file, property, comment, or image, and their name has the date only. The object URL of a download goes with the document. The page never says that the copy holds no personal data.
- With "Hide personal data", the mapping of a submission gets a clean copy that the person signed off. No request of the mapping has the original text, a real value, or a file name, also in a second try. A page that code cannot read as text goes to no model. Tests read the body of each request (`src/ui/ingest/clean-copy.test.tsx`).
- A run of the original text reads the data choice before each request. After a change to "Hide personal data", also in another tab, it sends nothing more.
- Code puts the real values back in the browser (`src/domain/privacy/restore.ts`). An answer that is not sure has no value and stays open.
- Code also searches each answer that Assist adds for each made-up value. A match blocks the write. The search does not find a value that is also a word of the original text. It does not find a value with fewer than 3 characters or fewer than 6 digits. Only the restore step can stop a value that the model worked out, such as an age.
- SchemeServe gives each lookup of the account, so `read_lookups` can read one that the open scheme does not use. A note tells the model when the question set does not name the lookup.
- The rows of a lookup follow the data choice (slice 13 Task 49). With "Hide personal data", and with no choice, `read_lookups` gives the names and the forms of the columns, the number of rows, and made-up rows. Code checks each made-up cell against each cell of the lookup (`src/domain/chat/tools/made-up-rows.ts`). `search_scheme` then does not search the rows, because a hit tells the model that a cell has the text.
- With "Hide personal data", and with no choice, `make_answer_sets` gives "withheld" in place of each answer from a lookup (`src/domain/synthetic/lookup-rows.ts`). In the text of a rule, it withholds each value that the rule compares with such an answer, or sets as such an answer. This includes "Yes" and a short number. The name of the question stays. When a rule names an option in another place, the whole text is withheld. In that place, "Yes", "No", and a number of three digits or fewer do not count. Tests put a marker in each row, over several seeds (`src/domain/chat/tools/lookup-choice.test.ts`).
- With "Use real data", the results of `read_lookups`, `make_answer_sets`, and a `search_scheme` that read rows leave the conversation after a change to "Hide personal data". The arguments of the calls that the model made after it saw such a result leave too. An earlier reply of the model can still name a row.
- Known limit: the `write-submission` task runs outside the chat. A made-up presentation can hold a real option of a lookup, with each choice.
- Known limit: `read_rules` can show a rule that names an option of a lookup, because a rule is configuration.
- The `match-options` task of the act route gives the model the full list of a question, and the values that match no option of it. The browser reads the choice before each call, and sends none without "Use real data". The route refuses a body with another key.
- An option is data. An instruction in a row can at most give a wrong suggestion. Code accepts only an option of the list, or the label of exactly one option, and the person must accept it. No storage, log, or usage event holds a row or a value. Tests put a marker in each row and find none (`src/ui/ingest/list-suggestions.test.tsx`, `src/ui/chat/chat-lookups.test.tsx`).
- Known limit: the mapping sends the options of a list of 255 or fewer with each choice, and "More on personal data" says so.
- The `scheme-summary` task of the act route gives the model the texts of one unit of a scheme and the ids that code made. The route refuses a body with another key, such as a scheme id or the author of a note. No storage, log, or usage event holds a text of it (slice 13 Task 33).
- The text of a note, a question, a rule, and a wording is data in that task. It stands between marks that it cannot close. An instruction in it can at most give a wrong sentence. The model must not write about a referral or a decline. The prompt forbids it, and code refuses the usual words. Code writes these rules from the facts. The person reads each sentence beside its items.
- Code holds back a line with a password, a key, or a bank number before that request (`src/domain/chat/withheld.ts`). A name in the text of a note goes to the model.
- The browser keeps the data choice with the environment, the account id, and the user id. It keeps no name and no email. Another user must choose again.
- A failure line of the sink holds four keys: the service, the code, and two ids. It holds no payload, token, or error text.
- The usage page keeps no body, header, or query string of a Core record.
- The session log (`src/domain/session-log/`) stays in page memory and ends with the session. No storage and no usage event holds a line of it. A chat request holds lines only after the model calls `read_session_log`.
- `read_session_log` and `read_help` need no source. They give only fixed texts of code and the fixed fields of the log, with no correlation id. So their results have no `<source-data>` marks. If a field with another text comes into the log, it needs the marks or must stay out.
- A line of the session log has fixed fields only. Each field is a value of a fixed list, a number in a range, a GUID, or a name of the tool registry. Do not add a field with free text.
- A route name of the session log comes from the list in `routes.ts`, never from the URL. An error text of SchemeServe never goes in the log.
- A failure of the session log never stops a request, a write, or the chat.
- "Report a problem" makes one file from the words of the person, the facts of code, and the session log (`src/domain/session-log/report.ts`). Assist sends the file nowhere and stores no part of it. The conversation goes in only when the person selects it, and the choice goes back to off when the form closes.
- A tool can only open the report with a draft of the words. It cannot give a log line, an environment, or a time, and it cannot press Copy or Download. Each line of the words has a quote mark in the file, so the words cannot look like a log line.
- A draft that the person did not change goes away at a new conversation. It also goes away when another scheme or case takes the place of the last one. The same is true when a case closes that the chat could read. A draft that the person changed stays, with a note that it can hold real client details.
- Each message in the files of "Report a problem" and "Give feedback" has a quote mark on each line. So a reply of the model cannot forge a log line or a message of the person.
- Known limit of the draft: the tool tells the model to write no client details, but code does not check this. With "Hide personal data", the draft shows the real values, as a chat reply does. The person must read the draft, and the form says so.

## Dependencies

<!-- e.g. how new dependencies are vetted, audit tooling used, version-pinning policy -->
