// @flow
import assignIn from 'lodash/assignIn';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { readProjectDataFromDataJs } from './index';
import { packResourcesInFolder } from './LocalResourcePacker';

const gd: libGDevelop = global.gd;
// $FlowFixMe[cannot-resolve-module]
const webUIExtension = require('../../../../../Extensions/WebUI/JsExtension');

test('keeps Web UI files and nested relative URLs in a packed HTML5 export', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'gdevelop-web-ui-'));
  const project = gd.ProjectHelper.createNewGDJSProject();
  const extension = webUIExtension.createExtension(message => message, gd);
  gd.JsPlatform.get().addNewExtension(extension);
  project.setProjectFile(path.join(root, 'project.gdl'));
  const scene = project.insertNewLayout('Game', 0);
  const object = scene
    .getObjects()
    .insertNewObject(project, 'WebUI::Panel', 'Panel', 0);
  object.getConfiguration().updateProperty('entry', 'first/index.html');
  object
    .getConfiguration()
    .updateProperty('desktopServiceMethods', 'snapshot, saveSettings');

  try {
    const fixtures = {
      'first/index.html': '<link rel="stylesheet" href="assets/panel.css">',
      'first/assets/panel.css': 'body { color: red; }',
      'second/index.html': '<script src="assets/panel.js"></script>',
      'legacy/index.html':
        '<script defer src="./__gdevelop_web_ui.js"></script>',
      'second/assets/panel.js': 'document.title = "Second panel";',
    };
    for (const file of Object.keys(fixtures)) {
      await fs.outputFile(path.join(root, file), fixtures[file]);
      const resource = new gd.JavaScriptResource();
      resource.setKind('web');
      resource.setName(file);
      resource.setFile(file);
      resource.setUserAdded(true);
      project.getResourcesManager().addResource(resource);
      resource.delete();
    }

    if (typeof global.self === 'undefined') global.self = global;
    const LocalFileSystem = require('../LocalExporters/LocalFileSystem')
      .default;
    const output = path.join(root, 'export');
    const localFileSystem = new LocalFileSystem({
      downloadUrlsToLocalFiles: true,
    });
    localFileSystem.getTempDir = () => root;
    const fileSystem = assignIn(new gd.AbstractFileSystemJS(), localFileSystem);
    const exporter = new gd.Exporter(
      fileSystem,
      path.resolve('resources/GDJS')
    );
    const options = new gd.ExportOptions(project, output);
    try {
      expect(exporter.exportWholePixiProject(options)).toBe(true);
    } finally {
      options.delete();
      exporter.delete();
    }

    await packResourcesInFolder({ exportDir: output, onProgress: () => {} });
    const data = readProjectDataFromDataJs(
      await fs.readFile(path.join(output, 'data.js'), 'utf8')
    );
    expect(data.layouts[0].objects[0].content.desktopServiceMethods).toBe(
      'snapshot, saveSettings'
    );
    expect(data.resources.resources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'web',
          file: '__gdevelop_web/first/index.html',
        }),
      ])
    );
    for (const file of Object.keys(fixtures)) {
      const exported = await fs.readFile(
        path.join(output, '__gdevelop_web', file),
        'utf8'
      );
      expect(await fs.readFile(path.join(root, file), 'utf8')).toBe(
        fixtures[file]
      );
      if (file === 'first/index.html') {
        expect(exported).toBe(
          fixtures[file] + '<script src="./__gdevelop_web_ui.js"></script>\n'
        );
      } else if (file === 'second/index.html') {
        expect(exported).toBe(
          '<script src="./__gdevelop_web_ui.js"></script>\n' + fixtures[file]
        );
      } else {
        expect(exported).toBe(fixtures[file]);
      }
    }
    expect(
      await fs.pathExists(
        path.join(output, '__gdevelop_web/first/__gdevelop_web_ui.js')
      )
    ).toBe(true);
  } finally {
    project.delete();
    await fs.remove(root);
  }
}, 30000);

test('injects once after head metadata and before the first page script', () => {
  const html = [
    '<!doctype html><HTML><HEAD data-note=">">',
    '<meta charset="utf-8">',
    '<meta http-equiv="Content-Security-Policy" content="script-src \'self\'">',
    '<!-- <script src="__gdevelop_web_ui.js"></script> -->',
    '<title>仪表盘</title>',
    '<template><script src="./__gdevelop_web_ui.js"></script></template>',
    `<script data-example='src="./__gdevelop_web_ui.js"'>start();</script>`,
    '</HEAD><BODY></BODY></HTML>',
  ].join('\n');
  const injected = '<script src="./__gdevelop_web_ui.js"></script>\n';
  const prepared = gd.Exporter.injectWebUIClient(html);
  expect(prepared).toBe(
    html.replace('<script data-example', injected + '<script data-example')
  );
  expect(gd.Exporter.injectWebUIClient(prepared)).toBe(prepared);
});
