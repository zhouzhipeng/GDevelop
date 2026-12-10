// @flow
import * as React from 'react';
import LocalFileSystem from '../LocalFileSystem';
import { getLocalWebUIFiles, watchWebUIFiles } from './WatchWebUIFiles';
import {
  getLocalElectronServicePreview,
  type DesktopServicePreview,
} from '../LocalElectronService';
import optionalRequire from '../../../Utils/OptionalRequire';
import { findGDJS } from '../../../GameEngineFinder/LocalGDJSFinder';
import LocalNetworkPreviewDialog from './LocalNetworkPreviewDialog';
import assignIn from 'lodash/assignIn';
import {
  type PreviewOptions,
  type PreviewLauncherProps,
  type CaptureOptions,
} from '../../PreviewLauncher.flow';
import {
  getDebuggerServerAddress,
  localPreviewDebuggerServer,
} from './LocalPreviewDebuggerServer';
import Window from '../../../Utils/Window';
import { showErrorBox } from '../../../UI/Messages/MessageBox';
import { getIDEVersionWithHash } from '../../../Version';
import { setEmbeddedGameFramePreviewLocation } from '../../../EmbeddedGame/EmbeddedGameFrame';
import {
  addGlobalObjectGroupsToDataJs,
  addGlobalObjectGroupsToProjectData,
} from '../../PreviewGlobalObjectGroupsPatch';
import { hasConstantPlaceholderDiagnostic } from '../../../Utils/ConstantPlaceholderDiagnostics';
import { setGameplayTestFramePreviewLocation } from '../../../GameplayTests/GameplayTestFrame';
import {
  TSL_MATERIAL_REGISTRY_RELATIVE_PATH,
  compileReferencedTSLMaterials,
  planTSLMaterialPreviewReload,
  writePreparedTSLMaterials,
} from '../../../TSLMaterial/TSLMaterialProjectCompiler';
const electron = optionalRequire('electron');
const path = optionalRequire('path');
const ipcRenderer = electron ? electron.ipcRenderer : null;
const gd: libGDevelop = global.gd;

let nextPreviewId = 1;

type State = {|
  networkPreviewDialogOpen: boolean,
  networkPreviewHost: ?string,
  networkPreviewPort: ?number,
  networkPreviewError: ?any,
  previewGamePath: ?string,
  desktopService: ?DesktopServicePreview,
  previewBrowserWindowOptions: ?{
    width: number,
    height: number,
    useContentSize: boolean,
    title: string,
    backgroundColor: string,
  },
  hideMenuBar: boolean,
  alwaysOnTop: boolean,
  numberOfWindows: number,
  captureOptions: ?CaptureOptions,
|};

const prepareExporter = async ({
  isForInGameEdition,
  isForGameplayTest,
  networkPreview,
}: {
  isForInGameEdition: boolean,
  isForGameplayTest: boolean,
  networkPreview: boolean,
}): Promise<{|
  outputDir: string,
  exporter: gdjsExporter,
  gdjsRoot: string,
  fileSystem: any,
|}> => {
  const { gdjsRoot } = await findGDJS();
  console.info('GDJS found in ', gdjsRoot);

  const localFileSystem = new LocalFileSystem({
    downloadUrlsToLocalFiles: false,
    skipUnchangedFiles: true,
  });
  const fileSystem = assignIn(new gd.AbstractFileSystemJS(), localFileSystem);
  const outputDir = path.join(
    fileSystem.getTempDir(),
    isForGameplayTest
      ? 'gameplay-test-preview'
      : isForInGameEdition
      ? 'in-game-editor-preview'
      : networkPreview
      ? 'network-preview'
      : 'preview'
  );
  const exporter = new gd.Exporter(fileSystem, gdjsRoot);

  return {
    outputDir,
    exporter,
    gdjsRoot,
    fileSystem,
  };
};

export default class LocalPreviewLauncher extends React.Component<
  PreviewLauncherProps,
  State
