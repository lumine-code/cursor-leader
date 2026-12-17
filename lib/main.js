const { CompositeDisposable, Disposable } = require("lumine");

const PATCHED_EDITOR_PROPERTIES = [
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

/**
 * Super Cursor Package
 * Provides enhanced multi-cursor functionality with individual cursor control.
 * Allows movement, selection, and manipulation of specific cursors independently.
 */
module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "cursor-leader",
      tips: [
        "You can isolate the active cursor from all the others with {{ 'cursor-leader:power-editor' | keystroke }}",
        "You can step between your cursors with {{ 'cursor-leader:next' | keystroke }}",
      ],
    };
  },

  /**
   * Activates the package and registers cursor control commands.
   */
  activate() {
    // initialize
    this.target = null;
    this.editor = null;
    this.global = false;
    this.statusBar = null;
    this.statusBarTile = null;
    this.statusBarItem = null;
    this.statusBarConnections = new Map();
    this.editorStates = new Map();

    // commands
    this.disposables = new CompositeDisposable();
    this.disposables.add(
      lumine.commands.add("lumine-workspace", {
        "cursor-leader:power-global": {
          description: "Turn leader mode on or off in every editor at once.",
          checked: () => Boolean(this.global),
          didDispatch: () => {
            this.powerGlobal();
          },
        },
        "cursor-leader:power-editor": {
          description: "Turn leader mode on or off in this editor alone.",
          checked: (event) => Boolean(this.editorForPower(event)?.cursorPower),
          isAvailable: (event) => Boolean(this.editorForPower(event)),
          didDispatch: (e) => this.powerEditor(e),
        },
        // These workspace actions deliberately address the current embedded
        // editor when another workspace surface has focus.
        "cursor-leader:toggle": {
          description: "Add a cursor at the leader, or drop the one already there.",
          isAvailable: (event) => Boolean(this.editorForPower(event)),
          didDispatch: (e) => {
            if (!this.event(e)) return;
            this.toggle();
          },
        },
        "cursor-leader:previous": {
          description: "Make the previous cursor the leader.",
          isAvailable: (event) => Boolean(this.editorForPower(event)),
          didDispatch: (e) => {
            if (!this.event(e)) return;
            this.previous();
          },
        },
        "cursor-leader:next": {
          description: "Make the next cursor the leader.",
          isAvailable: (event) => Boolean(this.editorForPower(event)),
          didDispatch: (e) => {
            if (!this.event(e)) return;
            this.next();
          },
        },
      }),
      // Detached inputs have no workspace ancestor. Keep their local toggle
      // disjoint from the workspace handler so an editor dispatch runs once.
      lumine.commands.add("lumine-text-editor:not(lumine-workspace lumine-text-editor)", {
        "cursor-leader:power-editor": {
          description: "Turn leader mode on or off in this editor alone.",
          checked: (event) => Boolean(this.editorForPower(event)?.cursorPower),
          didDispatch: (e) => {
            this.powerEditor(e);
          },
        },
      }),
      lumine.commands.add("lumine-text-editor", {
        // Leave power mode before the editor collapses its cursors. This
        // listener runs ahead of the editor's own, which then sees every
        // selection again and keeps the most recent one.
        "editor:consolidate-selections": (e) => {
          this.power(this.event(e), false);
        },
        "cursor-leader:reset": {
          description: "Make the first cursor the leader again.",
          didDispatch: (e) => {
            this.event(e);
            this.reset();
          },
        },
        "cursor-leader:remove": {
          description: "Delete the leader's own cursor, keeping the rest.",
          didDispatch: (e) => {
            this.event(e);
            this.remove();
          },
        },
        "cursor-leader:move-up": (e) => {
          this.event(e);
          this.moveUp();
        },
        "cursor-leader:move-down": (e) => {
          this.event(e);
          this.moveDown();
        },
        "cursor-leader:move-left": (e) => {
          this.event(e);
          this.moveLeft();
        },
        "cursor-leader:move-right": (e) => {
          this.event(e);
          this.moveRight();
        },
        "cursor-leader:move-to-top": (e) => {
          this.event(e);
          this.moveToTop();
        },
        "cursor-leader:move-to-bottom": (e) => {
          this.event(e);
          this.moveToBottom();
        },
        "cursor-leader:move-to-beginning-of-screen-line": (e) => {
          this.event(e);
          this.moveToBeginningOfScreenLine();
        },
        "cursor-leader:move-to-beginning-of-line": (e) => {
          this.event(e);
          this.moveToBeginningOfLine();
        },
        "cursor-leader:move-to-first-character-of-line": (e) => {
          this.event(e);
          this.moveToFirstCharacterOfLine();
        },
        "cursor-leader:move-to-end-of-screen-line": (e) => {
          this.event(e);
          this.moveToEndOfScreenLine();
        },
        "cursor-leader:move-to-end-of-line": (e) => {
          this.event(e);
          this.moveToEndOfLine();
        },
        "cursor-leader:move-to-beginning-of-word": (e) => {
          this.event(e);
          this.moveToBeginningOfWord();
        },
        "cursor-leader:move-to-end-of-word": (e) => {
          this.event(e);
          this.moveToEndOfWord();
        },
        "cursor-leader:move-to-beginning-of-next-word": (e) => {
          this.event(e);
          this.moveToBeginningOfNextWord();
        },
        "cursor-leader:move-to-previous-word-boundary": (e) => {
          this.event(e);
          this.moveToPreviousWordBoundary();
        },
        "cursor-leader:move-to-next-word-boundary": (e) => {
          this.event(e);
          this.moveToNextWordBoundary();
        },
        "cursor-leader:move-to-previous-subword-boundary": (e) => {
          this.event(e);
          this.moveToPreviousSubwordBoundary();
        },
        "cursor-leader:move-to-next-subword-boundary": (e) => {
          this.event(e);
          this.moveToNextSubwordBoundary();
        },
        "cursor-leader:skip-leading-whitespace": {
          description: "Move the leader past the indentation of its line.",
          didDispatch: (e) => {
            this.event(e);
            this.skipLeadingWhitespace();
          },
        },
        "cursor-leader:move-to-beginning-of-next-paragraph": (e) => {
          this.event(e);
          this.moveToBeginningOfNextParagraph();
        },
        "cursor-leader:move-to-beginning-of-previous-paragraph": (e) => {
          this.event(e);
          this.moveToBeginningOfPreviousParagraph();
        },
        "cursor-leader:select-right": (e) => {
          this.event(e);
          this.selectRight();
        },
        "cursor-leader:select-left": (e) => {
          this.event(e);
          this.selectLeft();
        },
        "cursor-leader:select-up": (e) => {
          this.event(e);
          this.selectUp();
        },
        "cursor-leader:select-down": (e) => {
          this.event(e);
          this.selectDown();
        },
        "cursor-leader:select-to-top": (e) => {
          this.event(e);
          this.selectToTop();
        },
        "cursor-leader:select-to-bottom": (e) => {
          this.event(e);
          this.selectToBottom();
        },
        "cursor-leader:select-to-beginning-of-line": (e) => {
          this.event(e);
          this.selectToBeginningOfLine();
        },
        "cursor-leader:select-to-first-character-of-line": (e) => {
          this.event(e);
          this.selectToFirstCharacterOfLine();
        },
        "cursor-leader:select-to-end-of-line": (e) => {
          this.event(e);
          this.selectToEndOfLine();
        },
        "cursor-leader:select-to-end-of-buffer-line": (e) => {
          this.event(e);
          this.selectToEndOfBufferLine();
        },
        "cursor-leader:select-to-beginning-of-word": (e) => {
          this.event(e);
          this.selectToBeginningOfWord();
        },
        "cursor-leader:select-to-end-of-word": (e) => {
          this.event(e);
          this.selectToEndOfWord();
        },
        "cursor-leader:select-to-beginning-of-next-word": (e) => {
          this.event(e);
          this.selectToBeginningOfNextWord();
        },
        "cursor-leader:select-to-previous-word-boundary": (e) => {
          this.event(e);
          this.selectToPreviousWordBoundary();
        },
        "cursor-leader:select-to-next-word-boundary": (e) => {
          this.event(e);
          this.selectToNextWordBoundary();
        },
        "cursor-leader:select-to-previous-subword-boundary": (e) => {
          this.event(e);
          this.selectToPreviousSubwordBoundary();
        },
        "cursor-leader:select-to-nextsubword-boundary": (e) => {
          this.event(e);
          this.selectToNextSubwordBoundary();
        },
        "cursor-leader:select-to-beginning-of-next-paragraph": (e) => {
          this.event(e);
          this.selectToBeginningOfNextParagraph();
        },
        "cursor-leader:select-to-beginning-of-previous-paragraph": (e) => {
          this.event(e);
          this.selectToBeginningOfPreviousParagraph();
        },
        "cursor-leader:select-word": (e) => {
          this.event(e);
          this.selectWord();
        },
        "cursor-leader:expand-over-word": {
          description: "Grow the leader's selection to the whole word.",
          didDispatch: (e) => {
            this.event(e);
            this.expandOverWord();
          },
        },
        "cursor-leader:expand-over-line": {
          description: "Grow the leader's selection to the whole line.",
          didDispatch: (e) => {
            this.event(e);
            this.expandOverLine();
          },
        },
      }),
      lumine.commands.add("lumine-text-editor:not([readonly])", {
        "cursor-leader:outdent-selected-rows": (e) => {
          this.event(e);
          this.outdentSelectedRows();
        },
        "cursor-leader:toggle-line-comments": (e) => {
          this.event(e);
          return this.toggleLineComments();
        },
        "cursor-leader:indent-selected-rows": (e) => {
          this.event(e);
          this.indentSelectedRows();
        },
      }),
    );

    // observe text editors
    const owner = this.disposables;
    this.disposables.add(
      lumine.textEditors.onDidRemoveEditor((editor) => {
        if (this.disposables !== owner || owner.disposed) return;
        this.unwatchEditor(editor);
      }),
    );
    this.disposables.add(
      lumine.textEditors.observe((editor) => {
        if (this.disposables !== owner || owner.disposed) return;
        this.update(editor);
        this.power(editor, this.global);
      }),
      lumine.config.observe("cursor-leader.cursorDecoration", (value) => {
        this.cursorDecoration = value;
      }),
      lumine.config.observe("cursor-leader.decorationTime", (value) => {
        this.decorationTime = value;
      }),
    );
  },

  event(e) {
    this.target = e?.target;
    // The editor the dispatch came from, or the active one: the application
    // menu dispatches at whatever holds focus. Mini editors deliberately
    // qualify, because leader commands act on the editor that owns the event.
    const editor =
      lumine.workspace.getTextEditorForElement(this.target) ??
      (e?.context ? e.context.embeddedEditor : lumine.workspace.getActiveTextEditor()) ??
      null;
    if (!editor) {
      this.editor = null;
      if (lumine.workspace.getActivePaneItem())
        lumine.notifications.addWarning("Cursor Leader requires a text editor.");
      return null;
    }
    return this.update(editor);
  },

  update(editor) {
    if (!editor || editor.isDestroyed() || !this.disposables || this.disposables.disposed)
      return null;
    if (!this.watchEditor(editor)) return null;
    this.editor = editor;
    return editor;
  },

  watchEditor(editor) {
    const owner = this.disposables,
      states = this.editorStates;
    if (!owner || owner.disposed || !states || editor.isDestroyed()) return null;
    const existingState = states.get(editor);
    if (existingState) return existingState;

    const state = {
      disposables: new CompositeDisposable(),
      decoration: null,
      decorationTimeout: null,
      retired: false,
      element: null,
      originalMethods: new Map(
        PATCHED_EDITOR_PROPERTIES.map((property) => [property, editor[property]]),
      ),
      patchedMethods: new Map(),
      originalProperties: new Map(
        PATCHED_EDITOR_PROPERTIES.map((property) => [
          property,
          Object.getOwnPropertyDescriptor(editor, property),
        ]),
      ),
    };
    if (this.disposables !== owner || owner.disposed || this.editorStates !== states) return null;
    states.set(editor, state);
    const owns = () =>
      !state.retired &&
      this.disposables === owner &&
      !owner.disposed &&
      this.editorStates === states &&
      states.get(editor) === state;
    const original = (name) => {
      const method = state.originalMethods.get(name);
      return typeof method === "function" ? method.call(editor) : undefined;
    };

    // patch editor
    editor.cursorIndex = 0;
    editor.cursorPower = false;
    editor.cursorDecoration = null;

    // extra function
    editor.getSuperCursor = () => {
      if (!owns()) return original("getSuperCursor");
      return editor.cursors[editor.cursors.length - 1 - editor.cursorIndex];
    };

    // overwrite
    editor.getCursors = () => {
      if (!owns()) return original("getCursors");
      editor.createLastSelectionIfNeeded();
      if (editor.cursorPower) {
        return [editor.cursors[editor.cursors.length - 1 - editor.cursorIndex]];
      } else {
        return editor.cursors.slice();
      }
    };

    // overwrite
    editor.getLastCursor = () => {
      if (!owns()) return original("getLastCursor");
      editor.createLastSelectionIfNeeded();
      return editor.cursors[Math.max(0, editor.cursors.length - 1 - editor.cursorIndex)];
    };

    // extra function
    editor.getSuperSelection = () => {
      if (!owns()) return original("getSuperSelection");
      return editor.selections[editor.selections.length - 1 - editor.cursorIndex];
    };

    // overwrite
    editor.getSelections = () => {
      if (!owns()) return original("getSelections");
      editor.createLastSelectionIfNeeded();
      if (editor.cursorPower) {
        return [editor.selections[editor.cursors.length - 1 - editor.cursorIndex]];
      } else {
        return editor.selections.slice();
      }
    };

    // overwrite
    editor.getLastSelection = () => {
      if (!owns()) return original("getLastSelection");
      editor.createLastSelectionIfNeeded();
      return editor.selections[Math.max(0, editor.cursors.length - 1 - editor.cursorIndex)];
    };

    // custom highlight
    editor.cursorHighlight = () => {
      if (!owns()) return original("cursorHighlight");
      this.destroyCursorDecoration(editor, state);
      if (!this.cursorDecoration || editor.cursors.length <= 1) {
        return;
      }
      const marker = editor.getSuperCursor().getMarker();
      const decoration = editor.decorateMarker(marker, {
        type: "cursor",
        class: "cursor-leader-highlight",
      });
      state.decoration = decoration;
      editor.cursorDecoration = decoration;
      if (this.decorationTime) {
        state.decorationTimeout = setTimeout(() => {
          if (state.decoration === decoration) {
            state.decoration = null;
            state.decorationTimeout = null;
            if (editor.cursorDecoration === decoration) editor.cursorDecoration = null;
          }
          decoration.destroy();
        }, this.decorationTime);
      }
    };

    for (const property of PATCHED_EDITOR_PROPERTIES) {
      const descriptor = Object.getOwnPropertyDescriptor(editor, property);
      if (typeof descriptor?.value === "function") state.patchedMethods.set(property, descriptor);
    }

    // The column may reuse every marker. Its active end still becomes the
    // leader. Refresh the decoration once after the whole column is in place.
    const membershipChanged = () => {
      if (!owns()) return;
      editor.cursorIndex = 0;
      if (!editor.getSelectionPreview()) editor.cursorHighlight();
    };
    state.disposables.add(
      editor.onDidAddCursor(membershipChanged),
      editor.onDidRemoveCursor(membershipChanged),
      editor.onDidChangeSelectionSet(() => {
        if (!owns() || !editor.getSelectionPreview()) return;
        editor.cursorIndex = 0;
        editor.cursorHighlight();
      }),
    );
    return state;
  },

  destroyCursorDecoration(editor, state) {
    if (state.decorationTimeout !== null) {
      clearTimeout(state.decorationTimeout);
      state.decorationTimeout = null;
    }
    const decoration = state.decoration;
    state.decoration = null;
    if (editor.cursorDecoration === decoration) editor.cursorDecoration = null;
    decoration?.destroy();
  },

  retireEditor(editor, states) {
    const state = states?.get(editor);
    if (!state) return;
    states.delete(editor);
    state.retired = true;
    for (const [property, descriptor] of state.originalProperties) {
      const installed = state.patchedMethods.get(property);
      if (installed) {
        const current = Object.getOwnPropertyDescriptor(editor, property);
        if (
          current?.value !== installed.value ||
          current?.writable !== installed.writable ||
          current?.enumerable !== installed.enumerable ||
          current?.configurable !== installed.configurable
        )
          continue;
      }
      if (descriptor) {
        Object.defineProperty(editor, property, descriptor);
      } else {
        delete editor[property];
      }
    }
    state.element?.classList.remove("cursor-leader");
    if (this.editorStates === states && this.editor === editor) this.editor = null;
    return state;
  },

  unwatchEditor(editor) {
    const state = this.retireEditor(editor, this.editorStates);
    if (!state) return;
    state.disposables.dispose();
    this.destroyCursorDecoration(editor, state);
  },

  deactivate() {
    const owner = this.disposables;
    const connections = this.statusBarConnections;
    const states = this.editorStates;
    this.disposables = null;
    this.statusBarConnections = null;
    this.editorStates = new Map();
    this.editor = this.target = null;
    const retired = [];
    for (const editor of Array.from(states?.keys() ?? [])) {
      const state = this.retireEditor(editor, states);
      if (state) retired.push([editor, state]);
    }
    for (const [editor, state] of retired) {
      state.disposables.dispose();
      this.destroyCursorDecoration(editor, state);
    }
    owner?.dispose();
    for (const connection of connections?.values() ?? [])
      this.destroyStatusBarConnection(connection);
    connections?.clear();
    this.syncStatusBarFields();
  },

  power(editor, state) {
    if (!editor) return;
    if (!this.update(editor)) return;
    const entry = this.editorStates.get(editor);
    if (typeof state === "boolean") {
      editor.cursorPower = state;
    } else {
      editor.cursorPower = !editor.cursorPower;
    }
    const element = editor.element;
    if (entry.retired || this.editorStates.get(editor) !== entry) return;
    entry.element = element;
    if (editor.cursorPower) {
      element.classList.add("cursor-leader");
    } else {
      element.classList.remove("cursor-leader");
    }
  },

  powerEditor(e) {
    const editor = this.editorForPower(e);
    this.power(editor);
  },

  editorForPower(event) {
    return (
      lumine.workspace.getTextEditorForElement(event?.target) ??
      (event?.context ?? lumine.workspace.resolveCommandContext(event)).embeddedEditor
    );
  },

  powerGlobal() {
    const owner = this.disposables;
    if (!owner || owner.disposed) return;
    this.global = !this.global;
    for (const editor of lumine.textEditors.getEditors()) {
      if (this.disposables !== owner || owner.disposed) return;
      this.power(editor, this.global);
    }
    if (this.statusBarItem) {
      this.updateStatusBar();
    }
  },

  consumeStatusBar(service) {
    return service.observeWindows(
      (scopedStatusBar, context) => this.consumeWindowStatusBar(scopedStatusBar, context),
      { windows: "all" },
    );
  },

  consumeWindowStatusBar(statusBar, context) {
    const owner = this.disposables,
      connections = this.statusBarConnections;
    if (!connections || !owner || owner.disposed) return new Disposable();
    let connection = connections.get(statusBar);
    if (!connection) {
      connection = {
        statusBar,
        context,
        leases: 0,
        widget: null,
        tile: null,
        tooltip: null,
        creating: false,
      };
      connections.set(statusBar, connection);
    }
    connection.leases++;
    const lease = new Disposable(() => {
      owner.remove(lease);
      if (connections.get(statusBar) !== connection) return;
      connection.leases--;
      if (connection.leases === 0) {
        connections.delete(statusBar);
        this.destroyStatusBarConnection(connection);
      }
      if (this.statusBarConnections === connections) this.syncStatusBarFields();
    });
    owner.add(lease);
    try {
      this.activateStatusBar();
      this.syncStatusBarFields();
      return lease;
    } catch (error) {
      lease.dispose();
      throw error;
    }
  },
  activateStatusBar() {
    const owner = this.disposables,
      connections = this.statusBarConnections;
    if (!connections) return;
    for (const connection of connections.values()) {
      if (connection.widget || connection.creating) continue;
      connection.creating = true;
      let resources;
      try {
        resources = this.createStatusBarResources(connection.statusBar, connection.context.window);
        if (
          this.disposables !== owner ||
          owner.disposed ||
          this.statusBarConnections !== connections ||
          connections.get(connection.statusBar) !== connection
        )
          continue;
        Object.assign(connection, resources);
        connection.widget.updatePower();
        resources = null;
      } finally {
        connection.creating = false;
        if (resources) this.destroyStatusBarConnection(resources);
      }
    }
    if (this.statusBarConnections === connections) this.syncStatusBarFields();
  },
  createStatusBarResources(statusBar, window = lumine.workspace.getMainWindow()) {
    const widget = this.createStatusBarItem(window);
    let tile, tooltip, menu;
    try {
      tile = statusBar.addRightTile({ item: widget, priority: 210 });
      tooltip = lumine.tooltips.add(widget, {
        title: () => `Global power mode ${this.global ? "on" : "off"}. Click to toggle.`,
        html: false,
        keyBindingCommand: "cursor-leader:power-global",
        keyBindingTarget: window.getElement(),
      });
      const packageMain = this;
      menu = lumine.contextMenu.add({
        ".cursor-leader-status": {
          commandTarget: "focus",
          items: [
            { type: "separator" },
            {
              label: "Cursor Leader in All Editors",
              command: "cursor-leader:power-global",
              type: "checkbox",
              shouldDisplay: ({ target }) => target.closest(".cursor-leader-status") === widget,
              created() {
                this.checked = packageMain.global;
              },
            },
            {
              label: "Cursor Leader in This Editor",
              command: "cursor-leader:power-editor",
              type: "checkbox",
              shouldDisplay: ({ target }) => target.closest(".cursor-leader-status") === widget,
              created(_event, { commandTarget }) {
                const editor = packageMain.editorForPower({ target: commandTarget });
                this.enabled = Boolean(editor);
                this.checked = Boolean(editor?.cursorPower);
              },
            },
            { type: "separator" },
          ],
        },
      });
      return { widget, tile, tooltip, menu };
    } catch (error) {
      this.destroyStatusBarConnection({ widget, tile, tooltip, menu });
      throw error;
    }
  },
  deactivateStatusBar() {
    for (const connection of this.statusBarConnections?.values() ?? [])
      this.destroyStatusBarConnection(connection);
    this.syncStatusBarFields();
  },
  destroyStatusBarConnection(connection) {
    const { widget, tile, tooltip, menu } = connection;
    connection.widget = connection.tile = connection.tooltip = connection.menu = null;
    menu?.dispose();
    try {
      tooltip?.dispose();
    } finally {
      try {
        tile?.destroy();
      } finally {
        if (widget) {
          widget.onclick = null;
          widget.onmousedown = null;
          widget.remove();
        }
      }
    }
  },
  syncStatusBarFields() {
    const latest = Array.from(this.statusBarConnections?.values() ?? []).at(-1);
    this.statusBar = latest?.statusBar ?? null;
    this.statusBarItem = latest?.widget ?? null;
    this.statusBarTile = latest?.tile ?? null;
    this.tooltipDisposable = latest?.tooltip ?? null;
  },

  createStatusBarItem(window = lumine.workspace.getMainWindow()) {
    const document = window.getDocument();
    const element = document.createElement("button");
    element.type = "button";
    element.classList.add("cursor-leader-status");
    element.setAttribute("data-context-menu-boundary", "");
    element.setAttribute("aria-label", "Cursor Leader in All Editors");
    const iconSpan = document.createElement("span");
    iconSpan.classList.add("icon", "is-icon-only", "icon-zap");
    iconSpan.setAttribute("aria-hidden", "true");
    element.appendChild(iconSpan);
    // Mouse actions and the context menu act with the editor's existing focus.
    element.onmousedown = (event) => event.preventDefault();
    element.onclick = (event) => {
      if (event.button !== 0 || (process.platform === "darwin" && event.ctrlKey)) return;
      lumine.commands.dispatch(
        window.getElement(),
        event.shiftKey ? "cursor-leader:power-editor" : "cursor-leader:power-global",
      );
    };
    element.updatePower = () => {
      iconSpan.classList.toggle("power", this.global);
      element.setAttribute("aria-pressed", String(this.global));
    };
    element.updatePower();
    return element;
  },

  updateStatusBar() {
    for (const connection of this.statusBarConnections?.values() ?? [])
      connection.widget?.updatePower();
  },

  previous() {
    this.editor.cursorIndex = Math.max(
      0,
      Math.min(this.editor.cursors.length - 1, this.editor.cursorIndex + 1),
    );
    this.editor.cursorHighlight();
  },

  next() {
    this.editor.cursorIndex = Math.max(
      0,
      Math.min(this.editor.cursors.length - 1, this.editor.cursorIndex - 1),
    );
    this.editor.cursorHighlight();
  },

  reset() {
    this.editor.cursorIndex = 0;
    this.editor.cursorHighlight();
  },

  toggle() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      const selection = this.editor.getSuperSelection();
      let buffPos = cursor.getBufferPosition();
      for (let isel of this.editor.selections) {
        if (isel === selection) {
          continue;
        } else if (isel.getBufferRange().containsPoint(buffPos)) {
          isel.destroy();
          return;
        }
      }
      let lastRow = this.editor.getLastBufferRow();
      for (let i = 0; i <= lastRow; i++) {
        for (let j = 0; j <= this.editor.getBuffer().lineLengthForRow(i); j++) {
          let marker = this.editor.selectionsMarkerLayer.markBufferPosition([i, j], {
            invalidate: "never",
          });
          if (marker) {
            this.editor.getLastCursor().setBufferPosition(buffPos);
            this.editor.cursorHighlight();
            return;
          }
        }
      }
    }
  },

  remove() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.destroy();
    }
  },

  moveUp() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveUp();
    }
  },

  moveDown() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveDown();
    }
  },

  moveLeft() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveLeft();
    }
  },

  moveRight() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveRight();
    }
  },

  moveToTop() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToTop();
    }
  },

  moveToBottom() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBottom();
    }
  },

  moveToBeginningOfScreenLine() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfScreenLine();
    }
  },

  moveToBeginningOfLine() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfLine();
    }
  },

  moveToFirstCharacterOfLine() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToFirstCharacterOfLine();
    }
  },

  moveToEndOfScreenLine() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToEndOfScreenLine();
    }
  },

  moveToEndOfLine() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToEndOfLine();
    }
  },

  moveToBeginningOfWord() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfWord();
    }
  },

  moveToEndOfWord() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToEndOfWord();
    }
  },

  moveToBeginningOfNextWord() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfNextWord();
    }
  },

  moveToPreviousWordBoundary() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToPreviousWordBoundary();
    }
  },

  moveToNextWordBoundary() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToNextWordBoundary();
    }
  },

  moveToPreviousSubwordBoundary() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToPreviousSubwordBoundary();
    }
  },

  moveToNextSubwordBoundary() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToNextSubwordBoundary();
    }
  },

  skipLeadingWhitespace() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.skipLeadingWhitespace();
    }
  },

  moveToBeginningOfNextParagraph() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfNextParagraph();
    }
  },

  moveToBeginningOfPreviousParagraph() {
    const cursor = this.editor.getSuperCursor();
    if (cursor) {
      cursor.moveToBeginningOfPreviousParagraph();
    }
  },

  selectRight() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectRight();
    }
  },

  selectLeft() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectLeft();
    }
  },

  selectUp() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectUp();
    }
  },

  selectDown() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectDown();
    }
  },

  selectToTop() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToTop();
    }
  },

  selectToBottom() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBottom();
    }
  },

  selectToBeginningOfLine() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBeginningOfLine();
    }
  },

  selectToFirstCharacterOfLine() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToFirstCharacterOfLine();
    }
  },

  selectToEndOfLine() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToEndOfLine();
    }
  },

  selectToEndOfBufferLine() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToEndOfBufferLine();
    }
  },

  selectToBeginningOfWord() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBeginningOfWord();
    }
  },

  selectToEndOfWord() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToEndOfWord();
    }
  },

  selectToBeginningOfNextWord() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBeginningOfNextWord();
    }
  },

  selectToPreviousWordBoundary() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToPreviousWordBoundary();
    }
  },

  selectToNextWordBoundary() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToNextWordBoundary();
    }
  },

  selectToPreviousSubwordBoundary() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToPreviousSubwordBoundary();
    }
  },

  selectToNextSubwordBoundary() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToNextSubwordBoundary();
    }
  },

  selectToBeginningOfNextParagraph() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBeginningOfNextParagraph();
    }
  },

  selectToBeginningOfPreviousParagraph() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectToBeginningOfPreviousParagraph();
    }
  },

  selectWord() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.selectWord();
    }
  },

  expandOverWord() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.expandOverWord();
    }
  },

  expandOverLine() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.expandOverLine();
    }
  },

  outdentSelectedRows() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.outdentSelectedRows();
    }
  },

  toggleLineComments() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      return selection.toggleLineComments();
    }
  },

  indentSelectedRows() {
    const selection = this.editor.getSuperSelection();
    if (selection) {
      selection.indentSelectedRows();
    }
  },
};
