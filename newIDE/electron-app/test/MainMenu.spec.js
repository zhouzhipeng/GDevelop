const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

let focusedWindow;
const moduleUnderTest = { exports: {} };
vm.runInNewContext(fs.readFileSync(require.resolve('../app/MainMenu'), 'utf8'), {
  module: moduleUnderTest,
  require: name =>
    name === 'electron'
      ? {
          BrowserWindow: { getFocusedWindow: () => focusedWindow },
          Menu: { buildFromTemplate: template => template },
        }
      : {},
});

const { buildElectronMenuFromDeclarativeTemplate } = moduleUnderTest.exports;
const calls = [];
const editor = { webContents: { send: event => calls.push(event) } };
const preview = { webContents: { selectAll: () => calls.push('preview') } };
const menu = buildElectronMenuFromDeclarativeTemplate(editor, [
  { submenu: [{ onClickSendEvent: 'main-menu-select-all' }] },
]);

focusedWindow = preview;
menu[0].submenu[0].click();
focusedWindow = editor;
menu[0].submenu[0].click();
assert.deepEqual(calls, ['preview', 'main-menu-select-all']);
