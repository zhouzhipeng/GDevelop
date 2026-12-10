// @flow
import optionalRequire from '../Utils/OptionalRequire';
import { doesResourceFileNameMatchExtensions } from './ResourceSource';

const fs = optionalRequire('fs');
const path = optionalRequire('path');

const ignoredDirectories = new Set(['node_modules']);

/** Return importable files relative to the entry's directory, entry first. */
export async function listWebUIPackageFiles(
  root: string,
  entryName: string,
  extensions: Array<string>
): Promise<Array<string>> {
  if (!fs || !path)
    throw new Error('Web UI package import requires the desktop editor.');
  const files = [];
  const visit = async (relativeDirectory: string) => {
    const entries = await fs.promises.readdir(
      path.join(root, relativeDirectory),
      { withFileTypes: true }
    );
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory() && !ignoredDirectories.has(entry.name)) {
        await visit(relativePath);
      } else if (
        entry.isFile() &&
        doesResourceFileNameMatchExtensions(entry.name, extensions)
      ) {
        files.push(relativePath);
      }
    }
  };
  await visit('');
  if (!files.includes(entryName))
    throw new Error('Choose a regular HTML entry file.');
  return [entryName, ...files.filter(file => file !== entryName).sort()];
}

/** Import all selected files with their relative paths intact. */
export async function importWebUIPackageFiles(
  projectDirectory: string,
  sourceDirectory: string,
  files: Array<string>
): Promise<Array<string>> {
  if (!fs || !path)
    throw new Error('Web UI package import requires the desktop editor.');
  const projectRoot = await fs.promises.realpath(projectDirectory);
  const sourceRoot = await fs.promises.realpath(sourceDirectory);
  const relativeSource = path.relative(projectRoot, sourceRoot);
  const packageIsInProject =
    !path.isAbsolute(relativeSource) &&
    relativeSource.split(path.sep)[0] !== '..';
  const sources = await Promise.all(
    files.map(async file => {
      const parts = file.split(path.sep);
      if (
        path.isAbsolute(file) ||
        parts.some(part => !part || part === '.' || part === '..')
      ) {
        throw new Error('Invalid Web UI package file: ' + file);
      }
      const source = path.join(sourceRoot, file);
      const realSource = await fs.promises.realpath(source);
      if (realSource !== source || !(await fs.promises.stat(source)).isFile()) {
        throw new Error('Invalid Web UI package file: ' + file);
      }
      return source;
    })
  );
  if (packageIsInProject)
    return sources.map(source => path.relative(projectRoot, source));

  const packagesParent = path.join(projectRoot, 'web-ui');
  await fs.promises.mkdir(packagesParent, { recursive: true });
  if ((await fs.promises.realpath(packagesParent)) !== packagesParent) {
    throw new Error('Web UI packages require a regular project directory.');
  }
  const destination = await fs.promises.mkdtemp(
    path.join(packagesParent, path.basename(sourceRoot) + '-')
  );
  try {
    for (let index = 0; index < sources.length; index++) {
      const target = path.join(destination, files[index]);
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(sources[index], target);
    }
    return files.map(file =>
      path.relative(projectRoot, path.join(destination, file))
    );
  } catch (error) {
    await fs.promises.rm(destination, { recursive: true, force: true });
    throw error;
  }
}

export async function readWebUIInterface(root: string): Promise<string> {
  if (!fs || !path) return '';
  const file = path.join(
    await fs.promises.realpath(root),
    'gdevelop-web-ui.json'
  );
  let content;
  try {
    if ((await fs.promises.realpath(file)) !== file)
      throw new Error('Invalid Web UI interface file.');
    content = await fs.promises.readFile(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
  const declaration = JSON.parse(content);
  if (
    !declaration ||
    typeof declaration !== 'object' ||
    Array.isArray(declaration)
  ) {
    throw new Error('The Web UI interface must be a JSON object.');
  }
  const { inputs, events } = declaration;
  if (
    inputs !== undefined &&
    (!inputs || typeof inputs !== 'object' || Array.isArray(inputs))
  ) {
    throw new Error(
      'Web UI inputs must be an object with a default value for each input.'
    );
  }
  if (
    events !== undefined &&
    (!Array.isArray(events) ||
      events.some(
        event => typeof event !== 'string' || !event || event.length > 128
      ))
  ) {
    throw new Error('Web UI events must be an array of event names.');
  }
  return JSON.stringify({ webUI: { inputs, events } });
}
