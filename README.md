# Jarvis

A local-first, installable AI companion powered by GPT-6 Astra. It adds web research, document and image input, optional Python analysis, voice dictation, local reminders, and downloadable responses around the model API.

## Run locally

Requires Node.js 20 or later. The app has no npm dependencies.

```powershell
Copy-Item .env.example .env
# Edit .env and add your OpenAI API key.
npm start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). The local server binds to loopback only. Set `OPENAI_MODEL` in `.env` to choose another model. `APP_PASSWORD` can optionally protect a local workspace.

## Capabilities

- GPT-6 Astra conversation with short, user-facing action plans, not private chain-of-thought.
- Read-only web research through the Responses API `web_search` tool, with clickable source links.
- Attach up to four PDFs, Office documents, spreadsheets, text/code files, or images. Files go to OpenAI only after you submit the message and approve the file review prompt. Combined upload limit: 12 MB.
- Optional sandboxed Python analysis for calculations and data work. The model can create files that Jarvis offers as downloads. Turn Python on explicitly; API tool usage may incur additional charges.
- Optional image generation for a message. Turn Images on explicitly; image generation can incur additional API charges and may depend on API account access.
- Voice dictation through the browser’s speech-recognition service and local browser text-to-speech. Microphone permission is requested only after you press the mic button.
- Local reminders stored in browser storage. They are checked while Jarvis is open; optional desktop notifications use the browser’s permission prompt.
- Save answers as Markdown. Install Jarvis as a PWA on supported browsers. The app shell can load offline; AI requests still need an internet connection.
- A review prompt for common sensitive-data patterns before sending text, plus a review prompt for every file attachment. Detection is best effort and can miss sensitive content.

The API key stays on the server. Messages and selected attachments are sent to OpenAI when submitted. API responses use `store: false`; service handling is still subject to OpenAI’s current API terms and account settings. Conversation text is held in this tab’s memory and is cleared when the user starts a new chat or closes the tab. Local reminders stay in that browser.

## Deploy to Render

The repository includes a Render Blueprint in `render.yaml`. It creates a Node web service on the **Free** plan and sets the default model to `gpt-6-astra`.

1. Put the source in a GitHub repository. Keep `.env` out of Git; `.gitignore` excludes it.
2. In Render, create a Blueprint from that repository and select its `render.yaml`.
3. Enter `OPENAI_API_KEY` and a private `APP_PASSWORD` of at least 16 characters when Render prompts for the two unsynced secrets. Do not put either value in the repository or source ZIP.
4. Deploy. Render gives the service an `onrender.com` address; a custom domain can be added in Render later.

The app binds to Render’s port and `0.0.0.0`, exposes `/health` for health checks, and requires the workspace password for chat and generated-file downloads on the public deployment. Production startup fails if either secret is missing, and the password must be at least 16 characters. It uses a single shared password rather than per-user accounts. Render’s Free web services spin down after 15 minutes without traffic and can take about a minute to start again; upgrade the plan only if you want an always-on service. See [Render’s Free service limits](https://render.com/docs/free) and [Blueprint reference](https://render.com/docs/blueprint-spec).

## Current boundaries

This is not a copy of ChatGPT’s hosted product. The model supplies reasoning, writing, research, and tool-use capability, but the app does not inherit ChatGPT Work, organization accounts, or connected services automatically. There is no live video/voice session, desktop or browser control, email/calendar integration, user account database, or background agent. External actions cannot run in this build. Future action integrations should use a server-side approval gate tied to a clear action summary.

See OpenAI’s [GPT-6 Astra API model guide](https://developers.openai.com/api/docs/models/gpt-6-astra), [file input guide](https://developers.openai.com/api/docs/guides/file-inputs), and [Code Interpreter guide](https://developers.openai.com/api/docs/guides/tools-code-interpreter) for the model and API tools this app uses.

