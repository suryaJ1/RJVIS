const messages = [];
const activities = [];
const pendingFiles = [];
let connection = { connected: false, model: null };
let isSending = false;
let reminders = loadReminders();
let pendingSensitiveMessage = "";
let authRequired = false;
let installPrompt = null;
let speechRecognition = null;

const conversation = document.querySelector("#conversation");
const composer = document.querySelector("#composer");
const messageInput = document.querySelector("#message-input");
const sendButton = document.querySelector(".send-button");
const webSearchToggle = document.querySelector("#web-search-toggle");
const permissionWebToggle = document.querySelector("#permission-web-toggle");
const setupDialog = document.querySelector("#setup-dialog");
const sensitiveDialog = document.querySelector("#sensitive-dialog");
const loginDialog = document.querySelector("#login-dialog");
const sidebar = document.querySelector("#sidebar");
const toastRegion = document.querySelector("#toast-region");

const views = {
  overview: "Overview",
  conversations: "Conversations",
  reminders: "Reminders",
  activity: "Activity",
  permissions: "Permissions",
};

function loadReminders() {
  try {
    const saved = JSON.parse(localStorage.getItem("jarvis.reminders.v1") || "[]");
    return Array.isArray(saved) ? saved.filter((item) => item && typeof item.id === "string" && typeof item.title === "string" && typeof item.dueAt === "string" && Number.isFinite(new Date(item.dueAt).getTime())) : [];
  } catch {
    return [];
  }
}

