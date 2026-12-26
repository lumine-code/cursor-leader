const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("cursor-leader status actions", () => {
  const { createRequire } = require("node:module");
  const coreRequire = createRequire(
    require("node:path").join(lumine.application.getResourcePath(), "package.json"),
  );
  const { humanizeKeystroke } = coreRequire("@lumine-code/underscore-plus");
  const primary = process.platform === "darwin" ? "cmd" : "ctrl";
  const globalStroke = "alt-shift-insert";
  const editorStroke = `${primary}-k c e`;
  let main, resources, editor, window, bindings;
  const menu = () => lumine.contextMenu.templateForElement(resources.widget);
  beforeEach(async () => {
    window = lumine.workspace.getMainWindow();
    globalThis.attachToDOM(window.getElement());
    main = (await lumine.packages.activatePackage("cursor-leader")).mainModule;
    // Focus resolution must also work for a user-bound local command; the
    // shipped keymap deliberately leaves power-editor unbound.
    bindings = lumine.keymaps.add(
      "cursor-leader-status-actions-spec",
      {
        "lumine-text-editor": { [editorStroke]: "cursor-leader:power-editor" },
      },
      { priority: 1000 },
    );
    editor = await lumine.workspace.open();
    editor.getElement().focus();
    resources = main.createStatusBarResources({ addRightTile: () => ({ destroy() {} }) }, window);
    window.getElement().appendChild(resources.widget);
  });
  afterEach(async () => {
    bindings.dispose();
    main.destroyStatusBarConnection(resources);
    await lumine.packages.deactivatePackage("cursor-leader");
  });
  it("shares the global and local commands with mouse shortcuts", (t) => {
    const element = resources.widget;
    assert.deepEqual(
      menu().map((item) => item.command),
      ["cursor-leader:power-global", "cursor-leader:power-editor"],
    );
    const dispatch = t.mock.method(lumine.commands, "dispatch");
    const [tooltip] = lumine.tooltips.findTooltips(element);
    assert.equal(tooltip.options.keyBindingCommand, "cursor-leader:power-global");
    assert.equal(tooltip.options.keyBindingExtra, undefined);
    assert.ok(tooltip.getTitle().includes("Click to toggle."));
    const press = new MouseEvent("mousedown", { button: 0, cancelable: true, shiftKey: true });
    element.dispatchEvent(press);
    assert.equal(press.defaultPrevented, true);
    element.dispatchEvent(new MouseEvent("click", { button: 2 }));
    assert.equal(main.global, false);
    assert.equal(dispatch.mock.callCount(), 0);
    element.click();
    assert.deepEqual(
      menu().map((item) => item.checked),
      [true, true],
    );
    element.dispatchEvent(new MouseEvent("click", { button: 0, shiftKey: true }));
    assert.deepEqual(
      dispatch.mock.calls.map((call) => call.arguments).map(([, command]) => command),
      menu().map((item) => item.command),
    );
    assert.deepEqual(
      menu().map((item) => item.checked),
      [true, false],
    );
    lumine.commands.dispatch(element, "cursor-leader:power-editor");
    assert.equal(editor.cursorPower, true);
  });
  it("toggles a detached editor once without affecting the active editor", () => {
    const detached = lumine.workspace.buildTextEditor();
    const registration = lumine.textEditors.add(detached, { role: "fragment" });
    globalThis.attachToDOM(detached.getElement());
    try {
      lumine.commands.dispatch(detached.getElement(), "cursor-leader:power-editor");
      assert.equal(detached.cursorPower, true);
      assert.equal(editor.cursorPower, false);
    } finally {
      registration.dispose();
      detached.destroy();
    }
  });
  it("retires its menu with its tile", () => {
    const element = resources.widget;
    main.destroyStatusBarConnection(resources);
    assert.deepEqual(lumine.contextMenu.templateForElement(element), []);
  });

  it("shows the editor shortcut without changing the global shortcut", async () => {
    assert.deepEqual(
      menu().map((item) => item.keyBindingLabel),
      [humanizeKeystroke(globalStroke), humanizeKeystroke(editorStroke)],
    );
    await lumine.workspace.getActivePane().destroyItem(editor, true);
    assert.deepEqual(
      menu().map((item) => item.keyBindingLabel),
      [humanizeKeystroke(globalStroke), undefined],
    );
  });

  it("does not borrow the active editor's shortcut while another surface has focus", () => {
    const button = document.createElement("button");
    window.getElement().appendChild(button);
    try {
      button.focus();
      assert.equal(lumine.workspace.getActiveTextEditor(), editor);
      assert.deepEqual(
        menu().map((item) => item.keyBindingLabel),
        [humanizeKeystroke(globalStroke), undefined],
      );
    } finally {
      button.remove();
    }
  });

  it("reads the local checkbox from the same focused mini editor that receives the command", () => {
    const mini = lumine.workspace.buildTextEditor({ mini: true });
    const registration = lumine.textEditors.add(mini, { role: "input" });
    window.getElement().appendChild(mini.getElement());
    try {
      lumine.commands.dispatch(mini.getElement(), "cursor-leader:power-editor");
      mini.getElement().focus();
      assert.equal(mini.cursorPower, true);
      assert.equal(editor.cursorPower, false);
      const item = menu()[1];
      assert.equal(item.enabled, true);
      assert.equal(item.checked, true);
    } finally {
      registration.dispose();
      mini.destroy();
    }
  });

  it("uses a focused embedded editor's shortcut and disables the local action without one", async () => {
    const fragment = lumine.workspace.buildTextEditor();
    const registration = lumine.textEditors.add(fragment, { role: "fragment" });
    const item = {
      element: document.createElement("div"),
      getTitle: () => "Embedded editor",
      getActiveEmbeddedTextEditor: () => fragment,
    };
    const pane = lumine.workspace.getActivePane();
    try {
      item.element.appendChild(fragment.getElement());
      pane.activateItem(item);
      fragment.getElement().focus();
      lumine.commands.dispatch(resources.widget, "cursor-leader:power-editor");
      assert.equal(fragment.cursorPower, true);
      assert.equal(editor.cursorPower, false);
      assert.equal(menu()[1].checked, true);
      assert.equal(menu()[1].keyBindingLabel, humanizeKeystroke(editorStroke));
      item.getActiveEmbeddedTextEditor = () => undefined;
      window.getElement().focus();
      assert.equal(menu()[1].enabled, false);
      assert.equal(menu()[1].keyBindingLabel, undefined);
      lumine.commands.dispatch(resources.widget, "cursor-leader:power-editor");
      assert.equal(editor.cursorPower, false);
    } finally {
      await pane.destroyItem(item, true);
      registration.dispose();
      fragment.destroy();
    }
  });
});