> {
  canDoNetworkPreview = (): any => true;
  _stopWebUIWatcher: ?() => void;

  componentWillUnmount() {
    if (this._stopWebUIWatcher) this._stopWebUIWatcher();
  }

  _onPreviewWindowClosed: ?(event: any) => Promise<void>;
  _previewTSLRuntimeModes: { [string]: boolean } = {
    regular: false,
    embedded: false,
    gameplayTest: false,
  };

  // $FlowFixMe[missing-local-annot]
  state = {
    networkPreviewDialogOpen: false,
    networkPreviewHost: null,
    networkPreviewPort: null,
    networkPreviewError: null,
    previewGamePath: null,
    desktopService: null,
    previewBrowserWindowOptions: null,
    hideMenuBar: true,
    alwaysOnTop: true,
    numberOfWindows: 1,
    captureOptions: null,
  };
  _openPreviewBrowserWindow = () => {
    const {
      previewGamePath,
      desktopService,
      previewBrowserWindowOptions,
      captureOptions,
      alwaysOnTop,
      hideMenuBar,
      numberOfWindows,
    } = this.state;
    if (!previewBrowserWindowOptions || !previewGamePath) return;

    if (!ipcRenderer) return;

    const opening = ipcRenderer.invoke('preview-open', {
      previewBrowserWindowOptions,
      desktopService,
      previewGameIndexHtmlPath: `file://${previewGamePath}/index.html`,
      alwaysOnTop,
      hideMenuBar,
      numberOfWindows,
      captureOptions,
    });

    if (this._onPreviewWindowClosed) {
      ipcRenderer.removeListener(
        'preview-window-closed',
        this._onPreviewWindowClosed
      );
    }

    this._onPreviewWindowClosed = async event => {
      if (captureOptions) {
        await this.props.onCaptureFinished(captureOptions);
      }
    };
    ipcRenderer.on('preview-window-closed', this._onPreviewWindowClosed);
    return opening;
  };

  closePreview = (windowId: number) => {
    if (!ipcRenderer) return;
    ipcRenderer.invoke('preview-close', { windowId });
  };

  closeAllPreviews = async (): Promise<void> => {
    if (ipcRenderer) {
      try {
        await ipcRenderer.invoke('preview-close-all');
      } catch (error) {
        console.info('Unable to close all preview windows - ignoring.', error);
      }
    }

    // This should be unnecessary since the preview windows are closed above.
    const previewDebuggerServer = this.getPreviewDebuggerServer();
    if (previewDebuggerServer) {
      previewDebuggerServer.closeAllConnections();
    }
  };

  focusAllPreviews = () => {
    if (!ipcRenderer) return;
    ipcRenderer.invoke('preview-focus-all').catch(error => {
      console.info('Unable to focus preview windows - ignoring.', error);
    });
  };

  injectPreviewClickUserGesture = (inputs: Array<Object>): Promise<?Object> => {
    if (!ipcRenderer) {
      return Promise.resolve({
        success: false,
        attempted: true,
        supported: false,
        error: 'Native preview input injection requires Electron.',
      });
    }
    return ipcRenderer
      .invoke('preview-inject-user-gesture', { inputs })
      .catch(error => ({
        success: false,
        attempted: true,
        supported: true,
        error: error.message || String(error),
      }));
  };

  // Capture a preview window's content from the MAIN process (immune to renderer
  // suspension of an occluded preview). Returns { dataUrl, width, height } or
  // { error }. Resolves null if not running in Electron.
  capturePreviewPage = (windowId: ?number): Promise<?Object> => {
    if (!ipcRenderer) return Promise.resolve(null);
    return ipcRenderer
      .invoke('preview-capture-page', { windowId })
      .catch(error => ({ error: error.message || String(error) }));
  };

  _openPreviewWindow = (
    project: gdProject,
    gamePath: string,
    options: PreviewOptions,
    desktopService: ?DesktopServicePreview
  ): Promise<void> => {
    const previewState = {
      previewBrowserWindowOptions: {
        width: project.getGameResolutionWidth(),
        height: project.getGameResolutionHeight(),
        useContentSize: true,
        title: `Preview of ${project.getName()}`,
        backgroundColor: '#000000',
        webPreferences: {
          webSecurity: false, // Allow to access to local files,
          // Allow Node.js API access in renderer process, as long
          // as we've not removed dependency on it and on "@electron/remote".
          nodeIntegration: true,
          sandbox: false,
          contextIsolation: false,
          backgroundThrottling: false,
        },
      },
      previewGamePath: gamePath,
      desktopService,
      hideMenuBar: !options.getIsMenuBarHiddenInPreview(),
      alwaysOnTop:
        options.forceAlwaysOnTopInPreview ||
        options.getIsAlwaysOnTopInPreview(),
      numberOfWindows: options.numberOfWindows,
      captureOptions: options.captureOptions,
    };
    if (!options.networkPreview) {
      return new Promise((resolve, reject) => {
        this.setState(previewState, () => {
          if (options.isLaunchCancelled()) {
            resolve();
            return;
          }
          Promise.resolve(this._openPreviewBrowserWindow()).then(
            () => resolve(),
            error => {
              if (options.isLaunchCancelled()) {
                resolve();
                return;
              }
              if (!Window.isHeadless()) {
                showErrorBox({
                  message: error.message,
                  rawError: error,
                  errorId: 'preview-desktop-service-startup',
                  doNotReport: true,
                });
              }
              reject(error);
            }
          );
        });
      });
    }
    this.setState(previewState);
    if (!ipcRenderer)
      return Promise.reject(new Error('Electron IPC unavailable.'));

    return ipcRenderer.invoke('start-local-preview-server', gamePath).then(
      ({ port, host }) => {
        if (options.onLocalPreviewReady) {
          options.onLocalPreviewReady({
            url: `http://localhost:${port}`,
            networkUrl: host ? `http://${host}:${port}` : null,
          });
        } else {
          this.setState({
            networkPreviewDialogOpen: true,
            networkPreviewPort: port,
            networkPreviewHost: host,
            networkPreviewError: null,
          });
        }
      },
      error => {
        if (options.onLocalPreviewReady) throw error;
        this.setState({
          networkPreviewDialogOpen: true,
          networkPreviewPort: null,
          networkPreviewHost: null,
          networkPreviewError: error,
        });
      }
    );
  };

  launchPreview = async (previewOptions: PreviewOptions): Promise<any> => {
    const {
      project,
      sceneName,
      externalLayoutName,
      eventsBasedObjectType,
      eventsBasedObjectVariantName,
    } = previewOptions;

    const previewId = nextPreviewId++;
    console.log(
      `[LocalPreviewLauncher] Launching preview #${previewId} with options:`,
      previewOptions
    );

    let desktopService = null;
    if (
      ipcRenderer &&
      !previewOptions.networkPreview &&
      !previewOptions.isForInGameEdition &&
      !previewOptions.isForGameplayTest
    ) {
      try {
        desktopService = getLocalElectronServicePreview(
          project.getProjectFile()
        );
      } catch (error) {
        if (previewOptions.isLaunchCancelled()) return;
        if (!Window.isHeadless()) {
          showErrorBox({
            message: error.message,
            rawError: error,
            errorId: 'preview-desktop-service-startup',
            doNotReport: true,
          });
        }
        throw error;
      }
    }

    // Start the debugger server for previews. Even if not used,
    // useful if the user opens the Debugger editor later, or want to
    // hot reload.
    try {
      await this.getPreviewDebuggerServer().startServer({});
    } catch (err) {
      console.error(
        'Unable to start the Debugger Server for the preview:',
        err
      );
    }

    const webUIFiles = getLocalWebUIFiles(project);
    const { outputDir, exporter, gdjsRoot, fileSystem } = await prepareExporter(
      {
        isForInGameEdition: previewOptions.isForInGameEdition,
        isForGameplayTest: !!previewOptions.isForGameplayTest,
        networkPreview: previewOptions.networkPreview,
      }
    );
    if (previewOptions.isLaunchCancelled()) {
      exporter.delete();
      return;
    }

    var previewStartTime = performance.now();

    const previewExportOptions = new gd.PreviewExportOptions(
      project,
      outputDir
    );
    previewExportOptions.setIsDevelopmentEnvironment(Window.isDev());
    previewExportOptions.setLayoutName(sceneName);
    previewExportOptions.setIsInGameEdition(previewOptions.isForInGameEdition);
    previewExportOptions.setEditorId(previewOptions.editorId || '');
    if (externalLayoutName) {
      previewExportOptions.setExternalLayoutName(externalLayoutName);
    }
    if (eventsBasedObjectType) {
      previewExportOptions.setEventsBasedObjectType(eventsBasedObjectType);
      previewExportOptions.setEventsBasedObjectVariantName(
        eventsBasedObjectVariantName || ''
      );
    }

    if (previewOptions.isForInGameEdition || previewOptions.isForGameplayTest) {
      previewExportOptions.useWindowMessageDebuggerClient();
    } else {
      const previewDebuggerServerAddress = getDebuggerServerAddress();
      if (previewDebuggerServerAddress) {
        previewExportOptions.useWebsocketDebuggerClientWithServerAddress(
          previewDebuggerServerAddress.address,
          '' + previewDebuggerServerAddress.port
        );
      }
    }

    const includeFileHashs = this.props.getIncludeFileHashs();
    for (const includeFile in includeFileHashs) {
      const hash = includeFileHashs[includeFile];
      previewExportOptions.setIncludeFileHash(includeFile, hash);
    }

    // Give the preview the path to the "@electron/remote" module of the editor,
    // as this is required by some features and we've not removed dependency
    // on "@electron/remote" yet.
    previewExportOptions.setElectronRemoteRequirePath(
      path.join(
        gdjsRoot,
        '../preview_node_modules',
        '@electron/remote',
        'renderer/index.js'
      )
    );

    // TODO Filter according to isForInGameEdition because the first game preview
    // won't necessarily be the first debugger.
    // It doesn't have any side effect because when it wont actually do an hot-reload
    // since the game preview doesn't exist yet.
    const debuggerIds = previewOptions.isForInGameEdition
      ? this.getPreviewDebuggerServer().getExistingEmbeddedGameFrameDebuggerIds()
      : this.getPreviewDebuggerServer().getExistingPreviewDebuggerIds();
    const shouldHotReload =
      previewOptions.hotReload &&
      !previewOptions.isForGameplayTest &&
      !!debuggerIds.length;
    if (shouldHotReload) {
      previewExportOptions.setShouldClearExportFolder(
        previewOptions.shouldHardReload
      );
      // At hot-reload, the ProjectData are passed into the message.
      // It means that we don't need to write them in a file.
      previewExportOptions.setShouldReloadProjectData(false);
      previewExportOptions.setShouldReloadLibraries(
        previewOptions.shouldReloadLibraries ||
          previewOptions.shouldGenerateScenesEventsCode
      );
      previewExportOptions.setShouldGenerateScenesEventsCode(
        previewOptions.shouldGenerateScenesEventsCode
      );
    }

    previewExportOptions.setDisplayCollisionShapes(
      previewOptions.displayCollisionShapes
    );
    previewExportOptions.setDisplaySignalAnimations(
      previewOptions.displaySignalAnimations
    );
    previewExportOptions.setFullLoadingScreen(previewOptions.fullLoadingScreen);
    previewExportOptions.setGDevelopVersionWithHash(getIDEVersionWithHash());
    previewExportOptions.setCrashReportUploadLevel(
      this.props.crashReportUploadLevel
    );
    previewExportOptions.setPreviewContext('preview');
    previewExportOptions.setProjectTemplateSlug(project.getTemplateSlug());

    if (previewOptions.inAppTutorialMessageInPreview) {
      previewExportOptions.setInAppTutorialMessageInPreview(
        previewOptions.inAppTutorialMessageInPreview,
        previewOptions.inAppTutorialMessagePositionInPreview
      );
    }

    if (previewOptions.fallbackAuthor) {
      previewExportOptions.setFallbackAuthor(
        previewOptions.fallbackAuthor.id,
        previewOptions.fallbackAuthor.username
      );
    }
    if (previewOptions.authenticatedPlayer) {
      previewExportOptions.setAuthenticatedPlayer(
        previewOptions.authenticatedPlayer.playerId,
        previewOptions.authenticatedPlayer.playerUsername,
        previewOptions.authenticatedPlayer.playerToken
      );
    }
    if (previewOptions.captureOptions) {
      if (previewOptions.captureOptions.screenshots) {
        previewOptions.captureOptions.screenshots.forEach(screenshot => {
          previewExportOptions.addScreenshotCapture(
            screenshot.delayTimeInSeconds,
            screenshot.signedUrl,
            screenshot.publicUrl
          );
        });
      }
    }
    if (
      previewOptions.captureOptions &&
      previewOptions.captureOptions.previewVideo
    ) {
      previewExportOptions.setPreviewVideoCapture(
        previewOptions.captureOptions.previewVideo.signedUrl,
        previewOptions.captureOptions.previewVideo.publicUrl,
        previewOptions.captureOptions.previewVideo.isRecordedByUser
      );
    }
    const editorCameraState = previewOptions.editorCameraState;
    if (editorCameraState) {
      previewExportOptions.setEditorCameraState3D(
        editorCameraState.camera3D.cameraMode,
        editorCameraState.camera3D.positionX,
        editorCameraState.camera3D.positionY,
        editorCameraState.camera3D.positionZ,
        editorCameraState.camera3D.rotationAngle,
        editorCameraState.camera3D.elevationAngle,
        editorCameraState.camera3D.distance
      );
      previewExportOptions.setEditorCameraState2D(
        editorCameraState.camera2D.centerX,
        editorCameraState.camera2D.centerY,
        editorCameraState.camera2D.zoom
      );
    }
    if (previewOptions.inGameEditorSettings) {
      previewExportOptions.setInGameEditorSettingsJson(
        JSON.stringify(previewOptions.inGameEditorSettings)
      );
    }

    if (!previewOptions.onWillWritePreviewFiles()) {
      exporter.delete();
      previewExportOptions.delete();
      return;
    }

    let preparedTSLMaterials;
    try {
      preparedTSLMaterials = await compileReferencedTSLMaterials({
        project,
        includeSourceMap: true,
        validationLevel: 'backend',
      });
    } catch (error) {
      exporter.delete();
      previewExportOptions.delete();
      throw error;
    }

    const currentUsesTSLMaterials =
      preparedTSLMaterials.resourceNames.length > 0;
    const previewRuntimeModeKey = previewOptions.isForGameplayTest
      ? 'gameplayTest'
      : previewOptions.isForInGameEdition
      ? 'embedded'
      : 'regular';
    const tslReloadPlan = planTSLMaterialPreviewReload({
      shouldHotReload,
      requestedHardReload: previewOptions.shouldHardReload,
      previousUsesTSLMaterials: this._previewTSLRuntimeModes[
        previewRuntimeModeKey
      ],
      currentUsesTSLMaterials,
    });
    if (shouldHotReload) {
      previewExportOptions.setShouldClearExportFolder(
        tslReloadPlan.shouldHardReload
      );
    }

    const exportSuccessful = exporter.exportProjectForPixiPreview(
      previewExportOptions
    );
    if (
      hasConstantPlaceholderDiagnostic(
        project.getWholeProjectDiagnosticReport()
      )
    ) {
      this.props.onInvalidConstantPlaceholder();
      exporter.delete();
      previewExportOptions.delete();
      return;
    }
    if (!exportSuccessful) {
      exporter.delete();
      previewExportOptions.delete();
      throw new Error('Unable to export the project for preview.');
    }
    if (tslReloadPlan.shouldWriteRegistry) {
      writePreparedTSLMaterials({
        prepared: preparedTSLMaterials,
        outputDirectory: outputDir,
        fileSystem,
      });
    }

    const dataJsPath = path.join(outputDir, 'data.js');
    fileSystem.writeToFile(
      dataJsPath,
      addGlobalObjectGroupsToDataJs(project, fileSystem.readFile(dataJsPath))
    );

    if (
      !previewOptions.isForInGameEdition &&
      !previewOptions.isForGameplayTest &&
      !previewOptions.networkPreview
    ) {
      if (this._stopWebUIWatcher) this._stopWebUIWatcher();
      this._stopWebUIWatcher = watchWebUIFiles(
        webUIFiles,
        outputDir,
        (files, revision) => {
          const server = this.getPreviewDebuggerServer();
          for (const debuggerId of server.getExistingPreviewDebuggerIds()) {
            server.sendMessage(debuggerId, {
              command: 'webUIFilesChanged',
              payload: { files, revision },
            });
          }
        }
      );
    }

    let windowLaunch: ?Promise<void> = null;
    if (shouldHotReload) {
      const projectDataElement = new gd.SerializerElement();
      exporter.serializeProjectData(
        project,
        previewExportOptions,
        projectDataElement
      );
      const projectData = addGlobalObjectGroupsToProjectData(
        project,
        JSON.parse(gd.Serializer.toJSON(projectDataElement))
      );
      projectDataElement.delete();

      const runtimeGameOptionsElement = new gd.SerializerElement();
      exporter.serializeRuntimeGameOptions(
        previewExportOptions,
        runtimeGameOptionsElement
      );
      const runtimeGameOptions = JSON.parse(
        gd.Serializer.toJSON(runtimeGameOptionsElement)
      );
      runtimeGameOptionsElement.delete();

      if (tslReloadPlan.shouldHardReload) {
        console.log(
          `[LocalPreviewLauncher] Triggering hard reload for preview #${previewId}...`
        );
        debuggerIds.forEach(debuggerId => {
          this.getPreviewDebuggerServer().sendMessage(debuggerId, {
            command: 'hardReload',
          });
        });
      } else {
        debuggerIds.forEach(debuggerId => {
          console.log(
            `[LocalPreviewLauncher] Triggering hot reload for preview #${previewId}...`
          );
          this.getPreviewDebuggerServer().sendMessage(debuggerId, {
            command: 'hotReload',
            payload: {
              shouldReloadResources: previewOptions.shouldReloadResources,
              projectData,
              runtimeGameOptions,
              ...(tslReloadPlan.shouldSendRegistryDescriptor
                ? {
                    tslMaterialRegistry: {
                      path: TSL_MATERIAL_REGISTRY_RELATIVE_PATH,
                      bundleSha256: preparedTSLMaterials.bundleSha256,
                      resources: preparedTSLMaterials.manifest.resources,
                    },
                  }
                : {}),
            },
          });
        });
      }
    } else {
      if (previewOptions.isForInGameEdition) {
        setEmbeddedGameFramePreviewLocation({
          previewIndexHtmlLocation: `file://${outputDir}/index.html`,
        });
      }

      if (previewOptions.isForGameplayTest) {
        // The preview is shown in (and run by) the gameplay test frame:
        // no window to open. The previewId in the URL forces the frame to
        // reload the game when the same preview is re-exported.
        setGameplayTestFramePreviewLocation({
          previewIndexHtmlLocation: `file://${outputDir}/index.html?previewId=${previewId}`,
          // The game window of the frame is fixed at the project
          // resolution: the frame only zooms its display.
          gameResolution: {
            width: project.getGameResolutionWidth(),
            height: project.getGameResolutionHeight(),
          },
        });
      } else if (previewOptions.numberOfWindows >= 1) {
        windowLaunch = this._openPreviewWindow(
          project,
          outputDir,
          previewOptions,
          desktopService
        );
      }
    }

    this._previewTSLRuntimeModes[
      previewRuntimeModeKey
    ] = currentUsesTSLMaterials;

    exporter.delete();
    previewExportOptions.delete();

    if (windowLaunch) await windowLaunch;

    const previewStopTime = performance.now();
    console.info(
      `[LocalPreviewLauncher] Preview #${previewId} took ${previewStopTime -
        previewStartTime}ms`
    );
  };

  getPreviewDebuggerServer(): any {
    return localPreviewDebuggerServer;
  }

  render(): any {
    const {
      networkPreviewDialogOpen,
      networkPreviewHost,
      networkPreviewPort,
      networkPreviewError,
    } = this.state;

    return (
      <LocalNetworkPreviewDialog
        open={networkPreviewDialogOpen}
        url={
          networkPreviewHost && networkPreviewPort
            ? `${networkPreviewHost}:${networkPreviewPort}`
            : null
        }
        error={networkPreviewError}
        onClose={() => this.setState({ networkPreviewDialogOpen: false })}
        onExport={this.props.onExport}
        onRunPreviewLocally={this._openPreviewBrowserWindow}
      />
    );
  }
}