function saveReminders() {
  try {
    localStorage.setItem("jarvis.reminders.v1", JSON.stringify(reminders));
  } catch {
    showToast("The browser could not save this reminder. Check its local storage settings.");
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function renderText(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\n/g, "<br>");
}

function formatTime(date = new Date()) {
  return new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(date);
}

function updateClock() {
  const now = new Date();
  document.querySelector("#local-time").textContent = formatTime(now);
  document.querySelector("#local-zone").textContent = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(now).find((part) => part.type === "timeZoneName")?.value || "LOCAL";

  const greeting = now.getHours() < 12 ? "Good morning." : now.getHours() < 18 ? "Good afternoon." : "Good evening.";
  document.querySelector("#greeting").textContent = greeting;
  document.querySelector("#today-label").textContent = `YOUR ${new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(now).toUpperCase()}`;
}

function updateConnection(connected, model = null) {
  connection = { connected, model };
  const pill = document.querySelector("#connection-pill");
  const label = document.querySelector("#connection-label");
  const modelLabel = document.querySelector("#model-label");
  const subtitle = document.querySelector("#assistant-subtitle");

  pill.classList.toggle("connected", connected);
  label.textContent = connected ? "AI connected" : "Setup needed";
  modelLabel.textContent = connected ? `OpenAI · ${model || "connected"}` : "AI connection not configured";
  subtitle.textContent = connected ? "Ready when you are" : "Connect your AI key to begin";
  const capabilities = document.querySelector(".welcome-capabilities");
  if (capabilities) capabilities.hidden = !connected;
}

function updateSetupInstructions() {
  const hosted = location.protocol === "https:" && !["localhost", "127.0.0.1"].includes(location.hostname);
  if (!hosted) return;
  document.querySelector("#setup-title").textContent = "Finish the server setup.";
  document.querySelector("#setup-copy").textContent = "The workspace owner must add the OpenAI API key and a strong APP_PASSWORD in the Render service environment. Messages and attached files are sent to OpenAI when submitted.";
  document.querySelector("#setup-steps").innerHTML = '<li><span>1</span><div><strong>Open the Render service</strong><code>Environment</code></div></li><li><span>2</span><div><strong>Set the server secrets</strong><code>OPENAI_API_KEY · APP_PASSWORD</code></div></li><li><span>3</span><div><strong>Save and redeploy</strong><code>Then sign in to Jarvis</code></div></li>';
}

async function loadStatus() {
  try {
    const response = await fetch("/api/status", { cache: "no-store" });
    const status = await response.json();
    updateSetupInstructions();
    authRequired = Boolean(status.authRequired);
    document.querySelector("#signout-button").hidden = !authRequired || !status.authenticated;
    if (authRequired && !status.authenticated) {
      if (!loginDialog.open) loginDialog.showModal();
    } else if (loginDialog.open) {
      loginDialog.close();
    }
    updateConnection(Boolean(status.connected), status.model);
  } catch {
    updateConnection(false);
    document.querySelector("#connection-label").textContent = "Start the local app";
  }
}

function showView(viewName) {
  if (!(viewName in views)) return;
  document.querySelectorAll(".view").forEach((view) => {
    const active = view.dataset.view === viewName;
    view.hidden = !active;
    view.classList.toggle("active", active);
  });
  document.querySelectorAll("[data-view-link]").forEach((link) => {
    const active = link.dataset.viewLink === viewName;
    link.classList.toggle("active", active);
    if (link.matches("button.nav-link")) {
      if (active) link.setAttribute("aria-current", "page");
      else link.removeAttribute("aria-current");
    }
  });
  document.querySelector("#page-title").textContent = views[viewName];
  sidebar.classList.remove("open");
}

function showToast(message) {
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  toastRegion.append(toast);
  window.setTimeout(() => toast.remove(), 4400);
}

function addActivity(title, detail, kind = "chat") {
  activities.unshift({ title, detail, kind, time: formatTime() });
  activities.splice(24);
  renderActivity();
}

function renderActivity() {
  const activityList = document.querySelector("#activity-list");
  activityList.replaceChildren();

  if (!activities.length) {
    const empty = document.createElement("div");
    empty.className = "activity-empty";
    empty.innerHTML = '<span class="activity-empty-icon"><svg><use href="#i-clock"/></svg></span><strong>No activity yet</strong><p>Messages and research will appear here as you use Jarvis.</p>';
    activityList.append(empty);
    return;
  }

  for (const item of activities) {
    const entry = document.createElement("div");
    entry.className = "activity-entry";
    const icon = item.kind === "research" ? "search" : "chat";
    entry.innerHTML = `<span class="activity-entry-icon"><svg><use href="#i-${icon}"/></svg></span><span class="activity-entry-copy"><strong></strong><small></small></span><time></time>`;
    entry.querySelector(".activity-entry-copy strong").textContent = item.title;
    entry.querySelector(".activity-entry-copy small").textContent = item.detail;
    entry.querySelector("time").textContent = item.time;
    activityList.append(entry);
  }
}

function updateReminderTimeInput() {
  const field = document.querySelector("#reminder-time");
  const now = new Date();
  now.setMinutes(now.getMinutes() + 1);
  now.setSeconds(0, 0);
  const localValue = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  field.min = localValue;
  if (!field.value) {
    now.setHours(now.getHours() + 1);
    field.value = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }
}

function renderReminders() {
  const list = document.querySelector("#reminder-list");
  list.replaceChildren();
  const sorted = [...reminders].sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));
  const upcoming = sorted.filter((item) => !item.fired);
  document.querySelector("#reminder-list-count").textContent = `${upcoming.length} reminder${upcoming.length === 1 ? "" : "s"}`;
  document.querySelector("#reminder-nav-count").textContent = String(upcoming.length);

  if (!sorted.length) {
    const empty = document.createElement("div");
    empty.className = "reminder-empty";
    empty.innerHTML = '<svg><use href="#i-clock"/></svg><strong>No reminders yet</strong><p>Add a reminder above. Jarvis will check it while this app stays open.</p>';
    list.append(empty);
  } else {
    for (const item of sorted) {
      const entry = document.createElement("div");
      entry.className = "reminder-entry";
      entry.innerHTML = `<span class="reminder-entry-icon"><svg><use href="#i-clock"/></svg></span><span class="reminder-entry-copy"><strong></strong><small></small></span><span class="reminder-entry-status${item.fired ? " done" : ""}">${item.fired ? "DONE" : "UPCOMING"}</span><button class="reminder-delete" type="button" aria-label="Delete reminder"><svg><use href="#i-close"/></svg></button>`;
      entry.querySelector(".reminder-entry-copy strong").textContent = item.title;
      entry.querySelector(".reminder-entry-copy small").textContent = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(item.dueAt));
      entry.querySelector(".reminder-delete").addEventListener("click", () => deleteReminder(item.id));
      list.append(entry);
    }
  }

  const next = upcoming[0];
  document.querySelector("#glance-reminder-title").textContent = next ? `${upcoming.length} upcoming reminder${upcoming.length === 1 ? "" : "s"}` : "A clean slate.";
  document.querySelector("#glance-reminder-copy").textContent = next
    ? `Next: ${next.title} · ${new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(next.dueAt))}.`
    : "No reminders yet. Add a local nudge and Jarvis will alert you while this app is open.";
  const notificationButton = document.querySelector("#enable-notifications span");
  const permission = "Notification" in window ? Notification.permission : "unsupported";
  notificationButton.textContent = permission === "granted" ? "Desktop notifications enabled" : permission === "denied" ? "Notifications blocked in browser settings" : "Enable desktop notifications";
  document.querySelector("#enable-notifications").disabled = permission === "granted" || permission === "denied" || permission === "unsupported";
  document.querySelector("#notification-permission-status").textContent = permission === "granted" ? "Allowed in this browser" : permission === "denied" ? "Blocked in browser settings" : permission === "unsupported" ? "Not supported by this browser" : "Not enabled";
}

