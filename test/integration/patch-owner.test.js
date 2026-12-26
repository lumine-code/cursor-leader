const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const windowService = require("../helpers/window-service");
describe("Cursor Leader editor patch ownership", () => {
  let main, editor, cleanups, bar;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    cleanups = [];
  });
  afterEach(async () => {
    cleanups.forEach((cleanup) => cleanup());
    await lumine.packages.deactivatePackage("cursor-leader");
    editor?.destroy();
    bar?.destroy();
  });

  it("does not patch a new editor from a copied retired registry observer", async () => {
    const earlier = lumine.textEditors.observe(() => main?.deactivate());
    cleanups.push(() => earlier.dispose());
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    editor = await lumine.workspace.open();
    assert.equal(Object.hasOwn(editor, "getCursors"), false);
    assert.equal(Object.hasOwn(editor, "cursorPower"), false);
    assert.equal(main.editorStates.size, 0);
  });

  it("does not call removed helpers from a copied cursor-change callback", async () => {
    editor = await lumine.workspace.open();
    editor.setText("abcd");
    const earlier = editor.onDidAddCursor(() => main.deactivate());
    cleanups.push(() => earlier.dispose());
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    let error;
    try {
      editor.addCursorAtBufferPosition([0, 2]);
    } catch (value) {
      error = value;
    }
    assert.equal(error, undefined);
    assert.equal(Object.hasOwn(editor, "cursorIndex"), false);
    assert.equal(Object.hasOwn(editor, "cursorHighlight"), false);
  });

  it("preserves a newer activation created during real status tile cleanup", async (t) => {
    editor = await lumine.workspace.open();
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    await lumine.packages.activatePackage("status-bar");
    const StatusBarView =
      lumine.packages.getActivePackage("status-bar").mainModule.statusBar.constructor;
    bar = new StatusBarView();
    const lease = main.consumeStatusBar(windowService(bar));
    cleanups.push(() => lease.dispose());
    const tile = bar
      .getRightTiles()
      .find((value) => value.getItem().matches?.(".cursor-leader-status"));
    const destroy = tile.destroy.bind(tile);
    t.mock.method(tile, "destroy", () => {
      main.activate();
      main.powerGlobal();
      const currentLease = main.consumeStatusBar(windowService(bar));
      cleanups.push(() => currentLease.dispose());
      destroy();
    });
    main.deactivate();
    assert.equal(main.editorStates.has(editor), true);
    assert.equal(editor.cursorPower, true);
    assert.deepEqual(editor.getCursors(), [editor.cursors.at(-1)]);
  });

  it("keeps another owner's wrapper and lets its retired delegate use the original method", async () => {
    editor = await lumine.workspace.open();
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    const delegate = editor.getLastCursor;
    const wrapper = function () {
      return delegate.call(this);
    };
    editor.getLastCursor = wrapper;
    await lumine.packages.deactivatePackage("cursor-leader");
    assert.equal(editor.getLastCursor, wrapper);
    assert.equal(wrapper.call(editor), editor.cursors.at(-1));
    delete editor.getLastCursor;
  });

  it("does not navigate an old editor when a non-text pane owns the menu command", async () => {
    editor = await lumine.workspace.open();
    editor.setText("abcd");
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    editor.addCursorAtBufferPosition([0, 2]);
    const item = {
      canCopy: () => false,
      getTitle: () => "Owned non-text surface",
      element: document.createElement("div"),
    };
    lumine.workspace.getActivePane().activateItem(item);
    assert.equal(lumine.workspace.getActiveTextEditor(), undefined);
    const before = editor.cursorIndex;
    lumine.commands.dispatch(lumine.workspace.getElement(), "cursor-leader:previous");
    assert.equal(editor.cursorIndex, before);
    lumine.workspace.getActivePane().destroyItem(item);
  });
});
