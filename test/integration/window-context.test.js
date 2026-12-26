const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("cursor-leader window status", () => {
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("status-bar");
    await lumine.packages.activatePackage("cursor-leader");
  });
  afterEach(async () => {
    await lumine.workspace.discardEditorWindows();
  });
  it("creates controls in future windows and removes only that package's controls on unload", async () => {
    const main = lumine.workspace.getMainWindow();
    const extra = await lumine.workspace.openEditorWindow({ show: false });
    assert.notEqual(main.getElement().querySelector(".cursor-leader-status"), null);
    const element = extra.getElement().querySelector(".cursor-leader-status");
    assert.notEqual(element, null);
    assert.equal(element.ownerDocument, extra.getDocument());
    await lumine.packages.deactivatePackage("cursor-leader");
    for (const window of lumine.workspace.getWindows())
      assert.equal(window.getElement().querySelector(".cursor-leader-status"), null);
    assert.notEqual(extra.getElement().querySelector("status-bar"), null);
  });
});