function addReminder(title, dueAt) {
  const reminder = { id: crypto.randomUUID(), title, dueAt: new Date(dueAt).toISOString(), fired: false };
  reminders.push(reminder);
  saveReminders();
  renderReminders();
  addActivity("Reminder set", `${title} · ${formatTime(new Date(dueAt))}`);
  showToast("Reminder saved on this device. Jarvis will alert you while this app is open.");
}

function deleteReminder(id) {
  const reminder = reminders.find((item) => item.id === id);
  reminders = reminders.filter((item) => item.id !== id);
  saveReminders();
  renderReminders();
  if (reminder) addActivity("Reminder removed", reminder.title);
}

function checkDueReminders() {
  const now = Date.now();
  let changed = false;
  for (const item of reminders) {
    if (item.fired || new Date(item.dueAt).getTime() > now) continue;
    item.fired = true;
    changed = true;
    if ("Notification" in window && Notification.permission === "granted") {
      new Notification("Jarvis reminder", { body: item.title, tag: item.id });
    } else {
      showToast(`Reminder: ${item.title}`);
    }
    addActivity("Reminder due", item.title);
  }
  if (changed) {
    saveReminders();
    renderReminders();
  }
}

async function enableNotifications() {
  if (!("Notification" in window)) {
    showToast("This browser does not support desktop notifications.");
    renderReminders();
    return;
  }
  if (Notification.permission === "granted") return;
  if (Notification.permission === "denied") {
    showToast("Notifications are blocked in browser settings. You can still use in-app reminders.");
    return;
  }
  try {
    const permission = await Notification.requestPermission();
    renderReminders();
    showToast(permission === "granted" ? "Desktop notifications are enabled for Jarvis reminders." : "No change. In-app reminders still work while the app is open.");
  } catch {
    showToast("The browser did not grant notification permission. In-app reminders still work while Jarvis is open.");
  }
}

function setWebSearch(value, announce = false) {
  webSearchToggle.checked = value;
  permissionWebToggle.checked = value;
  const permissionStatus = document.querySelector("#web-permission-status");
  permissionStatus.classList.toggle("enabled-status", value);
  permissionStatus.innerHTML = value ? "<i></i> Allowed for this session" : "Turned off for this session";
  if (announce) showToast(value ? "Web research is available for this session." : "Web research is turned off for this session.");
}

