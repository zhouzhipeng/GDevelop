// @flow
import optionalRequire from '../../../Utils/OptionalRequire';

const fs = optionalRequire('fs');
const path = optionalRequire('path');
const prefix = '__gdevelop_web';

type WebUIFile = {|
  source: string,
  relativePath: string,
|};

export function getLocalWebUIFiles(project: gdProject): Array<WebUIFile> {
  if (!fs || !path) return [];
  const resources = project.getResourcesManager();
  const names = resources.getAllResourceNames();
  const files = [];
  let root;
  try {
    for (let index = 0; index < names.size(); index++) {
      const resource = resources.getResource(names.at(index));
      if (resource.getKind() !== 'web') continue;
      if (!root) root = fs.realpathSync(path.dirname(project.getProjectFile()));
      const relativePath = resource.getFile();
      const parts = relativePath.split('/');
      if (
        parts.some(
          part => !part || part === '..' || part === '.' || /[:\\]/.test(part)
        )
      ) {
        throw new Error(
          'Invalid project-relative Web UI file: ' + relativePath
        );
      }
      const source = path.join(root, ...parts);
      const realSource = fs.realpathSync(source);
      if (realSource !== source || !fs.statSync(realSource).isFile()) {
        throw new Error(
          'Web UI resources must be regular project files: ' + relativePath
        );
      }
      files.push({ source, relativePath });
    }
  } finally {
    names.delete();
  }
  return files;
}

export function watchWebUIFiles(
  files: Array<WebUIFile>,
  outputDir: string,
  onChanged: (files: Array<string>, revision: string) => void
): () => void {
  if (!fs || !path || !files.length) return () => {};

  const directories = new Map<string, Map<string, WebUIFile>>();
  for (const file of files) {
    const directory = path.dirname(file.source);
    if (!directories.has(directory)) directories.set(directory, new Map());
    const entries = directories.get(directory);
    if (entries) entries.set(path.basename(file.source), file);
  }

  const pending = new Set<WebUIFile>();
  const watchers = [];
  let timer;
  let revision = 0;
  const startedAt = Date.now();
  const flush = () => {
    const changed = [];
    for (const { source, relativePath } of pending) {
      try {
        if (
          fs.realpathSync(source) !== source ||
          !fs.statSync(source).isFile()
        ) {
          throw new Error('Expected a regular Web UI file');
        }
        const destination = path.join(outputDir, prefix, relativePath);
        if (/\.html?$/i.test(relativePath)) {
          const html = fs.readFileSync(source, 'utf8');
          fs.writeFileSync(
            destination,
            global.gd.Exporter.injectWebUIClient(html)
          );
        } else {
          fs.copyFileSync(source, destination);
        }
        changed.push(
          [prefix, ...relativePath.split('/')].map(encodeURIComponent).join('/')
        );
      } catch (error) {
        console.warn('Could not reload Web UI file ' + relativePath, error);
      }
    }
    pending.clear();
    if (changed.length) onChanged(changed, startedAt + '-' + ++revision);
  };

  const scheduleFlush = () => {
    clearTimeout(timer);
    timer = setTimeout(flush, 100);
  };
  for (const [directory, entries] of directories) {
    try {
      const watcher = fs.watch(directory, (event, name) => {
        if (name) {
          const file = entries.get(name);
          if (file) pending.add(file);
        } else {
          for (const file of entries.values()) pending.add(file);
        }
        scheduleFlush();
      });
      watcher.on('error', error =>
        console.warn('Could not watch Web UI files', error)
      );
      watchers.push(watcher);
    } catch (error) {
      console.warn('Could not watch Web UI files', error);
    }
  }

  return () => {
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}
