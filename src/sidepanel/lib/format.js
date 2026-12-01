export function isSupportedCareersUrl(url) {
  try {
    const parsedUrl = new URL(url);
    return (
      parsedUrl.origin === "https://jobs.apple.com" ||
      (parsedUrl.origin === "https://www.apple.com" && /^\/careers(?:\/|$)/i.test(parsedUrl.pathname))
    );
  } catch (_error) {
    return false;
  }
}

export function cleanJobTitle(title) {
  return (title || "Untitled job")
    .replace(/\s+-\s+Jobs\s+-\s+Careers at Apple\.?$/i, "")
    .replace(/\s+-\s+Careers at Apple\.?$/i, "")
    .replace(/\s*[>›»]\s*$/u, "")
    .trim();
}

export function formatRelativeTime(timestamp) {
  if (!timestamp) {
    return "";
  }

  const elapsedMs = Date.now() - new Date(timestamp).getTime();
  const elapsedSeconds = Math.max(0, Math.round(elapsedMs / 1000));

  if (elapsedSeconds < 60) {
    return "just now";
  }

  const elapsedMinutes = Math.round(elapsedSeconds / 60);
  if (elapsedMinutes < 60) {
    return `${elapsedMinutes} minute${elapsedMinutes === 1 ? "" : "s"} ago`;
  }

  const elapsedHours = Math.round(elapsedMinutes / 60);
  return `${elapsedHours} hour${elapsedHours === 1 ? "" : "s"} ago`;
}

export async function getActiveTab() {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  return tab;
}

export async function openSubmissionsForReview() {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error("Open a browser tab before reviewing Apple submissions.");
  const result = await chrome.runtime.sendMessage({ type: "APPLE_CAREERS_OPEN_SUBMISSIONS_FOR_REVIEW", tabId: tab.id });
  if (!result?.ok || !Number.isInteger(result.data?.id)) throw new Error(result?.error || "Could not open your active submissions.");
  return result.data;
}

export async function sendMessageWithFallback(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (_error) {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["lib/appleApplicationSafety.js", "lib/appleWithdrawalSafety.js", "content.js"]
    });

    return chrome.tabs.sendMessage(tabId, message);
  }
}