function saveAnswer(content) {
  const date = new Date().toISOString().slice(0, 10);
  const blob = new Blob([content], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `jarvis-answer-${date}.md`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function speakResponse(content, button) {
  if (!("speechSynthesis" in window) || !("SpeechSynthesisUtterance" in window)) {
    showToast("Text-to-speech is not supported in this browser.");
    return;
  }
  if (window.speechSynthesis.speaking) {
    window.speechSynthesis.cancel();
    button.querySelector("span").textContent = "Read aloud";
    return;
  }
  const utterance = new SpeechSynthesisUtterance(content);
  utterance.lang = navigator.language || "en-US";
  utterance.onend = () => { button.querySelector("span").textContent = "Read aloud"; };
  utterance.onerror = () => { button.querySelector("span").textContent = "Read aloud"; };
  button.querySelector("span").textContent = "Stop reading";
  window.speechSynthesis.speak(utterance);
}

const acceptedExtensions = new Set(["pdf", "doc", "docx", "ppt", "pptx", "xls", "xlsx", "csv", "tsv", "txt", "md", "json", "js", "py", "html", "css", "png", "jpg", "jpeg", "webp", "gif"]);
const fallbackMimeTypes = {
  pdf: "application/pdf", doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  csv: "text/csv", tsv: "text/tsv", txt: "text/plain", md: "text/markdown", json: "application/json", js: "text/javascript",
  py: "text/x-python", html: "text/html", css: "text/css", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif",
};

function humanFileSize(bytes) {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderPendingFiles() {
  const list = document.querySelector("#attachment-list");
  list.replaceChildren();
  list.hidden = pendingFiles.length === 0;
  for (const file of pendingFiles) {
    const chip = document.createElement("div");
    chip.className = "attachment-chip";
    chip.innerHTML = '<svg><use href="#i-file"/></svg><span></span><small></small><button type="button" aria-label="Remove attachment"><svg><use href="#i-close"/></svg></button>';
    chip.querySelector("span").textContent = file.name;
    chip.querySelector("small").textContent = humanFileSize(file.size);
    chip.querySelector("button").addEventListener("click", () => {
      const index = pendingFiles.indexOf(file);
      if (index >= 0) pendingFiles.splice(index, 1);
      renderPendingFiles();
    });
    list.append(chip);
  }
}

function fileToPayload(file) {
  return file.arrayBuffer().then((buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
    }
    const extension = file.name.split(".").pop().toLowerCase();
    return { name: file.name, mimeType: file.type || fallbackMimeTypes[extension] || "application/octet-stream", base64: btoa(binary) };
  });
}

function appendMessage(role, content, options = {}) {
  const article = document.createElement("article");
  article.className = `message ${role === "user" ? "user-message" : "assistant-message"}`;
  const avatar = document.createElement("div");
  avatar.className = "message-avatar";
  avatar.innerHTML = role === "user" ? "A" : '<span class="mini-orb"></span>';

  const body = document.createElement("div");
  body.className = "message-body";
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const name = document.createElement("strong");
  name.textContent = role === "user" ? "You" : "Jarvis";
  const time = document.createElement("span");
  time.textContent = formatTime();
  meta.append(name, time);

  const paragraph = document.createElement("p");
  paragraph.innerHTML = renderText(content);
  body.append(meta, paragraph);

  if (role === "user" && options.attachments?.length) {
    const attachmentRow = document.createElement("div");
    attachmentRow.className = "message-sources";
    for (const item of options.attachments) {
      const chip = document.createElement("span");
      chip.className = "attachment-chip message-attachment-chip";
      chip.innerHTML = '<svg><use href="#i-file"/></svg><span></span>';
      chip.querySelector("span").textContent = item.name;
      attachmentRow.append(chip);
    }
    body.append(attachmentRow);
  }

  const citations = (options.citations || []).filter((citation) => {
    try { return ["http:", "https:"].includes(new URL(citation.url).protocol); }
    catch { return false; }
  });
  if (role === "assistant" && citations.length) {
    const sourceList = document.createElement("div");
    sourceList.className = "message-sources";
    const unique = [...new Map(citations.map((citation) => [citation.url, citation])).values()];
    for (const citation of unique) {
      const link = document.createElement("a");
      link.href = citation.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.title = citation.url;
      link.innerHTML = '<svg><use href="#i-globe"/></svg><span></span>';
      link.querySelector("span").textContent = citation.title || new URL(citation.url).hostname;
      sourceList.append(link);
    }
    body.append(sourceList);
  }

  if (role === "assistant" && options.setupNeeded) {
    const button = document.createElement("button");
    button.className = "text-button message-setup-button";
    button.type = "button";
    button.textContent = "Open setup";
    button.addEventListener("click", openSetup);
    body.append(button);
  }

  if (role === "assistant" && options.files?.length) {
    const downloads = document.createElement("div");
    downloads.className = "message-downloads";
    for (const file of options.files) {
      if (typeof file.url !== "string" || !file.url.startsWith("/api/container-files/")) continue;
      const link = document.createElement("a");
      link.href = file.url;
      link.download = file.filename || "jarvis-output";
      link.innerHTML = '<svg><use href="#i-download"/></svg><span></span>';
      link.querySelector("span").textContent = file.filename || "Download file";
      downloads.append(link);
    }
    if (downloads.childElementCount) body.append(downloads);
  }

  if (role === "assistant" && options.images?.length) {
    const gallery = document.createElement("div");
    gallery.className = "message-images";
    for (const item of options.images) {
      if (!item || !["image/png", "image/jpeg", "image/webp"].includes(item.mimeType) || typeof item.base64 !== "string" || !/^[A-Za-z0-9+/]*={0,2}$/.test(item.base64)) continue;
      const dataUrl = `data:${item.mimeType};base64,${item.base64}`;
      const figure = document.createElement("figure");
      const image = document.createElement("img");
      image.src = dataUrl;
      image.alt = "Image generated by Jarvis";
      image.loading = "lazy";
      const download = document.createElement("a");
      download.href = dataUrl;
      download.download = `jarvis-image.${item.mimeType === "image/jpeg" ? "jpg" : item.mimeType.split("/")[1]}`;
      download.textContent = "Download image";
      figure.append(image, download);
      gallery.append(figure);
    }
    if (gallery.childElementCount) body.append(gallery);
  }

  if (role === "assistant" && !options.setupNeeded) {
    const actions = document.createElement("div");
    actions.className = "message-actions";
    const readAloud = document.createElement("button");
    readAloud.type = "button";
    readAloud.className = "message-action-button";
    readAloud.innerHTML = '<svg><use href="#i-mic"/></svg><span>Read aloud</span>';
    readAloud.addEventListener("click", () => speakResponse(content, readAloud));
    const downloadAnswer = document.createElement("button");
    downloadAnswer.type = "button";
    downloadAnswer.className = "message-action-button";
    downloadAnswer.innerHTML = '<svg><use href="#i-download"/></svg><span>Save answer</span>';
    downloadAnswer.addEventListener("click", () => saveAnswer(content));
    actions.append(readAloud, downloadAnswer);
    body.append(actions);
  }

  article.append(avatar, body);
  conversation.append(article);
  conversation.scrollTop = conversation.scrollHeight;
  return article;
}

function appendTyping() {
  const article = document.createElement("article");
  article.className = "message assistant-message typing-message";
  article.innerHTML = '<div class="message-avatar"><span class="mini-orb"></span></div><div class="message-body"><div class="message-meta"><strong>Jarvis</strong><span>working on it</span></div><div class="typing-indicator" aria-label="Jarvis is responding"><span></span><span></span><span></span></div></div>';
  conversation.append(article);
  conversation.scrollTop = conversation.scrollHeight;
  return article;
}

function isResearchRequest(text) {
  return /\b(research|look up|search the web|latest|current|today|this week|recent|verify|sources|cite|news|price|weather|who is|what happened)\b/i.test(text);
}

function mayContainSensitiveData(text) {
  const hasEmail = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text);
  const hasNationalId = /\b\d{3}-\d{2}-\d{4}\b/.test(text);
  const hasSecret = /\bsk-[A-Za-z0-9_-]{20,}\b/i.test(text) || /\b(?:api[_-]?key|password|passcode|private key|secret key)\b/i.test(text);
  const digitsOnly = text.replace(/[^0-9]/g, "");
  const hasPaymentCard = digitsOnly.length >= 13 && digitsOnly.length <= 19 && luhnValid(digitsOnly);
  const hasFormattedPhone = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{3,4}/.test(text);
  return hasEmail || hasNationalId || hasSecret || hasPaymentCard || hasFormattedPhone;
}

function luhnValid(value) {
  let sum = 0;
  let doubleDigit = false;
  for (let index = value.length - 1; index >= 0; index -= 1) {
    let digit = Number(value[index]);
    if (doubleDigit) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    doubleDigit = !doubleDigit;
  }
  return sum > 0 && sum % 10 === 0;
}

async function sendMessage(text, sensitiveApproved = false) {
  const fileCount = pendingFiles.length;
  const content = text.trim() || (fileCount ? "Please inspect the attached file(s) and summarize what is useful." : "");
  if (!content || isSending) return;
  if (!sensitiveApproved && (fileCount > 0 || mayContainSensitiveData(content))) {
    pendingSensitiveMessage = content;
    const attachmentSummary = pendingFiles.length ? `\n\nFiles to send:\n${pendingFiles.map((file) => `• ${file.name}`).join("\n")}` : "";
    document.querySelector("#sensitive-preview").textContent = `${content}${attachmentSummary}`;
    sensitiveDialog.showModal();
    return;
  }
  showView("overview");
  const filesToSend = pendingFiles.splice(0);
  renderPendingFiles();
  messages.push({ role: "user", content });
  appendMessage("user", content, { attachments: filesToSend });
  const activityTitle = filesToSend.length ? "Files sent for analysis" : isResearchRequest(content) && webSearchToggle.checked ? "Web research requested" : "Message sent";
  addActivity(activityTitle, content.length > 78 ? `${content.slice(0, 75)}…` : content, isResearchRequest(content) ? "research" : "chat");
  messageInput.value = "";
  messageInput.rows = 1;
  isSending = true;
  sendButton.disabled = true;
  document.querySelector("#assistant-subtitle").textContent = "Putting together an answer";
  const typing = appendTyping();

  try {
    const attachments = await Promise.all(filesToSend.map(fileToPayload));
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        messages,
        attachments,
        webSearch: webSearchToggle.checked,
        pythonAnalysis: document.querySelector("#python-analysis-toggle").checked,
        imageGeneration: document.querySelector("#image-generation-toggle").checked,
      }),
    });
    const result = await response.json().catch(() => ({}));
    typing.remove();

    if (!response.ok) {
      const errorText = result.error || "The request could not be completed. Check the local app and try again.";
      appendMessage("assistant", errorText, { setupNeeded: result.code === "missing_api_key" });
      document.querySelector("#assistant-subtitle").textContent = connection.connected ? "Ready when you are" : "Connect your AI key to begin";
      addActivity("Connection needed", "No answer was generated. Review local setup.");
      return;
    }

    messages.push({ role: "assistant", content: result.text });
    appendMessage("assistant", result.text, { citations: result.citations, files: result.files, images: result.images });
    document.querySelector("#assistant-subtitle").textContent = "Ready when you are";
    if (result.citations?.length) addActivity("Research completed", `${result.citations.length} source${result.citations.length === 1 ? "" : "s"} cited`, "research");
    else if (result.images?.length) addActivity("Image created", "Your generated image is in the conversation.");
    else addActivity("Response ready", "Your answer is in the conversation.");
  } catch {
    typing.remove();
    appendMessage("assistant", "Jarvis could not reach the local assistant service. Make sure the app is running, then try again.");
    document.querySelector("#assistant-subtitle").textContent = "Connection unavailable";
  } finally {
    isSending = false;
    sendButton.disabled = false;
    messageInput.focus();
  }
}

