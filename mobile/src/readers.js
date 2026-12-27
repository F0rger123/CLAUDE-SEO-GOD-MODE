/**
 * Runs inside the ChatGPT page the app opens (native.js injects it), so it must stay self-contained (no imports).
 * Waits for the newest answer to finish (no stop button, text unchanged for 3 seconds), then returns its text and
 * links. It only reads the page; if ChatGPT asks you to log in or verify, you do that in the window.
 */
export async function readChat(q = null) {
  if (window.__sgmChat) return { kind: "wait" };
  window.__sgmChat = true;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let last = "", same = 0, retries = 0;
  const plain = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
  try {
    for (let i = 0; i < 150; i++) {
      await sleep(1000);
      // The question didn't go in from the address (a hidden window can drop it): type it in and send it, once.
      if (q && i === 5 && !document.querySelector('[data-message-author-role="user"], [data-message-role="user"]')) {
        const box = document.querySelector("#prompt-textarea, [contenteditable='true'], textarea");
        if (box) {
          box.focus();
          if (box.tagName === "TEXTAREA") { box.value = q; box.dispatchEvent(new Event("input", { bubbles: true })); } else document.execCommand("insertText", false, q);
          await sleep(600);
          (document.querySelector('[data-testid="send-button"], button[aria-label="Send message"], button[aria-label="Send prompt"]'))?.click();
          last = ""; same = 0;
          continue;
        }
      }
      // ChatGPT's own hiccup ("Chat stopped unexpectedly", "Something went wrong"): press its Retry button, twice at most.
      if (retries < 2 && /stopped unexpectedly|something went wrong|error generating/i.test(document.body.innerText || "")) {
        const retry = [...document.querySelectorAll("button")].find((b) => /^(retry|regenerate|try again)$/i.test((b.innerText || b.getAttribute("aria-label") || "").trim()));
        if (retry) { retry.click(); retries++; same = 0; last = ""; await sleep(2000); continue; }
      }
      // Still the page of the question before: its answer isn't this one's. Wait for the new page.
      const asked = [...document.querySelectorAll('[data-message-author-role="user"], [data-message-role="user"]')].pop();
      if (q && asked && !plain(asked.innerText).includes(plain(q).slice(0, 60))) { last = ""; same = 0; continue; }
      // The signed-in page marks answers data-message-author-role; the signed-out phone page data-message-role.
      const msgs = document.querySelectorAll('[data-message-author-role="assistant"], [data-message-role="assistant"]');
      const m = msgs[msgs.length - 1];
      const body = m?.querySelector("[data-assistant-markdown-root]") || m;
      const text = (body?.innerText || "").trim();
      const busy = !!document.querySelector('[data-testid="stop-button"], button[aria-label^="Stop"]') || m?.getAttribute("data-message-complete") === "false" || m?.querySelector('[aria-busy="true"]');
      if (text && text === last && !busy) {
        if (++same >= 3) return { kind: "chat", text: text.slice(0, 8000), links: [...m.querySelectorAll("a[href]")].map((a) => a.href).slice(0, 40) };
      } else same = 0;
      last = text;
    }
    return { kind: "wait" };
  } finally { window.__sgmChat = false; }
}
