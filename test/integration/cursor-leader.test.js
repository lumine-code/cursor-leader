const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("cursor-leader", () => {
  const patchedProperties = [
    "cursorIndex",
    "cursorPower",
    "cursorDecoration",
    "getSuperCursor",
    "getCursors",
    "getLastCursor",
    "getSuperSelection",
    "getSelections",
    "getLastSelection",
    "cursorHighlight",
  ];
  let workspaceElement, editor, editorElement, mainModule;

  beforeEach(async () => {
    workspaceElement = lumine.views.getView(lumine.workspace);
    globalThis.attachToDOM(workspaceElement);
    const pack = await lumine.packages.activatePackage("cursor-leader");
    mainModule = pack.mainModule;
    editor = await lumine.workspace.open();
    editorElement = lumine.views.getView(editor);
    editor.setText("aaa\nbbb\nccc\nddd\n");
  });

  function dispatch(command) {
    lumine.commands.dispatch(editorElement, command);
  }

  function placeCursors(rows) {
    editor.setCursorBufferPosition([rows[0], 0]);
    for (const row of rows.slice(1)) {
      editor.addCursorAtBufferPosition([row, 0]);
    }
  }

  function highlightsFor(targetEditor) {
    return targetEditor
      .getDecorations({ type: "cursor" })
      .filter((decoration) => decoration.getProperties().class === "cursor-leader-highlight");
  }

  function ownDescriptorsFor(targetEditor) {
    return new Map(
      patchedProperties.map((property) => [
        property,
        Object.getOwnPropertyDescriptor(targetEditor, property),
      ]),
    );
  }

  function expectOwnDescriptors(targetEditor, descriptors) {
    for (const [property, descriptor] of descriptors) {
      assert.deepEqual(Object.getOwnPropertyDescriptor(targetEditor, property), descriptor);
    }
  }

  it("patches observed editors with leader helpers", () => {
    assert.equal(typeof editor.getSuperCursor, "function");
    assert.equal(typeof editor.getSuperSelection, "function");
    assert.equal(editor.cursorIndex, 0);
    assert.equal(editor.cursorPower, false);
  });

  it("unpatches after the last registration and watches a re-added editor only once", (t) => {
    const detached = lumine.workspace.buildTextEditor();
    const originalDescriptors = ownDescriptorsFor(detached);
    let firstRegistration;
    let secondRegistration;
    let reRegistration;

    try {
      firstRegistration = lumine.textEditors.add(detached, { role: "fragment" });
      const patchedGetCursors = detached.getCursors;
      secondRegistration = lumine.textEditors.add(detached, { role: "fragment" });

      assert.equal(detached.getCursors, patchedGetCursors);
      firstRegistration.dispose();
      assert.equal(detached.getCursors, patchedGetCursors);

      secondRegistration.dispose();
      expectOwnDescriptors(detached, originalDescriptors);

      reRegistration = lumine.textEditors.add(detached, { role: "fragment" });
      const highlightDescriptor = Object.getOwnPropertyDescriptor(detached, "cursorHighlight");
      const highlight = t.mock.method(detached, "cursorHighlight");
      detached.setText("one\ntwo");
      detached.setCursorBufferPosition([0, 0]);
      detached.addCursorAtBufferPosition([1, 0]);

      assert.equal(highlight.mock.callCount(), 1);
      assert.equal(highlightsFor(detached).length, 1);

      // Restore the package-owned method before checking its restoration;
      // teardown must preserve a different function installed by another owner.
      Object.defineProperty(detached, "cursorHighlight", highlightDescriptor);
      reRegistration.dispose();
      expectOwnDescriptors(detached, originalDescriptors);
      assert.equal(highlightsFor(detached).length, 0);
      assert.doesNotThrow(() => detached.addCursorAtBufferPosition([0, 1]));
    } finally {
      firstRegistration?.dispose();
      secondRegistration?.dispose();
      reRegistration?.dispose();
      detached.destroy();
    }
  });

  it("restores registered and unregistered editors when deactivated", async () => {
    const detached = lumine.workspace.buildTextEditor();
    const detachedDescriptors = ownDescriptorsFor(detached);
    mainModule.update(detached);
    detached.setText("one\ntwo");
    detached.addCursorAtBufferPosition([1, 0]);

    placeCursors([0, 1]);
    dispatch("cursor-leader:power-editor");
    assert.equal(editorElement.classList.contains("cursor-leader"), true);
    assert.equal(highlightsFor(editor).length, 1);
    assert.equal(highlightsFor(detached).length, 1);

    await lumine.packages.deactivatePackage("cursor-leader");

    expectOwnDescriptors(detached, detachedDescriptors);
    for (const property of patchedProperties) {
      assert.equal(Object.prototype.hasOwnProperty.call(editor, property), false);
    }
    assert.equal(editorElement.classList.contains("cursor-leader"), false);
    assert.equal(highlightsFor(editor).length, 0);
    assert.equal(highlightsFor(detached).length, 0);
    assert.doesNotThrow(() => detached.addCursorAtBufferPosition([0, 1]));
    detached.destroy();
  });

  describe("power mode", () => {
    it("replaces even isolated cursors and keeps the new active end in power mode", () => {
      placeCursors([0, 1, 2]);
      dispatch("cursor-leader:power-editor");
      const drag = editor.beginColumnSelection([3, 1]);
      drag.update([2, 1]);
      assert.equal(editor.getSelectionPreviewRows().cursorCount, 2);
      drag.commit();
      assert.equal(editor.getCursorCount(), 2);
      assert.deepEqual(
        editor.getCursorBufferPositions().map((point) => point.toArray()),
        [
          [3, 1],
          [2, 1],
        ],
      );
      assert.deepEqual(
        editor.getCursorScreenPositions().map((point) => point.toArray()),
        [
          [3, 1],
          [2, 1],
        ],
      );
      assert.equal(editor.getSelections().length, 1);
      const observed = [];
      editor.observeCursors((cursor) => observed.push(cursor)).dispose();
      assert.equal(observed.length, 2);
      dispatch("cursor-leader:previous");
      const reuse = editor.beginColumnSelection([0, 1]);
      reuse.update([1, 1]);
      reuse.commit();
      assert.deepEqual(editor.getDisplayCursorBufferPosition().toArray(), [1, 1]);
      editor.insertText("X");
      assert.equal(editor.lineTextForBufferRow(0), "aaa");
      assert.equal(editor.lineTextForBufferRow(1), "bXbb");
    });

    it("toggles power mode for a single editor", () => {
      placeCursors([0, 1]);
      dispatch("cursor-leader:power-editor");
      assert.equal(editorElement.classList.contains("cursor-leader"), true);
      assert.equal(editor.getCursors().length, 1);

      dispatch("cursor-leader:power-editor");
      assert.equal(editorElement.classList.contains("cursor-leader"), false);
      assert.equal(editor.getCursors().length, 2);
    });

    it("toggles power mode globally for all editors", async () => {
      const other = await lumine.workspace.open();
      const otherElement = lumine.views.getView(other);

      lumine.commands.dispatch(workspaceElement, "cursor-leader:power-global");
      assert.equal(editorElement.classList.contains("cursor-leader"), true);
      assert.equal(otherElement.classList.contains("cursor-leader"), true);

      lumine.commands.dispatch(workspaceElement, "cursor-leader:power-global");
      assert.equal(editorElement.classList.contains("cursor-leader"), false);
      assert.equal(otherElement.classList.contains("cursor-leader"), false);
    });
  });

  describe("cursor navigation", () => {
    it("switches the active cursor with previous, next and reset", () => {
      const press = (key) =>
        lumine.keymaps.handleKeyboardEvent(
          lumine.keymaps.constructor.buildKeydownEvent(key, {
            [process.platform === "darwin" ? "cmd" : "ctrl"]: true,
            alt: true,
            target: editorElement,
          }),
        );
      placeCursors([0, 1, 2]);
      assert.equal(editor.getSuperCursor().getBufferPosition().row, 2);

      press("pageup");
      assert.equal(editor.getSuperCursor().getBufferPosition().row, 1);

      press("pageup");
      assert.equal(editor.getSuperCursor().getBufferPosition().row, 0);

      press("pagedown");
      assert.equal(editor.getSuperCursor().getBufferPosition().row, 1);

      dispatch("cursor-leader:reset");
      assert.equal(editor.getSuperCursor().getBufferPosition().row, 2);
    });

    it("moves only the active cursor", () => {
      placeCursors([0, 1]);
      dispatch("cursor-leader:move-right");
      const positions = editor.getCursorBufferPositions();
      assert.equal(positions[0].isEqual([0, 0]), true);
      assert.equal(positions[1].isEqual([1, 1]), true);
    });

    it("selects only with the active selection", () => {
      placeCursors([0, 1]);
      dispatch("cursor-leader:select-to-end-of-line");
      const texts = editor.selections.map((selection) => selection.getText());
      assert.deepEqual(texts, ["", "bbb"]);
    });

    it("removes the active cursor", () => {
      placeCursors([0, 1]);
      dispatch("cursor-leader:remove");
      const positions = editor.getCursorBufferPositions();
      assert.equal(positions.length, 1);
      assert.equal(positions[0].isEqual([0, 0]), true);
    });
  });

  describe("consolidating selections", () => {
    it("leaves the most recent cursor, whichever one is active", () => {
      placeCursors([0, 1, 2]);
      dispatch("cursor-leader:previous");
      dispatch("editor:consolidate-selections");
      const positions = editor.getCursorBufferPositions();
      assert.equal(positions.length, 1);
      assert.equal(positions[0].isEqual([2, 0]), true);
    });

    it("leaves power mode so the editor sees every cursor again", () => {
      placeCursors([0, 1, 2]);
      dispatch("cursor-leader:power-editor");
      assert.equal(editor.cursorPower, true);

      dispatch("editor:consolidate-selections");
      assert.equal(editor.cursorPower, false);
      assert.equal(editorElement.classList.contains("cursor-leader"), false);
      const positions = editor.getCursorBufferPositions();
      assert.equal(positions.length, 1);
      assert.equal(positions[0].isEqual([2, 0]), true);
    });

    it("acts on a select-list mini editor when no document editor is active", async () => {
      const host = lumine.workspace.addSelectList({
        items: ["one", "two"],
        renderItem: (item) => ({ primary: item }),
      });
      const list = host.getModel();
      const miniEditor = list.getQueryEditor();
      const miniElement = miniEditor.getElement();
      const nonEditorItem = document.createElement("div");
      nonEditorItem.canCopy = () => false;

      try {
        host.show();
        miniEditor.setText("abcd");
        miniEditor.setCursorBufferPosition([0, 0]);
        miniEditor.addCursorAtBufferPosition([0, 2]);
        lumine.workspace.getActivePane().activateItem(nonEditorItem);

        assert.equal(lumine.workspace.getActiveTextEditor(), undefined);
        assert.equal(lumine.workspace.getTextEditorForElement(miniElement), miniEditor);

        lumine.commands.dispatch(miniElement, "cursor-leader:move-right");
        assert.deepEqual(
          miniEditor.getCursorBufferPositions().map((point) => point.toArray()),
          [
            [0, 0],
            [0, 3],
          ],
        );

        miniElement.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );
        assert.deepEqual(
          miniEditor.getCursorBufferPositions().map((point) => point.toArray()),
          [[0, 3]],
        );
        assert.equal(host.isVisible(), true);
      } finally {
        await host.destroy();
        lumine.workspace.getActivePane().activateItem(editor);
      }
    });
  });

  describe("cursor decoration", () => {
    it("decorates the active cursor when multiple cursors exist", () => {
      placeCursors([0, 1]);
      assert.equal(highlightsFor(editor).length, 1);
    });

    it("removes the decoration after the configured time", (t) => {
      t.mock.timers.enable({ apis: ["setTimeout"] });
      placeCursors([0, 1]);
      assert.equal(highlightsFor(editor).length, 1);
      t.mock.timers.tick(2001);
      assert.equal(highlightsFor(editor).length, 0);
    });

    it("does not decorate when the setting is disabled", () => {
      lumine.config.set("cursor-leader.cursorDecoration", false);
      placeCursors([0, 1]);
      assert.equal(highlightsFor(editor).length, 0);
    });
  });

  describe("status bar integration", () => {
    let tile;

    beforeEach(async () => {
      await lumine.packages.activatePackage("status-bar");
      tile = workspaceElement.querySelector(".cursor-leader-status");
    });

    it("adds a tile to the status bar", () => {
      assert.equal(tile?.matches("button.cursor-leader-status"), true);
      assert.equal(tile.getAttribute("aria-label"), "Cursor Leader in All Editors");
      assert.notEqual(tile.querySelector(".icon-zap"), null);
    });

    it("toggles global power mode when the tile is clicked", () => {
      tile.click();
      assert.equal(editorElement.classList.contains("cursor-leader"), true);
      assert.equal(tile.querySelector(".icon").classList.contains("power"), true);
      assert.equal(tile.getAttribute("aria-pressed"), "true");

      tile.click();
      assert.equal(editorElement.classList.contains("cursor-leader"), false);
      assert.equal(tile.querySelector(".icon").classList.contains("power"), false);
      assert.equal(tile.getAttribute("aria-pressed"), "false");
    });
  });
});