function openSetup() {
  if (!setupDialog.open) setupDialog.showModal();
}

function newConversation() {
  if (isSending) {
    showToast("Wait for the current response to finish before starting a new conversation.");
    return;
  }
  messages.length = 0;
  activities.length = 0;
  const welcomeMessage = conversation.querySelector(".welcome-message");
  conversation.replaceChildren(welcomeMessage);
  welcomeMessage.querySelector(".message-meta span").textContent = "just now";
  welcomeMessage.querySelector(".message-body p").textContent = connection.connected
    ? "I’m here for research, clear answers, and a good next step. I’ll keep outside actions behind an explicit approval."
    : "I’m here for research, clear answers, and a good next step. Connect your AI key to begin. I’ll keep outside actions behind an explicit approval.";
  welcomeMessage.querySelector(".welcome-capabilities").hidden = !connection.connected;
  renderActivity();
  document.querySelector("#session-caption").textContent = "Your conversation with Jarvis";
  showView("overview");
  messageInput.focus();
  showToast("Started a fresh session. Previous messages are cleared.");
}

async function signIn(password) {
  const errorMessage = document.querySelector("#login-error");
  errorMessage.hidden = true;
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      errorMessage.textContent = result.error || "Sign-in did not succeed.";
      errorMessage.hidden = false;
      return;
    }
    document.querySelector("#login-password").value = "";
    await loadStatus();
    messageInput.focus();
  } catch {
    errorMessage.textContent = "Jarvis could not reach the sign-in service.";
    errorMessage.hidden = false;
  }
}

