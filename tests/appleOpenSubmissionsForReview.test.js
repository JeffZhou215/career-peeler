const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createBackgroundHarness, createContentHarness } = require("./helpers/appleWorkflowHarness.cjs");

const rolesUrl = "https://jobs.apple.com/app/en-us/profile/roles";
const searchUrl = "https://jobs.apple.com/en-us/search";
const panelUrl = "chrome-extension://rolebeam/sidepanel.html";
const tab = (id, windowId, url) => ({ id, windowId, url, status: "complete" });
const activePage = { accountVerified: true, withdrawalConfirmationOpen: false,
  inventoryState: "confirmed_empty", roles: [], pageIndex: 1, pageCount: 1 };

async function openFromPanel(harness, sourceTabId) {
  await harness.ready;
  harness.sandbox.chrome.runtime.getURL = path => `chrome-extension://rolebeam/${path}`;
  return harness.sandbox.dispatch({ type: "APPLE_CAREERS_OPEN_SUBMISSIONS_FOR_REVIEW", tabId: sourceTabId },
    { url: panelUrl });
}

test("weakest-match review activates a verified Active submissions tab in the source window", async () => {
  const tabs = [tab(1, 7, searchUrl), tab(2, 9, rolesUrl), tab(3, 7, rolesUrl), tab(4, 7, rolesUrl)];
  const probes = [];
  const h = createBackgroundHarness(tabs, { sendMessage: async (id, message) => {
    probes.push([id, message.type]);
    return { ok: true, data: { ...activePage, withdrawalConfirmationOpen: id === 3 } };
  } });
  const response = await openFromPanel(h, 1);
  assert.equal(response.ok, true);
  assert.equal(response.data.id, 4);
  assert.deepEqual(probes, [[3, "APPLE_CAREERS_GET_SUBMITTED_HISTORY_PAGE"], [4, "APPLE_CAREERS_GET_SUBMITTED_HISTORY_PAGE"]]);
  assert.deepEqual(h.calls.updated, [{ id: 4, active: true }]);
  assert.equal(h.calls.created.length, 0);
});

test("weakest-match review opens Active submissions in its own window when other windows already have the page", async () => {
  const tabs = [tab(1, 7, searchUrl), tab(2, 9, rolesUrl)];
  const opened = [];
  const h = createBackgroundHarness(tabs, { sendMessage: async (id, message) => {
    opened.push([id, message.type]);
    return { ok: true };
  } });
  const response = await openFromPanel(h, 1);
  assert.equal(response.ok, true);
  assert.deepEqual(h.calls.created, [{ windowId: 7, active: true, url: rolesUrl }]);
  assert.equal(response.data.id, 3);
  assert.deepEqual(opened, [[3, "APPLE_CAREERS_OPEN_ACTIVE_SUBMISSIONS"]]);
});

test("weakest-match review reports an Apple sign-in redirect before messaging or injecting into that tab", async () => {
  const h = createBackgroundHarness([tab(1, 7, searchUrl)]);
  const create = h.sandbox.chrome.tabs.create;
  h.sandbox.chrome.tabs.create = async properties => {
    const created = await create(properties);
    h.tabs.find(item => item.id === created.id).url = "https://idmsa.apple.com/appleauth/auth/signin";
    return created;
  };
  const response = await openFromPanel(h, 1);
  assert.equal(response.ok, false);
  assert.match(response.error, /sign in to Apple Careers/i);
  assert.equal(h.calls.messages.length, 0);
  assert.equal(h.calls.injected.length, 0);
});

test("weakest-match review returns an in-page sign-in error when the roles URL remains visible", async () => {
  const h = createBackgroundHarness([tab(1, 7, searchUrl)], {
    sendMessage: async () => ({ ok: false, error: "Sign in to your Apple account to view Active submissions." })
  });
  const response = await openFromPanel(h, 1);
  assert.equal(response.ok, false);
  assert.match(response.error, /sign in to your Apple account/i);
  assert.equal(h.calls.messages.length, 1);
});

test("the panel's Active submissions action waits for settled inventory and refuses a pre-existing withdrawal dialog", async () => {
  for (const dialogOpen of [false, true]) {
    const content = createContentHarness({ url: rolesUrl });
    content.document.body.innerText = "Your active submitted roles";
    let reads = 0;
    content.collectCurrentAppleSubmittedHistoryPage = () => {
      if (++reads === 1) throw new Error("Apple is still loading");
      return { ...activePage, withdrawalConfirmationOpen: dialogOpen };
    };
    const response = await content.dispatch({ type: "APPLE_CAREERS_OPEN_ACTIVE_SUBMISSIONS" });
    assert.ok(reads >= 4);
    assert.equal(response.ok, !dialogOpen);
    if (dialogOpen) assert.match(response.error, /close the open Apple withdrawal dialog/i);
  }
});
