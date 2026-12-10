// @flow
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import {
  importWebUIPackageFiles,
  listWebUIPackageFiles,
  readWebUIInterface,
} from './LocalWebUIPackage';

test('imports a portable web package as filtered, relative project files', async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'gdevelop-web-package-')
  );
  const source = path.join(root, 'source');
  const project = path.join(root, 'project');
  await fs.ensureDir(project);
  try {
    await fs.outputFile(
      path.join(source, 'index.html'),
      '<script src="assets/load.js"></script>'
    );
    await fs.outputFile(
      path.join(source, 'assets', 'load.js'),
      'document.title = "Package";'
    );
    await fs.outputFile(path.join(source, '.private.json'), '{}');
    await fs.outputFile(
      path.join(source, 'node_modules', 'library.js'),
      'throw "unused";'
    );
    await fs.symlink(
      path.join(source, '.private.json'),
      path.join(source, 'link.json')
    );

    const files = await listWebUIPackageFiles(source, 'index.html', [
      'html',
      'js',
      'json',
    ]);
    expect(files).toEqual(['index.html', path.join('assets', 'load.js')]);
    const imported = await importWebUIPackageFiles(project, source, files);
    expect(path.relative(path.dirname(imported[0]), imported[1])).toBe(
      path.join('assets', 'load.js')
    );
    expect(await fs.readFile(path.join(project, imported[1]), 'utf8')).toBe(
      'document.title = "Package";'
    );
    await expect(
      importWebUIPackageFiles(project, source, ['link.json'])
    ).rejects.toThrow('Invalid Web UI package file');
    await expect(
      importWebUIPackageFiles(project, source, ['../project'])
    ).rejects.toThrow('Invalid Web UI package file');
  } finally {
    await fs.remove(root);
  }
});

test('reads a portable declaration of inputs and events', async () => {
  const root = await fs.mkdtemp(
    path.join(os.tmpdir(), 'gdevelop-web-interface-')
  );
  try {
    expect(await readWebUIInterface(root)).toBe('');
    const declaration = {
      inputs: { symbol: 'BTCUSDT' },
      events: ['periodChanged'],
    };
    await fs.writeJson(path.join(root, 'gdevelop-web-ui.json'), declaration);
    expect(JSON.parse(await readWebUIInterface(root))).toEqual({
      webUI: declaration,
    });
    await fs.writeJson(path.join(root, 'gdevelop-web-ui.json'), {
      events: [42],
    });
    await expect(readWebUIInterface(root)).rejects.toThrow('event names');
  } finally {
    await fs.remove(root);
  }
});