function startVoiceDictation() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showToast("Voice dictation is not supported in this browser. You can still type or paste a message.");
    return;
  }
  if (speechRecognition) {
    speechRecognition.stop();
    return;
  }
  const recognition = new Recognition();
  recognition.lang = navigator.language || "en-US";
  recognition.interimResults = false;
  recognition.continuous = false;
  speechRecognition = recognition;
  const button = document.querySelector("#voice-button");
  button.classList.add("listening");
  button.setAttribute("aria-label", "Stop voice dictation");
  recognition.onresult = (event) => {
    const transcript = event.results?.[0]?.[0]?.transcript || "";
    if (transcript) {
      messageInput.value = `${messageInput.value.trim()}${messageInput.value.trim() ? " " : ""}${transcript}`;
      messageInput.dispatchEvent(new Event("input"));
      messageInput.focus();
    }
  };
  recognition.onerror = (event) => {
    showToast(event.error === "not-allowed" ? "Microphone permission was not granted. You can keep typing instead." : "Voice dictation stopped. You can try again or type your message.");
  };
  recognition.onend = () => {
    speechRecognition = null;
    button.classList.remove("listening");
    button.setAttribute("aria-label", "Dictate with your microphone");
  };
  try { recognition.start(); }
  catch {
    speechRecognition = null;
    button.classList.remove("listening");
    showToast("The browser could not start voice dictation.");
  }
}

