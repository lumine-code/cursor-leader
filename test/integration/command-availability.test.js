const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Cursor Leader command availability", () => {
  let editor;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("cursor-leader");
    editor = await lumine.workspace.open();
  });
  afterEach(async () => {
    editor.destroy();
    await lumine.packages.deactivatePackage("cursor-leader");
  });
  it("finishes worker-owned comment changes before its command resolves", async () => {
    const execution = lumine.grammars.syntaxExecution;
    try {
      lumine.grammars.syntaxExecution = "worker";
      await lumine.packages.activatePackage("language-javascript");
      editor.setText("const value = 1;");
      lumine.grammars.assignGrammar(
        editor.getBuffer(),
        lumine.grammars.grammarForScopeName("source.js"),
      );
      await editor.whenGrammarSettled();
      assert.equal(editor.getBuffer().getLanguageMode().asynchronousSyntax, true);
      editor.selectAll();
      await lumine.commands.dispatch(editor.element, "cursor-leader:toggle-line-comments");
      assert.equal(editor.getText(), "// const value = 1;");
      editor.undo();
      assert.equal(editor.getText(), "const value = 1;");
    } finally {
      lumine.grammars.syntaxExecution = execution;
    }
  });
  it("keeps movement available readonly while declining text mutations", () => {
    editor.setReadOnly(true);
    assert.equal(lumine.commands.canDispatch(editor.element, "cursor-leader:move-right"), true);
    for (const action of ["indent-selected-rows", "outdent-selected-rows", "toggle-line-comments"])
      assert.equal(lumine.commands.canDispatch(editor.element, `cursor-leader:${action}`), false);
  });
  it("keeps global mode meaningful while declining editor-dependent operations in an empty workspace", () => {
    editor.destroy();
    const target = lumine.workspace.getElement();
    assert.equal(lumine.commands.canDispatch(target, "cursor-leader:power-global"), true);
    for (const action of ["power-editor", "toggle", "previous", "next"])
      assert.equal(lumine.commands.canDispatch(target, `cursor-leader:${action}`), false);
  });
});
