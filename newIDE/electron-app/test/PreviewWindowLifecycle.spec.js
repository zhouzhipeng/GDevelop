const assert = require('assert');
const { EventEmitter } = require('events');
const { readFileSync } = require('fs');
const { createRequire } = require('module');
const { runInNewContext } = require('vm');

const {
  createDebuggerPopOutCloseCoordinator,
  getParentWindowIdsWithPreviewOrDebugger,
} = require('../app/PreviewWindowLifecycle');

const coordinator = createDebuggerPopOutCloseCoordinator();

// A debugger window closed directly by the user must still cascade to its
// associated preview windows.
assert.strictEqual(coordinator.consumeKeepPreviewsOnClose(10), false);

// When the last preview already initiated the debugger close, consuming the
// later BrowserWindow "closed" event prevents it from closing a replacement
// preview that may have opened in the meantime.
coordinator.keepPreviewsOnClose(10);
assert.strictEqual(coordinator.consumeKeepPreviewsOnClose(10), true);

// The marker is one-shot and scoped to the exact debugger window.
assert.strictEqual(coordinator.consumeKeepPreviewsOnClose(10), false);
coordinator.keepPreviewsOnClose(11);
assert.strictEqual(coordinator.consumeKeepPreviewsOnClose(12), false);
assert.strictEqual(coordinator.consumeKeepPreviewsOnClose(11), true);

// Close-all must also target a debugger pop-out whose game preview has already
// gone away, while de-duplicating parents that still own both windows.
assert.deepStrictEqual(
  getParentWindowIdsWithPreviewOrDebugger([1, 2, 2], [2, 3]),
  [1, 2, 3]
);

// Dismissing the debugger requests portal teardown without cancelling preview
// startup. Its later native close must not send a second, cancelling request.
const debuggerId = 20;
const parentId = 21;
const sentMessages = [];
const parent = {
  isDestroyed: () => false,
  isMinimized: () => false,
  webContents: {
    isDestroyed: () => false,
    send: (...args) => sentMessages.push(args),
  },
};
const electron = { BrowserWindow: { fromId: () => parent } };
const previewWindowPath = require.resolve('../app/PreviewWindow');
const requireFromPreviewWindow = createRequire(previewWindowPath);
const previewWindowModule = { exports: {} };
runInNewContext(readFileSync(previewWindowPath, 'utf8'), {
  module: previewWindowModule,
  require: name =>
    name === 'electron'
      ? electron
      : name === 'electron-is-dev'
      ? false
      : name === './Utils/UrlLoader'
      ? {}
      : requireFromPreviewWindow(name),
  setTimeout: () => {},
  console,
});
const {
  setDebuggerPopOutWindow,
  closeDebuggerPopOutWindow,
} = previewWindowModule.exports;
let hidden = false;
const debuggerWindow = Object.assign(new EventEmitter(), {
  id: debuggerId,
  isDestroyed: () => false,
  hide: () => {
    hidden = true;
  },
});
setDebuggerPopOutWindow(parentId, debuggerWindow);
assert.strictEqual(
  closeDebuggerPopOutWindow(parentId, { keepPreviewsRunning: true }),
  true
);
assert.strictEqual(hidden, true);
debuggerWindow.emit('closed');
assert.deepStrictEqual(sentMessages, [
  ['debugger-popout-close-requested', true],
]);