document.querySelectorAll("[data-view-link]").forEach((link) => {
  link.addEventListener("click", () => showView(link.dataset.viewLink));
});

document.querySelectorAll("[data-open-setup]").forEach((button) => button.addEventListener("click", openSetup));
document.querySelectorAll("[data-new-chat]").forEach((button) => button.addEventListener("click", newConversation));
document.querySelectorAll("[data-enable-notifications]").forEach((button) => button.addEventListener("click", enableNotifications));
document.querySelector("#close-setup").addEventListener("click", () => setupDialog.close());
document.querySelector("#done-setup").addEventListener("click", () => setupDialog.close());
document.querySelector("#edit-sensitive").addEventListener("click", () => {
  messageInput.value = pendingSensitiveMessage;
  messageInput.dispatchEvent(new Event("input"));
  pendingSensitiveMessage = "";
  sensitiveDialog.close();
  messageInput.focus();
});
document.querySelector("#confirm-sensitive").addEventListener("click", () => {
  const message = pendingSensitiveMessage;
  pendingSensitiveMessage = "";
  sensitiveDialog.close();
  sendMessage(message, true);
});
loginDialog.addEventListener("cancel", (event) => {
  if (authRequired) event.preventDefault();
});
document.querySelector("#login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  signIn(document.querySelector("#login-password").value);
});
document.querySelector("#signout-button").addEventListener("click", async () => {
  try { await fetch("/api/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }); }
  catch { /* The page will still return to the sign-in prompt locally. */ }
  await loadStatus();
});
document.querySelector("#menu-button").addEventListener("click", () => sidebar.classList.toggle("open"));
document.addEventListener("click", (event) => {
  if (sidebar.classList.contains("open") && !sidebar.contains(event.target) && !event.target.closest("#menu-button")) sidebar.classList.remove("open");
});

document.querySelectorAll(".suggestion-card").forEach((card) => {
  card.addEventListener("click", () => sendMessage(card.dataset.prompt || ""));
});

composer.addEventListener("submit", (event) => {
  event.preventDefault();
  sendMessage(messageInput.value);
});

messageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();
    composer.requestSubmit();
  }
});

messageInput.addEventListener("input", () => {
  messageInput.rows = 1;
  const lineHeight = Number.parseFloat(getComputedStyle(messageInput).lineHeight) || 18;
  messageInput.rows = Math.min(6, Math.max(1, Math.ceil(messageInput.scrollHeight / lineHeight)));
});

webSearchToggle.addEventListener("change", () => setWebSearch(webSearchToggle.checked, true));
permissionWebToggle.addEventListener("change", () => setWebSearch(permissionWebToggle.checked, true));
document.querySelector("#enable-notifications").addEventListener("click", enableNotifications);
document.querySelector("#attach-button").addEventListener("click", () => document.querySelector("#file-input").click());
document.querySelector("#file-input").addEventListener("change", (event) => {
  const chosen = [...(event.target.files || [])];
  event.target.value = "";
  for (const file of chosen) {
    const extension = file.name.split(".").pop().toLowerCase();
    if (!acceptedExtensions.has(extension)) {
      showToast(`${file.name} is not a supported file type.`);
      continue;
    }
    if (pendingFiles.length >= 4) {
      showToast("Attach up to four files per message.");
      break;
    }
    const total = [...pendingFiles, file].reduce((sum, item) => sum + item.size, 0);
    if (total > 12 * 1024 * 1024) {
      showToast("Keep the total attachment size under 12 MB.");
      continue;
    }
    pendingFiles.push(file);
  }
  renderPendingFiles();
  if (pendingFiles.length) messageInput.focus();
});
document.querySelector("#voice-button").addEventListener("click", startVoiceDictation);

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  document.querySelector("#install-button").hidden = false;
});
document.querySelector("#install-button").addEventListener("click", async () => {
  if (!installPrompt) {
    showToast("Open your browser menu and choose Install Jarvis or Add to Home Screen.");
    return;
  }
  await installPrompt.prompt();
  installPrompt = null;
  document.querySelector("#install-button").hidden = true;
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  document.querySelector("#install-button").hidden = true;
  showToast("Jarvis has been installed on this device.");
});

document.querySelector("#reminder-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const titleField = document.querySelector("#reminder-title");
  const timeField = document.querySelector("#reminder-time");
  const title = titleField.value.trim();
  const dueAt = new Date(timeField.value);
  if (!title || !timeField.value || !Number.isFinite(dueAt.getTime())) return;
  if (dueAt.getTime() <= Date.now()) {
    showToast("Choose a time in the future for this reminder.");
    return;
  }
  addReminder(title, dueAt);
  titleField.value = "";
  updateReminderTimeInput();
});

updateClock();
window.setInterval(updateClock, 30_000);
updateReminderTimeInput();
renderReminders();
window.setInterval(checkDueReminders, 10_000);
loadStatus();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

